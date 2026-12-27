import { h, clear } from './dom.js';
import { inline, plain } from './markup.js';
import { fill } from './i18n.js';
import { figure, gallery, image, resetPhotos } from './photos.js';
import { factBody, openFact, openTerm } from './popover.js';
import { photoUrl } from './data.js';
import { quoteIndex, quoteFigure, verificationSection } from './verify.js';

export const AUTHOR = { name: 'Oleksii Stavriianov', url: 'https://www.linkedin.com/in/oleksiistavriianov/' };

const DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

export function kanjiNumber(n) {
  if (n < 10) return DIGITS[n] || String(n);
  if (n >= 100) return String(n);
  const tens = Math.floor(n / 10);
  return (tens > 1 ? DIGITS[tens] : '') + '十' + DIGITS[n % 10];
}

export function renderArticle({ story, shared, lang, ui, notice, heroEl, storyEl, staticHtml = false, verification = null }) {
  const facts = shared.facts;
  const photos = shared.photos;
  const order = [];
  const numberOf = (id) => {
    if (!facts[id]) return 0;
    if (!order.includes(id)) order.push(id);
    return order.indexOf(id) + 1;
  };
  const spotByJa = new Map(shared.places.spots.map((s) => [s.name?.ja, s.id]));
  const referenced = new Set();
  const quotes = quoteIndex(shared.quotes);

  const ctx = {
    lang, ui, photos, facts, quotes,
    static: staticHtml,
    eager: true,
    factNumber: numberOf,
    factMarker(id) {
      const fact = facts[id];
      if (!fact) return null;
      const n = numberOf(id);
      const title = (fact.title && (fact.title[lang] || fact.title.en)) || '';
      if (staticHtml) {
        const first = !referenced.has(id);
        referenced.add(id);
        return h('a.fm', { href: '#fn-' + n, id: first ? 'fnref-' + n : null, 'aria-label': `${fill(ui.fact, { n })}: ${title}`, dataset: { fact: id } }, String(n));
      }
      const btn = h('button.fm', { type: 'button', 'aria-label': `${fill(ui.fact, { n })}: ${title}`, 'aria-haspopup': 'dialog', 'aria-expanded': 'false', dataset: { fact: id } }, String(n));
      btn.addEventListener('click', () => openFact(btn, fact, n, ui, lang, quotes.fact(id)));
      return btn;
    },
    openTerm: (btn, data) => openTerm(btn, data, ui, lang),
  };
  ctx.inline = (text) => inline(text, ctx);
  resetPhotos({ ui, photos, inlinePlain: (t) => plain(t) });

  clear(heroEl).append(...hero(story, photos, ui, lang, countWords(story)));
  clear(storyEl);
  if (notice) storyEl.append(h('p.notice', { role: 'note' }, notice));
  if (story.dek) storyEl.append(h('p.dek', ctx.inline(story.dek)));

  const chapters = [];
  story.chapters.forEach((ch, ci) => {
    const section = h('section.chapter', { id: 'ch-' + ch.id, 'aria-labelledby': 'cht-' + ch.id, dataset: { chapter: ch.id, region: ch.region || '', spot: ch.spot || '' } });
    let blocks = ch.blocks || [];
    const pick = ch.cover ? { id: ch.cover, caption: ch.coverCaption, alt: ch.coverAlt, focus: ch.coverFocus } : shared.covers?.[ch.id] || null;
    let cover = null;
    if (pick && photos[pick.id]) {
      const promoted = blocks.find((b) => b.type === 'photo' && b.id === pick.id);
      const local = (v) => (v && typeof v === 'object' ? v[lang] || v.en : v);
      cover = promoted ? { ...promoted, focus: promoted.focus || pick.focus } : { id: pick.id, caption: local(pick.caption), alt: local(pick.alt), focus: pick.focus };
      if (promoted) blocks = blocks.filter((b) => b !== promoted);
    } else if (blocks[0]?.type === 'photo') {
      cover = blocks[0];
      blocks = blocks.slice(1);
    }
    if (cover) section.append(figure(cover, { ...ctx, eager: ci === 0 }, { cover: true }));
    const jaLen = ch.titleJa ? Array.from(ch.titleJa).length : 0;
    section.append(h('header.ch-head', { style: jaLen ? { '--ja-len': String(jaLen) } : null },
      h('span.ch-seal', { 'aria-hidden': 'true', lang: 'ja' }, kanjiNumber(ci + 1)),
      h('p.ch-kicker', kickerText(ch, ci, ui)),
      h('h2.ch-title', { id: 'cht-' + ch.id }, ctx.inline(ch.title)),
      ch.date ? h('p.ch-date', ch.date) : null,
      ch.titleJa && lang !== 'ja' ? h('p.ch-ja', { lang: 'ja', 'aria-hidden': 'true' }, ch.titleJa) : null,
      ch.titleJa && lang === 'ja' && ch.titleJa !== ch.title ? h('p.ch-ja', { lang: 'ja', 'aria-hidden': 'true' }, ch.titleJa) : null,
    ));
    let lead = true;
    for (const block of groupAsides(blocks)) {
      const el = block.type === 'menu' ? menuBoard(block, ctx) : renderBlock(block, ctx, lead);
      if (!el) continue;
      if (block.type === 'p') lead = false;
      const spot = block.spot || spotOf(block, facts, spotByJa);
      if (spot) el.dataset.spot = spot;
      section.append(el);
    }
    section.append(h('span.ch-divider', { 'aria-hidden': 'true' }));
    storyEl.append(section);
    chapters.push({ id: ch.id, el: section, region: ch.region, spot: ch.spot, title: plain(ch.title), kicker: kickerText(ch, ci, ui), index: ci });
  });

  const checked = verificationSection(verification, ctx);
  if (checked) storyEl.append(checked);
  storyEl.append(colophon(order, facts, shared, ui, lang, ctx.inline, staticHtml, quotes));
  return { chapters };
}

function groupAsides(blocks) {
  const out = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    let j = i;
    while (b.type === 'aside' && b.about && blocks[j + 1]?.type === 'aside' && blocks[j + 1].about === b.about) j++;
    if (j - i + 1 >= 3) {
      out.push({ type: 'menu', about: b.about, items: blocks.slice(i, j + 1) });
      i = j;
    } else out.push(b);
  }
  return out;
}

function menuBoard(group, ctx) {
  const wide = ctx.static || matchMedia('(min-width: 760px)').matches;
  const source = (b) => (b.source?.url ? h('p.note-source', h('a', { href: b.source.url, target: '_blank', rel: 'noopener' }, `${ctx.ui.source}: ${b.source.label || new URL(b.source.url).hostname}`)) : null);
  return h('aside.menu', { 'aria-label': `${ctx.ui.menuTitle}: ${plain(group.about)}` },
    h('p.menu-head', h('span.menu-ja', { lang: 'ja', 'aria-hidden': 'true' }, ctx.ui.menuJa), h('span.menu-about', plain(group.about))),
    h('div.menu-list', group.items.map((b) => h('article.menu-item',
      h('details', { open: wide || (b.text || '').length < 200 ? true : null },
        h('summary',
          h('h3.menu-dish',
            b.ja ? h('span.menu-kanji', { lang: 'ja' }, b.ja) : null,
            h('span.menu-name',
              b.romaji && ctx.lang !== 'ja' ? h('span.menu-romaji', b.romaji) : null,
              b.title ? h('span.menu-title', ctx.inline(b.title)) : null))),
        h('div.menu-body',
          b.text ? h('p.note-text', ctx.inline(b.text)) : null,
          quoteFigure(ctx.quotes.source(b.source?.url), ctx.ui, ctx.lang),
          source(b)))))));
}

function kickerText(ch, ci, ui) {
  const own = plain(ch.kicker || '');
  const label = fill(ui.chapter, { n: ci + 1 });
  if (!own) return label;
  const head = fill(ui.chapter, { n: '' }).trim().toLowerCase();
  return /^(chapter\b|第)/i.test(own) || (head && own.toLowerCase().startsWith(head)) ? own : `${label} · ${own}`;
}

function spotOf(block, facts, spotByJa) {
  const text = block.text || '';
  const fact = /\{fact:([\w-]+)\}/.exec(text);
  if (fact && facts[fact[1]]?.spot) return facts[fact[1]].spot;
  if (block.type === 'fact' && facts[block.id]?.spot) return facts[block.id].spot;
  for (const m of text.matchAll(/\{ja:([^|}]+)\|/g)) if (spotByJa.has(m[1].trim())) return spotByJa.get(m[1].trim());
  return null;
}

function renderBlock(block, ctx, lead) {
  switch (block.type) {
    case 'p': return h('p.para' + (lead ? '.lead' : ''), ctx.inline(block.text));
    case 'photo': return figure(block, ctx);
    case 'gallery': return gallery(block, ctx);
    case 'pull': return h('blockquote.pull', h('p', { style: { margin: 0 } }, ctx.inline(block.text)));
    case 'fact': {
      const fact = ctx.facts[block.id];
      if (!fact) return null;
      const n = ctx.factNumber(block.id);
      return h('aside.fact-card', { dataset: { label: ctx.ui.factLabel, fact: block.id }, 'aria-label': fill(ctx.ui.fact, { n }) },
        h('span.fc-num.seal-mini', { 'aria-hidden': 'true', style: { fontSize: '1.4rem' } }, String(n)),
        ...factBody(fact, n, ctx.ui, ctx.lang, ctx.quotes.fact(block.id)).map((el) => { if (el && el.id === 'pop-title') el.removeAttribute('id'); return el; }));
    }
    case 'tip': return h('aside.tip', { 'aria-label': block.title || ctx.ui.ifYouGo },
      h('p.tip-title', h('span.seal-mini', { 'aria-hidden': 'true', lang: 'ja' }, '旅'), block.title || ctx.ui.ifYouGo),
      h('ul', (block.items || []).map((it) => h('li', ctx.inline(it)))));
    case 'aside': return h('aside.note', { 'aria-label': plain(block.title || block.about || '') },
      h('p.note-head',
        block.ja ? h('span.note-ja', { lang: 'ja' }, block.ja) : null,
        block.romaji && ctx.lang !== 'ja' ? h('span.note-romaji', block.romaji) : null,
        block.about ? h('span.note-about', plain(block.about)) : null),
      block.title ? h('p.note-title', ctx.inline(block.title)) : null,
      block.text ? h('p.note-text', ctx.inline(block.text)) : null,
      quoteFigure(ctx.quotes.source(block.source?.url), ctx.ui, ctx.lang),
      block.source?.url ? h('p.note-source', h('a', { href: block.source.url, target: '_blank', rel: 'noopener' }, `${ctx.ui.source}: ${block.source.label || new URL(block.source.url).hostname}`)) : null);
    case 'h3': return h('h3.para-head', ctx.inline(block.text));
    default: return null;
  }
}

function countWords(story) {
  let n = 0;
  for (const ch of story.chapters) {
    for (const b of ch.blocks || []) {
      if (b.type !== 'p') continue;
      const text = plain(b.text);
      n += story.lang === 'ja' ? text.length / 2 : text.split(/\s+/).length;
    }
  }
  return n;
}

function hero(story, photos, ui, lang, words) {
  const wideId = story.cover && photos[story.cover] ? story.cover : photos.P080 ? 'P080' : Object.keys(photos)[0];
  const tallId = story.coverTall && photos[story.coverTall] ? story.coverTall : photos.P079 ? 'P079' : wideId;
  const pic = wideId ? h('picture.hero-img',
    tallId && photos[tallId] ? h('source', { media: '(max-aspect-ratio: 4/5)', srcset: `${photoUrl(tallId, 's')} ${photos[tallId].sw}w, ${photoUrl(tallId, 'l')} ${photos[tallId].w}w`, sizes: '100vw' }) : null,
    image(wideId, photos[wideId], { sizes: '100vw', eager: true, alt: '' })) : null;
  const minutes = Math.max(1, Math.round(words / 230));
  return [
    pic,
    h('p.hero-vertical', { lang: 'ja', 'aria-hidden': 'true' }, story.heroJa || '冬の日本　十三日', h('span.seal-mini', '旅')),
    h('div.hero-body',
      story.kicker ? h('p.hero-kicker', story.kicker) : null,
      h('h1.hero-title', plain(story.title)),
      story.subtitle ? h('p.hero-sub', plain(story.subtitle)) : null,
      h('p.hero-meta',
        story.dates ? h('span', story.dates) : null,
        ui.readTimeFixed ? h('span', ui.readTimeFixed) : words > 200 ? h('span', fill(ui.readTime, { n: minutes })) : null)),
    h('a.hero-scroll', { href: '#story', 'aria-label': ui.scrollHint }, '↓'),
  ];
}

function colophon(order, facts, shared, ui, lang, inlineText, staticHtml, quotes) {
  const t = (f, k) => (f[k] && (f[k][lang] || f[k].en)) || '';
  const sources = order.map((id, i) => ({ fact: facts[id], n: i + 1 })).filter(({ fact }) => fact?.source?.url);
  const link = (f) => h('a', { href: f.source.url, target: '_blank', rel: 'noopener' }, f.source.label || f.source.url);
  const entry = ({ fact: f, n }) => (staticHtml
    ? h('li', { id: 'fn-' + n, value: String(n) }, h('strong', t(f, 'title')), '. ', t(f, 'text'), ' ', ui.source, ': ', link(f), ' ', h('a.fn-back', { href: '#fnref-' + n, 'aria-label': ui.backToText }, '↩'), quoteFigure(quotes.fact(order[n - 1]), ui, lang))
    : h('li', t(f, 'title'), ' — ', link(f)));
  const mapCredits = shared.map?.attribution || [];
  return h('footer.colophon',
    sources.length ? [h('h2', ui.sources), h('ol', sources.map(entry))] : null,
    h('h2', ui.credits),
    h('p', ui.photoCredit),
    h('p.credit-author', `${ui.creditPhotos}: `, h('a', { href: AUTHOR.url, target: '_blank', rel: 'noopener' }, AUTHOR.name)),
    mapCredits.map((c) => h('p', c.url ? h('a', { href: c.url, target: '_blank', rel: 'noopener' }, c.label) : c.label)),
    ui.end ? h('div.end-line', h('p.end-text', inlineText(ui.end)), ui.endJa ? h('p.end-ja', { lang: 'ja' }, ui.endJa) : null) : null,
    h('div.end-seal', { 'aria-hidden': 'true' }, h('span.seal-mini', { lang: 'ja' }, '終')),
  );
}
