// Local, deterministic spoken Chinese. Only the TTS copy passes through here;
// conversation text and reference-audio transcripts must remain untouched.
import { replaceUnsupportedMath } from './math-fallback.mjs';
const DIGITS = '零一二三四五六七八九';
const UNITS = {
  'km/h': '千米每小时', 'm/s': '米每秒', 'MB/s': '兆字节每秒', 'GB/s': '吉字节每秒',
  'Mbps': '兆比特每秒', 'Gbps': '吉比特每秒', 'KB': '千字节', 'MB': '兆字节', 'GB': '吉字节', 'TB': '太字节',
  'kHz': '千赫兹', 'MHz': '兆赫兹', 'GHz': '吉赫兹', 'Hz': '赫兹',
  'mm': '毫米', 'cm': '厘米', 'km': '千米', 'kg': '千克', 'mg': '毫克',
  'ms': '毫秒', 'min': '分钟', 'ml': '毫升', 'mL': '毫升', '°C': '摄氏度', '°F': '华氏度',
  'm': '米', 'g': '克', 's': '秒', 'h': '小时', 'L': '升', 'W': '瓦', 'V': '伏', 'A': '安',
};
const NUMBER = String.raw`[+-]?\d+(?:,\d{3})*(?:\.\d+)?`;
const UNIT_PATTERN = Object.keys(UNITS).sort((a, b) => b.length - a.length).map(v => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
const digitWords = value => value.replace(/\d/g, digit => DIGITS[Number(digit)]);

function fourDigits(value) {
  const places = ['', '十', '百', '千'];
  let result = '', zero = false;
  for (let i = 0; i < value.length; i++) {
    const digit = Number(value[i]);
    if (!digit) { if (result) zero = true; continue; }
    if (zero) result += '零';
    result += DIGITS[digit] + places[value.length - i - 1];
    zero = false;
  }
  return result;
}

function integerWords(value) {
  // Keep identifiers and leading zeros exact; never round through Number.
  if (value.length > 16 || /^0\d/.test(value)) return digitWords(value);
  if (/^0+$/.test(value)) return '零';
  const groups = value.match(/\d{1,4}(?=(?:\d{4})*$)/g);
  const places = ['', '万', '亿', '万亿'];
  let result = '', gap = false;
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i], amount = Number(group);
    if (!amount) { if (result) gap = true; continue; }
    if (result && (gap || amount < 1000)) result += '零';
    result += fourDigits(group.replace(/^0+/, '')) + places[groups.length - i - 1];
    gap = false;
  }
  return result.replace(/^一十/, '十');
}

function numberWords(value) {
  let clean = value.replace(/,/g, ''), sign = '';
  if (/^[+-]/.test(clean)) { sign = clean[0] === '-' ? '负' : '正'; clean = clean.slice(1); }
  const [integer, decimal] = clean.split('.');
  return sign + integerWords(integer) + (decimal === undefined ? '' : '点' + digitWords(decimal));
}

export function chineseNarration(input) {
  let text = String(input || '')
    .replace(/[０-９Ａ-Ｚａ-ｚ！-～]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/℃/g, '°C').replace(/℉/g, '°F').replace(/−/g, '-')
    .replace(/\\(?=[$%¥￥])/g, '').replace(/(?<![\d.])\.(?=\d)/g, '0.')
    .replace(/&amp;/g, '和').replace(/&lt;/g, '小于').replace(/&gt;/g, '大于')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '“');
  text = replaceUnsupportedMath(text, NUMBER, UNIT_PATTERN);
  text = text.replace(/(?<![\d.])(\d+(?:\.\d+)?)[eE]([+-]?\d+)(?!\d)/g, (_, base, power) => numberWords(base) + '乘以十的' + numberWords(power) + '次方');

  // Dates and versions must be recognized before generic decimals/operators.
  text = text.replace(/(?<![\d.])(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/g, (raw, year, month, day) => {
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    return date.getUTCFullYear() === Number(year) && date.getUTCMonth() + 1 === Number(month) && date.getUTCDate() === Number(day)
      ? digitWords(year) + '年' + integerWords(month.replace(/^0/, '') || '0') + '月' + integerWords(day.replace(/^0/, '') || '0') + '日' : raw;
  });
  text = text.replace(/(?<!\d)(\d{4})年/g, (_, year) => digitWords(year) + '年');
  text = text.replace(/(?:版本\s*)?[vV](\d+(?:\.\d+)+)|(?<![\d.])(\d+\.\d+\.\d+(?:\.\d+)*)(?!\d)/g, (_, marked, dotted) => {
    const version = (marked || dotted).split('.').map(part => numberWords(part)).join('点');
    return (marked ? '版本' : '') + version;
  }).replace(/版本版本/g, '版本');
  text = text.replace(/(?<!\d)([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?(?!\d)/g, (_, hours, minutes, seconds) => {
    const h = integerWords(hours.replace(/^0/, '') || '0'), m = integerWords(minutes.replace(/^0/, '') || '0');
    if (seconds !== undefined) return h + '点' + m + '分' + integerWords(seconds.replace(/^0/, '') || '0') + '秒';
    return h + '点' + (Number(minutes) === 0 ? '整' : m + '分');
  });
  // A hyphen between ordinary values denotes a range; subtraction before an
  // equals sign remains subtraction. Leave the endpoints for unit handling.
  text = text.replace(/(\d)\s*-\s*(?=\d+(?:\.\d+)?\s*=)/g, '$1减');
  text = text.replace(/(\d)\s*[-~～–—]\s*(?=[+-]?\d)/g, '$1至');
  text = text.replace(/(\d)\s*\+\s*(?=\d)/g, '$1加');
  text = text.replace(new RegExp(`(${NUMBER})\\s*([%‰])`, 'g'), (_, value, unit) => (unit === '%' ? '百分之' : '千分之') + numberWords(value));
  text = text.replace(new RegExp(`([$¥￥€£])\\s*(${NUMBER})`, 'g'), (_, currency, value) => numberWords(value) + ({ $: '美元', '¥': '元', '￥': '元', '€': '欧元', '£': '英镑' })[currency]);
  text = text.replace(new RegExp(`(${NUMBER})\\s*(${UNIT_PATTERN})(?![A-Za-z])`, 'g'), (_, value, unit) => numberWords(value) + UNITS[unit]);
  // Skip English words and identifiers, including their digits and suffixes.
  text = text.replace(/[A-Za-z][A-Za-z0-9]*(?:[-_.][A-Za-z0-9]+)*(?:\+{1,2})?/g, ' ');
  text = text.replace(/(?<![\d.])(1[3-9]\d{9}|\d{16,})(?![\d.])/g, value => digitWords(value));
  text = text.replace(new RegExp(`(${NUMBER})\\s*[/⁄]\\s*(${NUMBER})`, 'g'), (_, top, bottom) => numberWords(bottom) + '分之' + numberWords(top));
  text = text.replace(new RegExp(`(${NUMBER})\\s*[:∶]\\s*(${NUMBER})`, 'g'), (_, a, b) => numberWords(a) + '比' + numberWords(b));
  text = text.replace(new RegExp(`(${NUMBER})\\s*\\^\\s*(${NUMBER})`, 'g'), (_, base, power) => numberWords(base) + '的' + numberWords(power) + '次方');
  text = text.replace(new RegExp(NUMBER, 'g'), value => numberWords(value));

  const symbols = { '>=': '大于等于', '<=': '小于等于', '!=': '不等于', '≥': '大于等于', '≤': '小于等于', '≠': '不等于', '≈': '约等于',
    '>': '大于', '<': '小于', '=': '等于', '+': '加', '-': '减', '×': '乘', '*': '乘', '÷': '除以' };
  text = text.replace(/>=|<=|!=|[≥≤≠≈><=+\-×*÷]/g, value => symbols[value]);
  text = text.replace(/[,.!?;:()\[\]"']/g, value => ({ ',': '，', '.': '。', '!': '！', '?': '？', ';': '；', ':': '：', '(': '（', ')': '）', '[': '【', ']': '】', '"': '”', "'": '’' })[value]);
  // Foreign scripts and unsupported decorations become a pause, never a new
  // language segment. Translation is outside this local pronunciation mode.
  text = text.replace(/[^\p{Script=Han}，。！？；：、…“”‘’（）《》【】\s]/gu, ' ')
    .replace(/（\s*）|【\s*】|《\s*》|“\s*”|‘\s*’/g, ' ')
    .replace(/\s+/g, ' ').replace(/\s*([，。！？；：、])\s*/g, '$1')
    .replace(/[，；：、]+(?=[，。！？；：、])/g, '')
    .replace(/([。！？])[，；：、]+/g, '$1').replace(/。+/g, '。')
    .replace(/^[，。！？；：、\s]+/g, '').trim();
  return /\p{Script=Han}/u.test(text) ? text : '';
}

export function prepareSpeechText(text, outputLanguage = 'auto') {
  return outputLanguage === 'zh' ? chineseNarration(text) : text;
}

export function synthesisLanguage(outputLanguage = 'auto') {
  return outputLanguage === 'zh' ? 'all_zh' : outputLanguage;
}
