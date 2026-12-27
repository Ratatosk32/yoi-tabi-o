import { h, clear } from './dom.js';
import { fill } from './i18n.js';
import { quoteFigure } from './verify.js';

const pop = () => document.getElementById('popover');
let opener = null;

export function factBody(fact, n, ui, lang, quote = null) {
  const t = (field) => (fact[field] && (fact[field][lang] || fact[field].en)) || '';
  return [
    h('p.fc-title', { id: 'pop-title' }, t('title')),
    h('p.fc-text', t('text')),
    fact.ja ? h('p.fc-term', h('span.k', { lang: 'ja' }, fact.ja), fact.romaji && lang !== 'ja' ? h('span.r', fact.romaji) : null) : null,
    quoteFigure(quote, ui, lang),
    fact.source?.url ? h('p.fc-source', h('a', { href: fact.source.url, target: '_blank', rel: 'noopener' }, `${ui.source}: ${fact.source.label || new URL(fact.source.url).hostname}`)) : null,
  ];
}

export function openFact(btn, fact, n, ui, lang, quote = null) {
  show(btn, 'fact', ui, [
    h('span.fc-num.seal-mini', { 'aria-hidden': 'true', style: { fontSize: '1.4rem' } }, String(n)),
    ...factBody(fact, n, ui, lang, quote),
  ], fill(ui.fact, { n }));
}

export function openTerm(btn, data, ui, lang) {
  const canSpeak = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance === 'function';
  show(btn, 'term', ui, [
    h('p.term-big', { lang: 'ja', id: 'pop-title' }, data.kanji),
    lang === 'ja' ? null : h('p.term-romaji', data.romaji),
    lang === 'ja' ? h('p.term-romaji', data.romaji) : null,
    data.gloss ? h('p.term-gloss', data.gloss) : null,
    canSpeak ? h('button.term-listen', { type: 'button', on: { click: () => speak(data.kanji) } }, ui.listen) : null,
  ], data.kanji);
}

function speak(text) {
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP';
    const voice = speechSynthesis.getVoices().find((v) => /^ja/i.test(v.lang));
    if (voice) u.voice = voice;
    u.rate = 0.85;
    speechSynthesis.speak(u);
  } catch {
    return;
  }
}

function show(btn, kind, ui, content, label) {
  const el = pop();
  if (opener === btn && !el.hidden) { closePopover(); return; }
  closePopover(false);
  opener = btn;
  clear(el);
  el.className = 'popover is-' + kind;
  el.dataset.label = kind === 'fact' ? ui.factLabel : '';
  el.setAttribute('aria-label', label);
  el.append(h('button.pop-close', { type: 'button', 'aria-label': ui.close, on: { click: () => closePopover() } }, '×'), ...content.filter(Boolean));
  el.hidden = false;
  btn.setAttribute('aria-expanded', 'true');
  position(el, btn);
  el.querySelector('.pop-close').focus({ preventScroll: true });
}

function position(el, btn) {
  el.style.top = el.style.left = el.style.bottom = el.style.right = '';
  if (innerWidth < 600) return;
  const r = btn.getBoundingClientRect();
  const w = el.offsetWidth, hgt = el.offsetHeight;
  const mapW = innerWidth >= 1100 ? document.getElementById('map-panel').offsetWidth : 0;
  const maxLeft = innerWidth - mapW - w - 16;
  const left = Math.max(16, Math.min(maxLeft, r.left + r.width / 2 - w / 2));
  const below = r.bottom + 10;
  const top = below + hgt < innerHeight - 12 ? below : Math.max(64, r.top - hgt - 10);
  Object.assign(el.style, { left: left + 'px', top: top + 'px', right: 'auto', bottom: 'auto' });
}

export function closePopover(restore = true) {
  const el = pop();
  if (el.hidden) return;
  el.hidden = true;
  if (opener) {
    opener.setAttribute('aria-expanded', 'false');
    if (restore) opener.focus({ preventScroll: true });
  }
  opener = null;
}

export function initPopover() {
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePopover(); });
  document.addEventListener('pointerdown', (e) => {
    const el = pop();
    if (el.hidden || el.contains(e.target) || e.target.closest('.fm, .term')) return;
    closePopover(false);
  });
  addEventListener('scroll', () => {
    const el = pop();
    if (!el.hidden && innerWidth >= 600 && opener) {
      const r = opener.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) closePopover(false);
    }
  }, { passive: true });
}
