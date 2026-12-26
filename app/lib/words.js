export const rupees = n => '₹' + Math.round(n).toLocaleString('en-IN');
export function count(n) {
  if (n >= 1e7) return `${+(n / 1e7).toFixed(n >= 1e8 ? 0 : 1)} crore`;
  if (n >= 1e5) return `${+(n / 1e5).toFixed(n >= 1e6 ? 0 : 1)} lakh`;
  const step = n >= 1e4 ? 1000 : n >= 1000 ? 100 : 1;
  return (Math.round(n / step) * step).toLocaleString('en-IN');
}
export const name = id => `Creator ${id}`;
export function names(ids, max = 4) {
  if (ids.length === 1) return name(ids[0]);
  const a = ids.slice(0, max).map(String), rest = ids.length - a.length;
  return rest ? `Creators ${a.join(', ')} and ${rest} more` : `Creators ${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;
}

// every amount the manager typed. A budget that is not in this list is never accepted from the language model
export function amounts(text) {
  const out = [];
  for (const m of text.toLowerCase().matchAll(/(₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|l|thousand|k)?(?![a-z\d])/g)) {
    const unit = m[3]?.[0] === 'c' ? 1e7 : m[3]?.[0] === 'l' ? 1e5 : m[3] ? 1e3 : 1, v = parseFloat(m[2].replace(/,/g, '')) * unit;
    if (v >= 1000 && (m[1] || m[3] || v >= 20000)) out.push(v);
  }
  return out;
}
export const creatorIds = text => [...text.matchAll(/(?:creators?|#)\s*(\d{1,5})/gi)].map(m => +m[1]);

// the language model writes {slots}, never figures. Anything else is thrown away
const FIGURE = /\d|₹|%|\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozens?|hundreds?|thousands?|lakhs?|crores?|millions?|half|double[ds]?|triple[ds]?|twice|thrice|percent)\b/i;
export const put = (text, facts) => text.replace(/\{(\w+)\}/g, (_, s) => facts[s]);
export function fill(text, facts) {
  if (typeof text !== 'string' || !text.trim() || text.length > 700) return null;
  const slots = [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]);
  if (slots.some(s => !(s in facts)) || FIGURE.test(text.replace(/\{\w+\}/g, ''))) return null;
  return put(text, facts).replace(/\b(\w+) \1\b/gi, '$1').trim();
}
