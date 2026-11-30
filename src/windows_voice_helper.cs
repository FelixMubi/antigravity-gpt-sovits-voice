using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Speech.Recognition;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

// Built with the Windows .NET Framework compiler. No microphone is opened until
// the user starts reference recording for voice cloning.
internal static class WindowsVoiceHelper
{
    [DllImport("winmm.dll")]
    private static extern uint waveInGetNumDevs();
    [DllImport("winmm.dll", CharSet = CharSet.Unicode)]
    private static extern uint mciSendString(string command, StringBuilder result, int length, IntPtr callback);
    [DllImport("winmm.dll", CharSet = CharSet.Unicode)]
    private static extern bool mciGetErrorString(uint code, StringBuilder message, int length);

    private static readonly Dictionary<string, string> Options = new Dictionary<string, string>();
    private static Process parent;
    private static DateTime parentStarted;

    private static string Option(string name, string fallback)
    {
        string value;
        return Options.TryGetValue(name, out value) ? value : fallback;
    }

    private static Dictionary<string, object> Data(params object[] values)
    {
        var result = new Dictionary<string, object>();
        for (int index = 0; index < values.Length; index += 2)
            result[(string)values[index]] = values[index + 1];
        return result;
    }

    private static string Json(object value)
    {
        return new JavaScriptSerializer().Serialize(value);
    }

    private static void Emit(Dictionary<string, object> value)
    {
        Console.WriteLine(Json(value));
    }

    private static bool ParentAlive()
    {
        if (parent == null) return true;
        try { return !parent.HasExited && parent.StartTime == parentStarted; }
        catch (InvalidOperationException) { return false; }
    }

    private static string Mci(string command)
    {
        var result = new StringBuilder(512);
        uint code = mciSendString(command, result, result.Capacity, IntPtr.Zero);
        if (code != 0)
        {
            var message = new StringBuilder(512);
            mciGetErrorString(code, message, message.Capacity);
            throw new InvalidOperationException(message.ToString());
        }
        return result.ToString();
    }

    private static string QuotedPath(string file)
    {
        string path = Path.GetFullPath(file);
        if (path.Contains("\"")) throw new ArgumentException("Invalid audio path");
        return "\"" + path + "\"";
    }

    private sealed class SpeechSession : IDisposable
    {
        private readonly SpeechRecognitionEngine engine;
        private readonly ManualResetEvent completed = new ManualResetEvent(false);
        private readonly object gate = new object();
        private readonly List<string> phrases = new List<string>();
        private readonly string separator;
        private string hypothesis = "";
        private bool running;

        public SpeechSession(string locale)
        {
            separator = locale.StartsWith("zh") || locale.StartsWith("ja") ? "" : " ";
            engine = new SpeechRecognitionEngine(CultureInfo.GetCultureInfo(locale));
            engine.LoadGrammar(new DictationGrammar());
            engine.SpeechHypothesized += delegate(object sender, SpeechHypothesizedEventArgs args)
            {
                lock (gate) { hypothesis = args.Result.Text; }
            };
            engine.SpeechRecognized += delegate(object sender, SpeechRecognizedEventArgs args)
            {
                lock (gate) { phrases.Add(args.Result.Text); hypothesis = ""; }
            };
            engine.RecognizeCompleted += delegate(object sender, RecognizeCompletedEventArgs args)
            {
                completed.Set();
            };
        }

        public string Transcript
        {
            get
            {
                lock (gate)
                {
                    string text = string.Join(separator, phrases.ToArray());
                    return (text + (text.Length > 0 && hypothesis.Length > 0 ? separator : "") + hypothesis).Trim();
                }
            }
        }

        public void Start()
        {
            engine.SetInputToDefaultAudioDevice();
            engine.RecognizeAsync(RecognizeMode.Multiple);
            running = true;
        }

        public void Finish()
        {
            if (!running) return;
            if (completed.WaitOne(0)) { running = false; return; }
            engine.RecognizeAsyncStop();
            if (!completed.WaitOne(1500))
            {
                engine.RecognizeAsyncCancel();
                completed.WaitOne(1000);
            }
            running = false;
        }

        public void Dispose()
        {
            Finish();
            engine.Dispose();
            completed.Dispose();
        }
    }

    private static void WriteCapture(string folder, Dictionary<string, object> value)
    {
        string target = Path.Combine(folder, "capture.json");
        string temporary = target + ".tmp";
        File.WriteAllText(temporary, Json(value), new UTF8Encoding(false));
        if (File.Exists(target)) File.Replace(temporary, target, null);
        else File.Move(temporary, target);
    }

    private static void RecordReference()
    {
        string folder = Path.GetFullPath(Option("--output-dir", ""));
        Directory.CreateDirectory(folder);
        string alias = "voice_reference";
        SpeechSession speech = null;
        bool opened = false;
        try
        {
            WriteCapture(folder, Data("status", "permissions"));
            Mci("open new type waveaudio alias " + alias);
            opened = true;
            Mci("set " + alias + " time format milliseconds bitspersample 16 channels 1 samplespersec 16000 bytespersec 32000 alignment 2");
            Mci("record " + alias);
            try
            {
                speech = new SpeechSession(Option("--locale", "zh-CN"));
                speech.Start();
            }
            catch (Exception) { if (speech != null) speech.Dispose(); speech = null; }
            var clock = Stopwatch.StartNew();
            WriteCapture(folder, Data("status", "recording", "startedAt", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() / 1000.0,
                                     "limit", 8, "pid", Process.GetCurrentProcess().Id));
            while (clock.Elapsed.TotalSeconds < 8 && !File.Exists(Path.Combine(folder, "stop.flag")))
            {
                if (!ParentAlive() || File.Exists(Path.Combine(folder, "cancel.flag")))
                {
                    WriteCapture(folder, Data("status", "error", "message", "录音已取消"));
                    return;
                }
                Thread.Sleep(50);
            }
            Mci("stop " + alias);
            double duration = double.Parse(Mci("status " + alias + " length"), CultureInfo.InvariantCulture) / 1000.0;
            if (duration < 3) throw new InvalidOperationException("请录制至少 3 秒的清晰人声");
            Mci("save " + alias + " " + QuotedPath(Path.Combine(folder, "reference.wav")));
            if (speech != null) speech.Finish();
            WriteCapture(folder, Data("status", "ready", "duration", duration, "transcript", speech == null ? "" : speech.Transcript));
        }
        catch (Exception error) { WriteCapture(folder, Data("status", "error", "message", error.Message)); }
        finally
        {
            if (speech != null) speech.Dispose();
            if (opened) Mci("close " + alias);
        }
    }

    private static void Play()
    {
        string alias = "voice_playback";
        var commands = new ConcurrentQueue<string>();
        var reader = new Thread(delegate()
        {
            string line;
            while ((line = Console.ReadLine()) != null) commands.Enqueue(line.Trim());
            commands.Enqueue("stop");
        });
        reader.IsBackground = true;
        reader.Start();
        // MCI rejects long file paths. Stage playback in the user's
        // temporary directory so nested Sidecar data paths remain usable.
        string audioFile = Path.GetTempFileName();
        try
        {
            File.Copy(Path.GetFullPath(Option("--file", "")), audioFile, true);
            Mci("open " + QuotedPath(audioFile) + " type waveaudio alias " + alias);
            try
            {
                Mci("play " + alias);
                bool paused = false;
                while (ParentAlive())
                {
                    string command;
                    while (commands.TryDequeue(out command))
                    {
                        if (command == "stop") return;
                        if (command == "pause" && !paused) { Mci("pause " + alias); paused = true; }
                        if (command == "resume" && paused) { Mci("resume " + alias); paused = false; }
                    }
                    if (!paused && Mci("status " + alias + " mode") == "stopped") return;
                    Thread.Sleep(30);
                }
            }
            finally { Mci("close " + alias); }
        }
        finally { File.Delete(audioFile); }
    }

    public static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        try
        {
            if (args.Length == 0) throw new ArgumentException("Expected diagnose, record or play");
            for (int index = 1; index < args.Length; index += 2)
            {
                if (index + 1 >= args.Length || !args[index].StartsWith("--")) throw new ArgumentException("Invalid argument");
                Options[args[index]] = args[index + 1];
            }
            if (Options.ContainsKey("--parent-pid"))
            {
                parent = Process.GetProcessById(int.Parse(Options["--parent-pid"], CultureInfo.InvariantCulture));
                parentStarted = parent.StartTime;
            }
            switch (args[0])
            {
                case "diagnose":
                    var locales = new List<string>();
                    foreach (RecognizerInfo recognizer in SpeechRecognitionEngine.InstalledRecognizers()) locales.Add(recognizer.Culture.Name);
                    Emit(Data("platform", "win32", "recognizers", locales, "microphones", waveInGetNumDevs()));
                    break;
                case "record": RecordReference(); break;
                case "play": Play(); break;
                default: throw new ArgumentException("Unknown helper mode");
            }
            return 0;
        }
        catch (Exception error)
        {
            Emit(Data("event", "error", "message", error.Message));
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }
}
