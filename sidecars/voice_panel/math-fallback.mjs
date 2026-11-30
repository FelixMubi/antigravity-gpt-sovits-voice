// Remove unsupported expressions as whole spans before number conversion.
export function replaceUnsupportedMath(input, numberPattern, unitPattern) {
  const value = `${numberPattern}(?:[%‰]|${unitPattern})?`;
  const scalar = new RegExp(`^(?:${value}|[$¥￥€£]${numberPattern}|[vV]?\\d+(?:\\.\\d+){1,}|\\d+(?:\\.\\d+)?[eE][+-]?\\d+)$`);
  const binary = `${value}\\s*[+×*÷/⁄^:\\-]\\s*${value}`;
  const expression = new RegExp(`^(?:${value}|${binary})(?:\\s*(?:>=|<=|!=|[=<>≥≤≠≈])\\s*(?:${value}|${binary}))?$`);
  const standalone = /^(?:>=|<=|!=|[+\-×*÷/\\%‰&@#|°$¥￥=<>≥≤≠≈])$/;
  const units = new RegExp(`^(?:${unitPattern})$`);
  const functions = /^(?:sqrt|sin|cos|tan|log|ln|exp|lim|sum|int)$/i;

  function atomic(raw) {
    const compact = raw.replace(/\s+/g, '');
    const date = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(compact);
    if (date) {
      const [year, month, day] = date.slice(1).map(Number), stamp = new Date(Date.UTC(year, month - 1, day));
      return stamp.getUTCFullYear() === year && stamp.getUTCMonth() + 1 === month && stamp.getUTCDate() === day;
    }
    if (/^(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(compact)) return true;
    return scalar.test(compact);
  }

  function supported(raw) {
    const compact = raw.replace(/\s+/g, '');
    if (atomic(raw) || units.test(compact) || standalone.test(compact) || /^C\+\+$/i.test(compact)) return true;
    const bracketed = /^(?:\(([^()]*)\)|\[([^\[\]]*)\])$/.exec(compact);
    if (bracketed && atomic(bracketed[1] ?? bracketed[2])) return true;
    if (!/[+\-×*÷/⁄^:]\s*[+\-×*÷/⁄^:]/.test(compact) && expression.test(compact)) return true;
    const pieces = raw.trim().split(/\s+/);
    if (pieces.length > 1 && pieces.every(atomic) && pieces.slice(1).every(part => !/^[+-]/.test(part))) return true;
    // A comma-separated list remains a list; do not invent a thousands group.
    return compact.includes(',') && compact.split(',').every(part => scalar.test(part));
  }

  function mathematical(raw) {
    if (/^[A-Za-z]{2,}(?:[-_][A-Za-z0-9]+)+$/.test(raw)) return false; // Product names.
    if (/^[A-Za-z]+$/.test(raw)) return false;
    return /[\p{N}\p{Sm}\p{Script=Greek}_{}\\+\-*/^:]/u.test(raw) || /[A-Za-z]+\(/.test(raw);
  }

  function partOfMath(raw) {
    const core = raw.replace(/[.,]+$/, '');
    return mathematical(core) || /^[A-Za-z]$/.test(core) || /^d[A-Za-z]$/.test(core) || functions.test(core) || units.test(core) || /^[()[\]]+$/.test(core);
  }

  function replaceSpan(raw) {
    const suffix = /[.,]+$/.exec(raw)?.[0] || '';
    const core = suffix ? raw.slice(0, -suffix.length) : raw;
    if (standalone.test(core)) return ' ' + suffix;
    return mathematical(core) && !supported(core) ? ' ' + suffix : raw;
  }

  // Explicit TeX delimiters bound the entire formula, even across lines. A
  // Chinese sentence containing two dollar prices is not a math delimiter.
  const text = String(input).replace(/\$\$([\s\S]*?)\$\$|\$([^$\n]+)\$(?!\d)|\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]/g, (raw, ...groups) => {
    const body = groups.slice(0, 4).find(value => value !== undefined) || '';
    if (groups[1] !== undefined && /\p{Script=Han}/u.test(body)) return raw;
    return supported(body) ? body : ' ';
  });
  if (/^\s*\$\$?\s*$/.test(text)) return '';

  function* chunks() {
    for (const match of text.matchAll(/[A-Za-z\p{N}\p{Sm}\p{Sc}\p{Script=Greek}(){}[\]_\\.,:%‰/\-^°*]+/gu)) {
      let start = 0, depth = 0;
      const raw = match[0];
      for (let i = 0; i < raw.length; i++) {
        if ('([{'.includes(raw[i])) depth++;
        if (')]}'.includes(raw[i])) depth = Math.max(0, depth - 1);
        if (raw[i] !== ',' || depth) continue;
        const thousands = /\d{1,3}(?:,\d{3})*$/.test(raw.slice(start, i)) && /^\d{3}(?!\d)/.test(raw.slice(i + 1));
        if (thousands) continue;
        if (i > start) yield { text: raw.slice(start, i), index: match.index + start };
        start = i + 1;
      }
      if (start < raw.length) yield { text: raw.slice(start), index: match.index + start };
    }
  }
  let result = '', cursor = 0, start = -1, end = -1;
  const flush = () => {
    if (start < 0) return;
    result += text.slice(cursor, start) + replaceSpan(text.slice(start, end)); cursor = end; start = end = -1;
  };
  for (const match of chunks()) {
    if (!partOfMath(match.text)) { flush(); continue; }
    const gap = start >= 0 ? text.slice(end, match.index) : '';
    // Commas and full stops terminate a formula; spaces between mathematical
    // tokens belong to it (e.g. a summation and its trailing variable).
    if (start >= 0 && (!/^\s*$/.test(gap) || /[.,]$/.test(text.slice(start, end)))) flush();
    if (start < 0) start = match.index;
    end = match.index + match.text.length;
  }
  flush();
  return result + text.slice(cursor);
}
