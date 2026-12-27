import { h } from './dom.js';
import { fill } from './i18n.js';

const DATE_LOCALE = { en: 'en-GB', ja: 'ja-JP' };
const LANG_TAG = { en: 'en', ja: 'ja', ru: 'ru' };

export function checkedDate(iso, lang) {
  const date = new Date(`${iso}T00:00:00Z`);
  if (!iso || Number.isNaN(date.getTime())) return iso || '';
  return new Intl.DateTimeFormat(DATE_LOCALE[lang] || lang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
}

export function quoteIndex(quotes) {
  const checked = quotes?.checked || '';
  const withDate = (q) => (q && typeof q.text === 'string' && q.text.trim() ? { ...q, checked: q.checked || checked } : null);
  return {
    fact: (id) => withDate(quotes?.facts?.[id]),
    source: (url) => (url ? withDate(quotes?.asides?.[url]) : null),
  };
}

function excerpt(text) {
  const t = String(text || '').trim();
  if (!t) return t;
  const head = /^[a-z]/.test(t) ? '…' : '';
  const tail = /[.!?…"'”’)」』。！？）]$/.test(t) ? '' : '…';
  return head + t + tail;
}

export function quoteFigure(quote, ui, lang) {
  if (!quote) return null;
  const english = quote.en && quote.en.trim() && quote.en !== quote.text ? quote.en : null;
  const date = checkedDate(quote.checked, lang);
  return h('figure.quote',
    h('blockquote', { cite: quote.url || null },
      h('p.quote-text', { lang: quote.lang || null }, excerpt(quote.text)),
      english ? h('p.quote-en', { lang: 'en' }, excerpt(english)) : null),
    h('figcaption.quote-meta', [ui.quoteFromSource, date ? fill(ui.checkedOn, { date }) : null].filter(Boolean).join(' · ')));
}

const list = (value) => (Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : []);

export function hasVerification(v) {
  const d = v?.data;
  return !!(d && (d.title || d.intro || list(d.stats).length || list(d.steps).length || list(d.caught).length || d.limits));
}

export function verificationSection(v, ctx) {
  if (!hasVerification(v)) return null;
  const { data } = v;
  const { ui } = ctx;
  const stats = list(data.stats).filter((s) => s.value);
  const steps = list(data.steps).filter((s) => s.role || s.text);
  const caught = list(data.caught).filter((c) => c.claim || c.verdict);
  return h('section.checked', { id: 'how-checked', 'aria-labelledby': 'hc-title', lang: v.lang !== ctx.lang ? LANG_TAG[v.lang] || v.lang : null },
    h('header.hc-head',
      h('span.hc-mark', { 'aria-hidden': 'true', lang: 'ja' }, ui.howCheckedJa),
      h('h2.hc-title', { id: 'hc-title' }, ctx.inline(data.title || ui.howChecked)),
      data.intro ? h('p.hc-intro', ctx.inline(data.intro)) : null),
    stats.length ? h('ul.hc-stats', stats.map((s) => h('li.hc-stat',
      h('span.hc-num', String(s.value)),
      s.label ? h('span.hc-label', ctx.inline(s.label)) : null))) : null,
    steps.length ? h('ol.hc-steps', steps.map((s, i) => h('li.hc-step',
      h('p.hc-step-head',
        h('span.hc-step-n', { 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')),
        s.role ? h('span.hc-seal', ctx.inline(s.role)) : null),
      s.text ? h('p.hc-step-text', ctx.inline(s.text)) : null))) : null,
    caught.length ? h('div.hc-caught',
      h('h3.hc-sub', ui.caughtTitle),
      h('ul', caught.map((c) => h('li.hc-catch',
        c.claim ? h('p.hc-claim', h('s', ctx.inline(c.claim))) : null,
        c.verdict ? h('p.hc-verdict', h('span.hc-arrow', { 'aria-hidden': 'true' }, '→'), h('span', ctx.inline(c.verdict))) : null,
        c.detail ? h('p.hc-detail', ctx.inline(c.detail)) : null)))) : null,
    data.limits ? h('div.hc-limits',
      h('h3.hc-sub', ui.limitsTitle),
      h('p', ctx.inline(data.limits))) : null);
}
