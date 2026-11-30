$ErrorActionPreference = 'Stop'
$projectDir = Split-Path -Parent $PSScriptRoot
$sourceFile = Join-Path $projectDir 'src\windows_voice_helper.cs'
$outputDir = Join-Path $projectDir 'bin'
$outputFile = Join-Path $outputDir 'windows_voice_helper.exe'
$temporaryFile = Join-Path $outputDir ('windows_voice_helper-' + $PID + '.exe')
New-Item -ItemType Directory -Path $outputDir -Force | Out-Null
Add-Type -AssemblyName System.Speech
Add-Type -AssemblyName System.Web.Extensions
$speechAssembly = [System.Speech.Recognition.SpeechRecognitionEngine].Assembly.Location
$jsonAssembly = [System.Web.Script.Serialization.JavaScriptSerializer].Assembly.Location
try {
    Add-Type -TypeDefinition ([IO.File]::ReadAllText($sourceFile)) -Language CSharp -OutputAssembly $temporaryFile -OutputType ConsoleApplication -ReferencedAssemblies 'System.dll', 'System.Core.dll', $speechAssembly, $jsonAssembly
    Move-Item -LiteralPath $temporaryFile -Destination $outputFile -Force
} finally {
    if (Test-Path -LiteralPath $temporaryFile) { Remove-Item -LiteralPath $temporaryFile -Force }
}
