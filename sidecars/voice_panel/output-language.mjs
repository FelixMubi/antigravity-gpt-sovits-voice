export const OUTPUT_LANGUAGES = ['auto', 'zh', 'ja'];

export function performanceKey(voice, language = 'auto') {
  return JSON.stringify([voice, language]);
}

// This chooses canned UI/test text only. Actual mixed-language pronunciation
// is delegated to GPT-SoVITS's "auto" frontend, never guessed from the voice.
export function cannedLanguage(mode = 'auto', text = '', reference = 'zh') {
  if (mode !== 'auto') return mode;
  if (text) return /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? 'ja' : 'zh';
  return ['ja', 'all_ja'].includes(reference) ? 'ja' : 'zh';
}

export function sampleText(mode = 'auto', reference = 'zh', benchmark = false) {
  const language = cannedLanguage(mode, '', reference);
  return language === 'ja'
    ? benchmark ? 'こんにちは。今日はいい天気ですね。少しお話ししましょう。' : 'こんにちは。音声の準備ができました。気軽にお話ししましょう。'
    : benchmark ? '你好，今天的天气不错，我们可以轻松聊一会儿。' : '你好呀，定制声带已经准备妥当，随时可以开始对话。';
}
