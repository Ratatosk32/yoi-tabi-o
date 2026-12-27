import { h } from './dom.js';

const TOKEN = /\{fact:([\w-]+)\}|\{ja:([^|}]+)\|([^|}]+)(?:\|([^}]+))?\}|\*([^*]+)\*|\[([^\]]+)\]\(((?:https?:\/\/|\.{0,2}\/)[^)\s]*)\)/g;

export function inline(text, ctx) {
  const frag = document.createDocumentFragment();
  let last = 0;
  for (const m of String(text || '').matchAll(TOKEN)) {
    if (m.index > last) frag.append(m.input.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1]) {
      const marker = ctx.factMarker(m[1]);
      if (marker) frag.append(marker);
    } else if (m[2]) frag.append(term(m[2].trim(), m[3].trim(), m[4]?.trim(), ctx));
    else if (m[5]) frag.append(h('em', inline(m[5], ctx)));
    else if (m[6]) frag.append(/^https?:/.test(m[7]) ? h('a', { href: m[7], target: '_blank', rel: 'noopener' }, m[6]) : h('a.cta', { href: m[7] }, m[6]));
  }
  if (last < String(text || '').length) frag.append(String(text).slice(last));
  return frag;
}

export function plain(text) {
  return String(text || '')
    .replace(/\{fact:[\w-]+\}/g, '')
    .replace(/\{ja:([^|}]+)\|([^|}]+)(?:\|[^}]+)?\}/g, '$2')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function term(kanji, romaji, gloss, ctx) {
  const isJa = ctx.lang === 'ja';
  const label = isJa ? `${kanji}（${romaji}）` : `${romaji}, ${kanji}${gloss ? ', ' + gloss : ''}`;
  const body = isJa
    ? h('span', { lang: 'ja' }, kanji)
    : h('ruby', h('i', romaji), h('rp', '('), h('rt', { lang: 'ja' }, kanji), h('rp', ')'));
  if (ctx.static) return h('span.term', { title: gloss || null }, body);
  const btn = h('button.term', { type: 'button', 'aria-label': label, 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, body);
  btn.addEventListener('click', () => ctx.openTerm(btn, { kanji, romaji, gloss }));
  return btn;
}
