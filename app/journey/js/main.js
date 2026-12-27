import { h, clear, reducedMotion } from './dom.js';
import { loadShared, loadStory, loadLangExtras } from './data.js';
import { LANGS, savedLang, saveLang, langById, uiStrings, hiddenLang, urlLang } from './i18n.js';
import { renderArticle } from './article.js';
import { createMap } from './map.js';
import { initPopover, closePopover } from './popover.js';
import { plain } from './markup.js';
import { readPref, writePref } from './store.js';

const $ = (id) => document.getElementById(id);
const els = {
  hero: $('hero'), story: $('story'), panel: $('map-panel'), title: $('mh-title'), progress: $('progress'),
  mapToggle: $('map-toggle'), lang: $('lang-switch'), theme: $('theme-toggle'), back: document.querySelector('.mh-back'), seal: document.querySelector('.mh-seal'),
};

const app = { shared: null, lang: 'en', ui: uiStrings('en'), story: null, chapters: [], legChapters: new Map(), map: null, active: -1, activeSpot: null, rendering: false, prerendered: !!els.story.querySelector('.chapter') };

function currentTheme() {
  const t = document.documentElement.dataset.theme;
  if (t === 'light' || t === 'dark') return t;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  writePref('theme', theme);
  document.querySelectorAll('meta[name=theme-color]').forEach((m) => { m.content = theme === 'dark' ? '#171613' : '#f5f1e7'; });
  themeLabel();
}

function themeLabel() {
  const label = currentTheme() === 'dark' ? app.ui.lightTheme : app.ui.darkTheme;
  els.theme.setAttribute('aria-label', label);
  els.theme.title = label;
}

function buildLangSwitch() {
  els.lang.setAttribute('aria-label', app.ui.language);
  clear(els.lang).append(...LANGS.map((l) => h('button', {
    type: 'button', lang: l.tag, 'aria-pressed': String(l.id === app.lang), title: l.name,
    on: { click: () => { if (l.id !== app.lang) switchLang(l.id); } },
  }, l.label)));
}

function assignLegs(chapters, story, legs) {
  const out = new Map();
  story.chapters.forEach((ch, i) => (ch.legs || []).forEach((id) => out.set(id, i)));
  let from = 0;
  for (const leg of legs) {
    if (out.has(leg.id)) { from = Math.max(from, out.get(leg.id)); continue; }
    let found = -1;
    for (let i = from; i < chapters.length; i++) {
      const c = chapters[i];
      if (leg.arrive === 'japan' ? c.spot === 'narita' || c.region === 'japan' : c.region === leg.arrive) { found = i; break; }
    }
    if (found < 0 && leg.arrive === 'japan') found = chapters.length - 1;
    if (found >= 0) { out.set(leg.id, found); from = found; }
  }
  return out;
}

function readingLine() {
  const mh = els.panel.offsetHeight && innerWidth < 1100 ? els.panel.offsetHeight : 0;
  const top = 52 + mh;
  return top + (innerHeight - top) * 0.33;
}

let ticking = false;
function onScroll() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    spy();
  });
}

function spy() {
  const doc = document.documentElement;
  const max = doc.scrollHeight - innerHeight;
  els.progress.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
  if (!app.chapters.length) return;
  const line = readingLine();
  let idx = -1;
  for (let i = 0; i < app.chapters.length; i++) {
    if (app.chapters[i].el.getBoundingClientRect().top <= line) idx = i;
    else break;
  }
  const heroGone = els.hero.getBoundingClientRect().bottom < 60;
  const chapterChanged = idx !== app.active;
  if (chapterChanged) setChapter(idx);
  let spot = idx >= 0 ? app.chapters[idx].spot : null;
  if (idx >= 0) {
    for (const el of app.chapters[idx].el.querySelectorAll('[data-spot]')) {
      if (el.getBoundingClientRect().top <= line) spot = el.dataset.spot;
      else break;
    }
  }
  if (spot !== app.activeSpot || chapterChanged) {
    app.activeSpot = spot;
    const ch = app.chapters[idx];
    const region = regionOfSpot(spot) || ch?.region || 'japan';
    app.map?.show(region, spot, { fromScroll: true, chapter: ch?.id });
  }
  els.title.classList.toggle('is-chapter', heroGone && idx >= 0);
}

function settleNotes() {
  const notes = [...els.story.querySelectorAll('.chapter > .note')];
  const wide = matchMedia('(min-width: 760px)').matches;
  for (const note of notes) note.classList.toggle('is-float', wide);
  if (!wide) return;
  for (const note of notes) {
    let last = null;
    for (let el = note.nextElementSibling; el && el.matches('p.para'); el = el.nextElementSibling) last = el;
    const fits = last && note.getBoundingClientRect().bottom <= last.getBoundingClientRect().bottom + 24;
    if (!fits) note.classList.remove('is-float');
  }
}

let settleTimer = 0;
function scheduleSettle() {
  clearTimeout(settleTimer);
  settleTimer = setTimeout(settleNotes, 120);
}

function readAnchor() {
  if (scrollY < 1) return null;
  for (const section of els.story.querySelectorAll('.chapter')) {
    const kids = [...section.children];
    const index = kids.findIndex((el) => el.getBoundingClientRect().bottom > 0);
    if (index >= 0) return { id: section.id, index, top: kids[index].getBoundingClientRect().top };
  }
  return null;
}

function restoreAnchor(anchor) {
  const el = document.getElementById(anchor.id)?.children[anchor.index];
  if (el) scrollBy({ top: el.getBoundingClientRect().top - anchor.top, behavior: 'instant' });
}

function adoptImages(fresh, old) {
  const key = (img) => (img.parentElement?.localName === 'picture' ? 'picture ' : '') + img.src;
  const pool = new Map();
  for (const root of old) for (const img of root.querySelectorAll('img')) pool.set(key(img), [...(pool.get(key(img)) || []), img]);
  for (const root of fresh) {
    for (const img of [...root.querySelectorAll('img')]) {
      const prev = pool.get(key(img))?.shift();
      if (!prev) continue;
      for (const { name, value } of img.attributes) if (name !== 'src' && name !== 'srcset' && prev.getAttribute(name) !== value) prev.setAttribute(name, value);
      if (img.parentElement.localName === 'picture') img.parentElement.replaceWith(prev.parentElement);
      else img.replaceWith(prev);
    }
  }
}

function regionOfSpot(id) {
  return app.shared.places.spots.find((s) => s.id === id)?.region;
}

function setChapter(idx) {
  app.active = idx;
  app.map?.release();
  const ch = app.chapters[idx];
  clear(els.title);
  if (ch) {
    els.title.append(h('span.mh-kick', ch.kicker || ''), ch.title);
    const seal = ch.el.querySelector('.ch-seal');
    if (seal && !seal.classList.contains('is-stamped') && !reducedMotion()) seal.classList.add('is-stamped');
  } else els.title.append(plain(app.story?.title || ''));
  app.map?.setProgress(Math.max(idx, -1), app.legChapters);
}

function scrollToSpot(id) {
  const spot = app.shared.places.spots.find((s) => s.id === id);
  const target = els.story.querySelector(`[data-spot="${CSS.escape(id)}"]`)
    || app.chapters.find((c) => c.spot === id)?.el
    || (spot?.chapter && document.getElementById('ch-' + spot.chapter));
  if (!target) return;
  target.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  target.classList.remove('is-flash');
  void target.offsetWidth;
  target.classList.add('is-flash');
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
}

function applyMapPrefs() {
  const hidden = readPref('journey.map') === 'hidden';
  els.panel.classList.toggle('is-hidden', hidden);
  document.documentElement.classList.toggle('map-hidden', hidden);
  els.mapToggle.setAttribute('aria-expanded', String(!hidden));
  els.mapToggle.setAttribute('aria-label', hidden ? app.ui.showMap : app.ui.hideMap);
  els.mapToggle.querySelector('.mh-map-lbl').textContent = app.ui.map;
  const large = els.panel.classList.contains('is-large');
  if (app.map) {
    app.map.sizeButton.setAttribute('aria-label', large ? app.ui.shrinkMap : app.ui.enlargeMap);
    app.map.sizeButton.setAttribute('aria-pressed', String(large));
  }
}

function toggleMap() {
  const hidden = !els.panel.classList.contains('is-hidden');
  writePref('journey.map', hidden ? 'hidden' : 'shown');
  if (hidden) els.panel.classList.remove('is-large');
  applyMapPrefs();
}

function toggleLarge() {
  els.panel.classList.toggle('is-large');
  applyMapPrefs();
}

async function render(lang, keep) {
  app.rendering = true;
  const { story, fixture, fallback } = await loadStory(lang);
  const verification = null;
  app.lang = lang;
  app.story = story;
  app.ui = uiStrings(lang, fallback ? null : story.ui);
  document.documentElement.lang = langById(fallback || lang).tag;
  document.title = plain(story.title) || document.title;
  els.back.setAttribute('aria-label', app.ui.backToApp);
  els.seal.setAttribute('aria-label', app.ui.top);
  const anchor = app.prerendered ? readAnchor() : null;
  const heroEl = document.createElement('section');
  const storyEl = document.createElement('main');
  const { chapters } = renderArticle({ story, shared: app.shared, lang: fallback || lang, ui: app.ui, notice: fixture || app.shared.fixture.facts || app.shared.fixture.places ? app.ui.placeholder : fallback ? app.ui.translationPending : null, heroEl, storyEl, verification });
  if (app.prerendered) adoptImages([heroEl, storyEl], [els.hero, els.story]);
  els.hero.replaceChildren(...heroEl.childNodes);
  els.story.replaceChildren(...storyEl.childNodes);
  app.prerendered = false;
  app.chapters = chapters;
  app.map.setChapters(new Map(chapters.map((c) => [c.id, new Set([c.spot, ...[...c.el.querySelectorAll('[data-spot]')].map((el) => el.dataset.spot)].filter(Boolean))])));
  app.legChapters = assignLegs(chapters, story, app.shared.route.legs || []);
  buildLangSwitch();
  themeLabel();
  app.map.setText(app.ui, lang);
  applyMapPrefs();
  app.active = -2;
  app.activeSpot = undefined;
  if (keep) {
    const el = document.getElementById('ch-' + keep.id);
    if (el) scrollTo({ top: el.getBoundingClientRect().top + scrollY + keep.offset, behavior: 'auto' });
  }
  settleNotes();
  if (anchor) restoreAnchor(anchor);
  document.documentElement.classList.remove('relang');
  document.fonts?.ready.then(settleNotes);
  app.rendering = false;
  spy();
}

async function switchLang(id) {
  closePopover(false);
  const ch = app.chapters[app.active];
  const keep = ch ? { id: ch.id, offset: -ch.el.getBoundingClientRect().top } : null;
  saveLang(id);
  if (new URLSearchParams(location.search).has('lang')) history.replaceState(null, '', location.pathname + location.hash);
  await render(id, keep);
}

function showError(e) {
  console.error(e);
  document.documentElement.classList.remove('relang');
  if (app.prerendered) return;
  clear(els.story).append(h('p.loading', { role: 'alert' }, app.ui.loadError));
}

async function boot() {
  initPopover();
  if (app.prerendered) {
    settleNotes();
    document.fonts?.ready.then(settleNotes);
  }
  addEventListener('resize', scheduleSettle, { passive: true });
  els.theme.addEventListener('click', () => setTheme(currentTheme() === 'dark' ? 'light' : 'dark'));
  els.mapToggle.addEventListener('click', toggleMap);
  try {
    app.shared = await loadShared();
  } catch (e) {
    showError(e);
    return;
  }
  const lang = hiddenLang() || urlLang() || savedLang();
  await loadLangExtras(lang);
  app.ui = uiStrings(lang);
  app.map = createMap(els.panel, {
    places: app.shared.places, route: app.shared.route, map: app.shared.map, ui: app.ui, lang,
    onSpot: scrollToSpot, onSize: toggleLarge,
  });
  try {
    await render(lang);
  } catch (e) {
    showError(e);
    return;
  }
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll, { passive: true });
  if (location.hash.length > 1) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  document.documentElement.dataset.ready = '1';
}

boot();
