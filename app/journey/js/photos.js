import { h, clear } from './dom.js';
import { photoUrl } from './data.js';
import { fill } from './i18n.js';
import { plain } from './markup.js';

const sequence = [];
let current = -1;
let env = null;

export function resetPhotos(context) {
  sequence.length = 0;
  env = context;
}

function register(id, caption, alt) {
  sequence.push({ id, caption, alt });
  return sequence.length - 1;
}

export function shape(meta) {
  if (!meta) return 'wide';
  const r = meta.w / meta.h;
  if (r >= 2.2) return 'pano';
  if (r >= 1.15) return 'wide';
  if (r <= 0.5) return 'scroll';
  return 'tall';
}

export function image(id, meta, { sizes = '100vw', eager = false, alt = '' } = {}) {
  if (!meta) return h('div.ph-missing', { role: 'img', 'aria-label': alt, style: { aspectRatio: '3 / 2', display: 'grid', placeItems: 'center', font: '600 12px/1.3 var(--font-ui)', color: 'var(--ink-3)', border: '1px dashed var(--line-strong)' } }, id);
  return h('img', {
    src: photoUrl(id, 's'),
    srcset: `${photoUrl(id, 's')} ${meta.sw}w, ${photoUrl(id, 'l')} ${meta.w}w`,
    sizes,
    width: meta.w,
    height: meta.h,
    alt,
    loading: eager ? 'eager' : 'lazy',
    decoding: 'async',
    fetchpriority: eager ? 'high' : null,
  });
}

export function figure(block, ctx, { cover = false } = {}) {
  const meta = ctx.photos[block.id];
  const kind = cover ? 'cover' : block.layout || shape(meta);
  const caption = block.caption || '';
  const alt = block.alt || plain(caption);
  const index = register(block.id, caption, alt);
  const sizes = kind === 'tall' || kind === 'scroll' ? '(min-width: 760px) 30rem, 100vw' : '(min-width: 1400px) 52rem, (min-width: 1100px) 56vw, 100vw';
  const img = image(block.id, meta, { sizes, alt, eager: cover && ctx.eager });
  const frame = h('div.ph-frame', block.focus ? { style: { '--focus': block.focus } } : null, img);
  const open = ctx.static
    ? h('a.ph-open', { href: photoUrl(block.id, 'l') }, frame)
    : h('button.ph-open', { type: 'button', 'aria-label': fill(ctx.ui.openPhoto, { alt: alt || block.id }), on: { click: () => openLightbox(index) } }, frame);
  const coverShape = !cover || !meta ? '' : meta.w / meta.h > 2 ? '.is-pano' : meta.h > meta.w ? '.is-tall' : '';
  return h('figure.ph' + (cover ? '.ch-cover' + coverShape : '.ph-' + kind), { dataset: { photo: block.id } },
    open,
    caption ? h('figcaption', ctx.inline(caption)) : null);
}

export function gallery(block, ctx) {
  const ids = (block.ids || []).filter(Boolean);
  const metas = ids.map((id) => ctx.photos[id]);
  const tall = metas.every((m) => m && m.h > m.w);
  const wide = metas.every((m) => m && m.w >= m.h);
  const captions = block.captions || [];
  const alts = block.alts || [];
  const grid = h('div.g-grid.n-' + ids.length + (tall ? '.both-tall' : '') + (wide ? '.both-wide' : ''));
  ids.forEach((id, i) => {
    const alt = alts[i] || plain(captions[i] || block.caption || '');
    const index = register(id, captions[i] || block.caption || '', alt);
    const style = block.focus?.[i] ? { '--focus': block.focus[i] } : null;
    const picture = image(id, metas[i], { sizes: '(min-width: 600px) 33vw, 50vw', alt });
    grid.append(ctx.static
      ? h('a', { href: photoUrl(id, 'l'), style }, picture)
      : h('button', { type: 'button', 'aria-label': fill(ctx.ui.openPhoto, { alt: alt || id }), style, on: { click: () => openLightbox(index) } }, picture));
  });
  return h('figure.gallery', { dataset: { photos: ids.join(' ') } }, grid, block.caption ? h('figcaption', ctx.inline(block.caption)) : null);
}

function lightbox() {
  return document.getElementById('lightbox');
}

export function openLightbox(index) {
  const dlg = lightbox();
  current = index;
  if (!dlg.open) {
    build(dlg);
    dlg.showModal();
    document.body.classList.add('locked');
  }
  paint();
}

function build(dlg) {
  const ui = env.ui;
  clear(dlg);
  dlg.setAttribute('aria-label', ui.photo);
  const stage = h('div.lb-stage');
  const bar = h('div.lb-bar', h('p.lb-cap', { id: 'lb-cap' }), h('span.lb-count', { 'aria-live': 'polite' }));
  dlg.append(
    stage,
    bar,
    h('button.lb-btn.lb-close', { type: 'button', 'aria-label': ui.close, on: { click: () => dlg.close() } }, '×'),
    h('button.lb-btn.lb-prev', { type: 'button', 'aria-label': ui.prevPhoto, on: { click: () => step(-1) } }, '←'),
    h('button.lb-btn.lb-next', { type: 'button', 'aria-label': ui.nextPhoto, on: { click: () => step(1) } }, '→'),
  );
  dlg.onclose = () => { document.body.classList.remove('locked'); };
  dlg.onkeydown = (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
  };
  let startX = null;
  stage.addEventListener('pointerdown', (e) => { startX = e.clientX; });
  stage.addEventListener('pointerup', (e) => {
    if (startX === null) return;
    const dx = e.clientX - startX;
    startX = null;
    if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
    else if (e.target === stage) dlg.close();
  });
}

function step(d) {
  const next = current + d;
  if (next < 0 || next >= sequence.length) return;
  current = next;
  paint();
}

function paint() {
  const dlg = lightbox();
  const item = sequence[current];
  const meta = env.photos[item.id];
  const stage = dlg.querySelector('.lb-stage');
  clear(stage);
  if (meta) stage.append(h('img', { src: photoUrl(item.id, 'l'), width: meta.w, height: meta.h, alt: item.alt, decoding: 'async' }));
  const cap = dlg.querySelector('.lb-cap');
  clear(cap).append(env.inlinePlain(item.caption));
  dlg.querySelector('.lb-count').textContent = `${current + 1} / ${sequence.length}`;
  dlg.querySelector('.lb-prev').disabled = current === 0;
  dlg.querySelector('.lb-next').disabled = current === sequence.length - 1;
  const ahead = sequence[current + 1];
  if (ahead && env.photos[ahead.id]) { const pre = new Image(); pre.src = photoUrl(ahead.id, 'l'); }
}
