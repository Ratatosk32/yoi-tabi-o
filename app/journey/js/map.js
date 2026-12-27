import { h, svg, clear, reducedMotion } from './dom.js';
import { fill } from './i18n.js';
import { decode, pathData, screenPath, project, lonLatBox, bboxOf, interpolateZoom, ease, invMercY } from './geo.js';

const ZODIAC = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
const LABEL_SIDE = { kyoto: 'left', shizuoka: 'left' };
const NICE_KM = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];

export function createMap(panel, opts) {
  const { places, route, map, onSpot } = opts;
  let ui = opts.ui;
  let lang = opts.lang;
  const regions = new Map(places.regions.map((r) => [r.id, r]));
  const spots = places.spots.filter((s) => Number.isFinite(s.lon) && Number.isFinite(s.lat));
  const state = { W: 0, H: 0, cx: 138, cy: -36, k: 60, region: 'japan', spot: null, legs: new Set(), currentLeg: null, user: false, anim: 0 };

  const frame = h('div.map-frame');
  const svgEl = svg('svg', { class: 'map-svg', 'aria-hidden': 'true', focusable: 'false' });
  const defs = svg('defs', {},
    svg('pattern', { id: 'seigaiha', width: 28, height: 14, patternUnits: 'userSpaceOnUse' },
      ...seigaihaArcs()),
    svg('filter', { id: 'rough', x: '-5%', y: '-5%', width: '110%', height: '110%' },
      svg('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.045', numOctaves: 2, seed: 7, result: 'n' }),
      svg('feDisplacementMap', { in: 'SourceGraphic', in2: 'n', scale: 2.4, xChannelSelector: 'R', yChannelSelector: 'G' })),
    svg('filter', { id: 'brush', x: '-5%', y: '-5%', width: '110%', height: '110%' },
      svg('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.09', numOctaves: 2, seed: 3, result: 'n' }),
      svg('feDisplacementMap', { in: 'SourceGraphic', in2: 'n', scale: 3.2, xChannelSelector: 'R', yChannelSelector: 'G' })),
  );
  const sea = svg('rect', { class: 'm-sea', x: 0, y: 0, width: '100%', height: '100%' });
  const waves = svg('rect', { class: 'm-waves', x: 0, y: 0, width: '100%', height: '100%' });
  const world = svg('g', { class: 'm-world' });
  const rough = svg('g', { class: 'm-rough', filter: 'url(#rough)' }, world);
  const hillsG = svg('g', { class: 'm-hills' });
  const roadPath = svg('path', { class: 'm-road' });
  const legsG = svg('g', { class: 'm-legs', filter: 'url(#brush)' });
  svgEl.append(defs, sea, waves, rough, hillsG, roadPath, legsG);

  const layers = { overview: null, regions: new Map() };

  const legs = (route.legs || []).map((leg) => {
    const pts = leg.path.map(([lon, lat]) => project(lon, lat));
    const el = svg('path', { class: `m-leg ${leg.mode} is-pending` });
    const echo = leg.mode === 'shinkansen' ? svg('path', { class: `m-leg ${leg.mode} is-pending`, style: 'stroke-width:1.6;opacity:.55' }) : null;
    legsG.append(el);
    if (echo) legsG.append(echo);
    return { ...leg, pts, el, echo };
  });
  const tokaido = (route.tokaido || []).map(([lon, lat]) => project(lon, lat));
  const peaks = (route.peaks || []).map((p) => ({ ...p, pt: project(p.lon, p.lat) }));
  const hillEls = peaks.map((p) => {
    const g = svg('g', { class: p.kind === 'fuji' ? 'm-fuji' : 'm-hill-g' });
    if (p.kind === 'fuji') {
      g.append(
        svg('path', { class: 'm-fuji-body', d: 'M-17 0C-10-5-6-13-3.4-19.5L3.4-19.5C6-13 10-5 17 0Z' }),
        svg('path', { class: 'm-fuji-snow', d: 'M-6.4-12.6L-3.4-19.5L3.4-19.5L6.4-12.6L4.1-10.6L2.4-13L.6-10.2L-1.4-13.2L-3.6-10.4Z' }),
        svg('path', { class: 'm-hill-line', d: 'M-12 -1.5C-8-3.5-4-4-1-3.4M4-2.6C7-3.4 10-3 12.5-1.6' }));
    } else {
      g.append(
        svg('path', { class: 'm-hill', d: 'M-13 1C-10-3-8.5-7-5.5-8.5C-3-6.5-1.5-3.5 0 1Z' }),
        svg('path', { class: 'm-hill', d: 'M-5 1C-2.5-4.5 0-9.5 3-11C6.5-8.5 8-4 11 1Z' }),
        svg('path', { class: 'm-hill-line', d: 'M2.2-8.4C2.8-6 3.6-3.8 5.2-2' }));
    }
    hillsG.append(g);
    return g;
  });

  const marks = h('div.map-marks');
  const regionMarks = [...regions.values()].filter((r) => r.id !== 'japan').map((r) => {
    const b = r.bbox;
    const centre = spotsCentre(r.id) || [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    const btn = h('button.mk.mk-rg', {
      type: 'button',
      dataset: { region: r.id },
      on: { click: () => { state.user = true; go(r.id, state.spot, true); } },
    }, h('span.rg-dot'), h('span.mk-label', h('span.rg-ja', { lang: 'ja' }, shortName(r, 'ja')), h('span.rg-en', shortName(r, 'en'))));
    marks.append(btn);
    return { id: r.id, el: btn, pt: project(centre[0], centre[1]), label: btn.querySelector('.mk-label') };
  });
  const spotMarks = spots.map((s) => {
    const btn = h('button.mk.mk-spot', {
      type: 'button',
      dataset: { spot: s.id },
      on: { click: () => onSpot?.(s.id) },
    }, h('span.mk-seal', { lang: 'ja' }, sealChar(s)), h('span.mk-label', h('span.mk-ja', { lang: 'ja' }, s.name?.ja || ''), h('span.mk-en', s.name?.en || s.id)));
    marks.append(btn);
    return { s, el: btn, pt: project(s.lon, s.lat), label: btn.querySelector('.mk-label') };
  });
  const fujiPeak = peaks.find((p) => p.kind === 'fuji' && p.name && !spots.some((s) => Math.hypot(s.lon - p.lon, s.lat - p.lat) < 0.06));
  const fujiMark = fujiPeak ? h('div.mk.mk-peak', h('span.pk-label', h('span.mk-ja', { lang: 'ja' }, fujiPeak.name.ja), h('span.mk-en', fujiPeak.name.en))) : null;
  if (fujiMark) marks.append(fujiMark);
  const wardMarks = [];
  if (map) buildGeography();

  const back = h('button.map-back', { type: 'button', hidden: true, on: { click: () => { state.user = true; go('japan', state.spot, true); } } });
  const size = h('button.map-size', { type: 'button', on: { click: () => opts.onSize?.() } });
  const legLabel = h('p.map-leg-label', { 'aria-live': 'polite' });
  const scale = h('div.map-scale', { 'aria-hidden': 'true' }, h('b'), h('span'));
  const title = h('p.map-title', { lang: 'ja', 'aria-hidden': 'true' });
  frame.append(svgEl, marks, h('div.map-ui', back, legLabel, compass(), title, scale, size));
  clear(panel).append(frame);
  frame.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.region !== 'japan') { e.stopPropagation(); state.user = true; go('japan', state.spot, true); } });

  function spotsCentre(regionId) {
    const own = spots.filter((s) => s.region === regionId);
    if (!own.length) return null;
    return [own.reduce((a, s) => a + s.lon, 0) / own.length, own.reduce((a, s) => a + s.lat, 0) / own.length];
  }

  function buildGeography() {
    const q = map.q || 1e4;
    const ov = rings(map.overview.rings, q);
    layers.overview = svg('g', { class: 'm-layer m-ov' },
      svg('path', { class: 'm-land', d: pathData(ov.land, true) }),
      svg('path', { class: 'm-border', d: pathData(ov.border, false) }),
      svg('path', { class: 'm-coast-2', d: pathData(ov.coast, false) }),
      svg('path', { class: 'm-coast', d: pathData(ov.coast, false) }));
    world.append(layers.overview);
    for (const [id, r] of Object.entries(map.regions || {})) {
      const clipId = 'clip-' + id;
      const geo = rings(r.rings, q);
      const landD = pathData(geo.land, true);
      const g = svg('g', { class: 'm-layer m-rg is-off', 'data-region': id },
        svg('clipPath', { id: clipId }, svg('path', { d: landD })),
        svg('path', { class: 'm-land', d: landD }));
      const wardG = svg('g', { 'clip-path': `url(#${clipId})` });
      (r.wards || []).forEach((w, i) => {
        wardG.append(svg('path', { class: 'm-ward t' + ((Number(w.code) || i) % 4 + 1), d: pathData(w.rings.map((x) => decode(x, q)), true) }));
        if (w.en && w.label) {
          const mk = h('div.mk.mk-ward.is-off', { 'aria-hidden': 'true' }, h('span.mk-label', h('span.mk-ja.ward', { lang: 'ja' }, w.ja), h('span.mk-en.ward', w.en)));
          marks.prepend(mk);
          wardMarks.push({ region: id, el: mk, pt: project(w.label[0] / q, w.label[1] / q), label: mk.querySelector('.mk-label') });
        }
      });
      g.append(wardG);
      const inBox = (pts) => {
        const box = r.box.map((v) => v / q);
        return pts.some(([x, y]) => { const lat = invMercY(y); return x >= box[0] && x <= box[2] && lat >= box[1] && lat <= box[3]; });
      };
      for (const p of map.parks || []) {
        const parkRings = p.rings.map((x) => decode(x, q)).filter(inBox);
        if (parkRings.length) g.append(svg('path', { class: 'm-park', d: pathData(parkRings, true) }));
      }
      for (const rv of map.rivers || []) {
        const lines = rv.lines.map((x) => decode(x, q)).filter(inBox);
        if (lines.length) g.append(svg('path', { class: 'm-river', d: pathData(lines, false) }));
      }
      g.append(
        svg('path', { class: 'm-border', d: pathData(geo.border, false) }),
        svg('path', { class: 'm-coast-2', d: pathData(geo.coast, false) }),
        svg('path', { class: 'm-coast', d: pathData(geo.coast, false) }));
      world.append(g);
      layers.regions.set(id, g);
    }
  }

  function overviewBox() {
    const pts = spots.map((s) => project(s.lon, s.lat)).concat(legs.flatMap((l) => l.pts));
    const b = pts.length ? bboxOf(pts) : lonLatBox([129.5, 31, 146, 45.6]);
    const w = b[2] - b[0], hgt = b[3] - b[1];
    return [b[0] - w * 0.08, b[1] - hgt * 0.25, b[2] + w * 0.08, b[3] + hgt * 0.25];
  }

  function boxFor(regionId) {
    if (!regionId || regionId === 'japan' || !regions.has(regionId)) return overviewBox();
    return lonLatBox(regions.get(regionId).bbox);
  }

  function fit(box) {
    const padX = Math.min(48, state.W * 0.08), padTop = Math.min(56, state.H * 0.16), padBottom = Math.min(36, state.H * 0.1);
    const w = Math.max(box[2] - box[0], 1e-4), hgt = Math.max(box[3] - box[1], 1e-4);
    const k = Math.min((state.W - padX * 2) / w, (state.H - padTop - padBottom) / hgt);
    return { cx: (box[0] + box[2]) / 2, cy: (box[1] + box[3]) / 2 - (padTop - padBottom) / 2 / k, k };
  }

  const view = {
    toScreen: (p) => [(p[0] - state.cx) * state.k + state.W / 2, (p[1] - state.cy) * state.k + state.H / 2],
  };

  function applyView() {
    if (!state.W) return;
    world.setAttribute('transform', `matrix(${state.k} 0 0 ${state.k} ${state.W / 2 - state.cx * state.k} ${state.H / 2 - state.cy * state.k})`);
    roadPath.setAttribute('d', state.region === 'japan' ? screenPath(tokaido, view) : '');
    for (const leg of legs) {
      const d = screenPath(leg.pts, view);
      leg.el.setAttribute('d', d);
      if (leg.echo) leg.echo.setAttribute('transform', 'translate(.9 -.9)'), leg.echo.setAttribute('d', d);
    }
    const inRegion = state.region !== 'japan';
    peaks.forEach((p, i) => {
      const s = view.toScreen(p.pt);
      const show = p.kind === 'fuji' || !inRegion;
      hillEls[i].setAttribute('transform', `translate(${s[0].toFixed(1)} ${s[1].toFixed(1)})`);
      hillEls[i].style.display = show && onScreen(s, 40) ? '' : 'none';
    });
    if (fujiMark) {
      const s = view.toScreen(fujiPeak.pt);
      fujiMark.style.transform = `translate(${s[0].toFixed(1)}px, ${s[1].toFixed(1)}px)`;
      fujiMark.screen = s;
      fujiMark.classList.toggle('is-off', !onScreen(s, 10) || (inRegion && state.k > 3000));
    }
    for (const m of regionMarks) {
      const s = view.toScreen(m.pt);
      m.el.style.transform = `translate(${s[0].toFixed(1)}px, ${s[1].toFixed(1)}px)`;
      m.screen = s;
    }
    for (const m of spotMarks) {
      const s = view.toScreen(m.pt);
      m.el.style.transform = `translate(${s[0].toFixed(1)}px, ${s[1].toFixed(1)}px)`;
      m.screen = s;
    }
    for (const m of wardMarks) {
      const s = view.toScreen(m.pt);
      m.el.style.transform = `translate(${s[0].toFixed(1)}px, ${s[1].toFixed(1)}px)`;
      m.screen = s;
    }
    updateScale();
  }

  function onScreen(s, m) {
    return s[0] > -m && s[0] < state.W + m && s[1] > -m && s[1] < state.H + m;
  }

  function updateScale() {
    const lat = invMercY(state.cy);
    const kmPerPx = (111.32 * Math.cos((lat * Math.PI) / 180)) / state.k;
    const target = 70 * kmPerPx;
    const km = NICE_KM.reduce((best, v) => (Math.abs(v - target) < Math.abs(best - target) ? v : best), NICE_KM[0]);
    scale.firstChild.textContent = `${km < 1 ? km * 1000 + ' m' : km + ' ' + ui.km}`;
    scale.lastChild.style.width = Math.round(km / kmPerPx) + 'px';
  }

  function setLayers() {
    const inRegion = state.region !== 'japan' && layers.regions.has(state.region);
    layers.overview?.classList.toggle('is-off', inRegion);
    for (const [id, g] of layers.regions) g.classList.toggle('is-off', id !== state.region);
  }

  function setMarks() {
    const inRegion = state.region !== 'japan';
    back.hidden = !inRegion;
    for (const m of regionMarks) {
      m.el.classList.toggle('is-off', inRegion);
      m.el.classList.toggle('is-active', spotRegion(state.spot) === m.id);
      m.el.tabIndex = inRegion ? -1 : 0;
    }
    for (const m of spotMarks) {
      const roomy = state.H >= 320;
      const ofChapter = !state.chapter || !state.chapterSpots || m.s.id === state.spot || !!state.chapterSpots.get(state.chapter)?.has(m.s.id);
      const visible = inRegion ? m.s.region === state.region && (roomy || ofChapter) : m.s.region === 'japan' || !regions.has(m.s.region);
      m.el.classList.toggle('is-other', visible && !ofChapter);
      m.other = !ofChapter;
      m.el.classList.toggle('is-off', !visible);
      m.el.classList.toggle('is-active', m.s.id === state.spot);
      m.el.tabIndex = visible ? 0 : -1;
      m.visible = visible;
    }
    for (const m of wardMarks) {
      m.visible = inRegion && m.region === state.region;
      m.el.classList.toggle('is-off', !m.visible);
    }
    const r = regions.get(state.region);
    title.textContent = inRegion && r?.name?.ja ? r.name.ja + '之図' : ui.mapTitle;
  }

  function placeLabels() {
    if (!state.W) return;
    const placed = [];
    const hit = (b) => placed.some((p) => b[0] < p[2] && b[2] > p[0] && b[1] < p[3] && b[3] > p[1]);
    const inside = (b) => b[0] >= 2 && b[2] <= state.W - 2 && b[1] >= 2 && b[3] <= state.H - 2;
    const place = (el, label, options, force) => {
      label.classList.remove('is-hidden');
      const lw = label.offsetWidth || 60, lh = label.offsetHeight || 40;
      const boxes = options.map((o) => ({ side: o.side, box: o.box(lw, lh) }));
      let pick = boxes.find((o) => inside(o.box) && !hit(o.box));
      if (!pick && force) pick = boxes.find((o) => inside(o.box)) || boxes[0];
      for (const side of ['left', 'above', 'below']) el.classList.toggle('label-' + side, pick?.side === side);
      label.classList.toggle('is-hidden', !pick);
      if (pick) placed.push(pick.box);
    };
    const visibleSpots = spotMarks.filter((m) => m.visible && m.screen);
    const visibleRegions = state.region === 'japan' ? regionMarks.filter((m) => m.screen) : [];
    for (const m of visibleSpots) placed.push([m.screen[0] - 12, m.screen[1] - 12, m.screen[0] + 12, m.screen[1] + 12]);
    for (const m of visibleRegions) placed.push([m.screen[0] - 9, m.screen[1] - 9, m.screen[0] + 9, m.screen[1] + 9]);
    const spotSides = ([x, y]) => [
      { side: 'right', box: (w, h) => [x + 14, y - h / 2, x + 14 + w, y + h / 2] },
      { side: 'left', box: (w, h) => [x - 14 - w, y - h / 2, x - 14, y + h / 2] },
    ];
    const regionSides = ([x, y], first) => {
      const r = { side: 'right', box: (w, h) => [x + 12, y - 12, x + 12 + w, y - 12 + h] };
      const l = { side: 'left', box: (w, h) => [x - 12 - w, y - 12, x - 12, y - 12 + h] };
      const a = { side: 'above', box: (w, h) => [x - w / 2, y - 12 - h, x + w / 2, y - 12] };
      const b = { side: 'below', box: (w, h) => [x - w / 2, y + 12, x + w / 2, y + 12 + h] };
      return first === 'left' ? [l, r, b, a] : [r, l, b, a];
    };
    const active = visibleSpots.find((m) => m.s.id === state.spot);
    if (active) place(active.el, active.label, spotSides(active.screen), true);
    const activeRegion = visibleRegions.find((m) => m.id === spotRegion(state.spot));
    const regionOrder = activeRegion ? [activeRegion, ...visibleRegions.filter((m) => m !== activeRegion)] : visibleRegions;
    for (const m of regionOrder) place(m.el, m.label, regionSides(m.screen, LABEL_SIDE[m.id]), m === activeRegion);
    for (const m of visibleSpots) if (m !== active && !m.other) place(m.el, m.label, spotSides(m.screen), false);
    for (const m of visibleSpots) if (m !== active && m.other) place(m.el, m.label, spotSides(m.screen), false);
    if (fujiMark && fujiMark.screen && !fujiMark.classList.contains('is-off')) {
      const [x, y] = fujiMark.screen;
      place(fujiMark, fujiMark.querySelector('.pk-label'), [
        { side: 'right', box: (w, h) => [x + 14, y - 34, x + 14 + w, y - 34 + h] },
        { side: 'left', box: (w, h) => [x - 14 - w, y - 34, x - 14, y - 34 + h] },
      ], false);
    }
    for (const m of wardMarks.filter((w) => w.visible && w.screen)) {
      m.label.classList.remove('is-hidden');
      const lw = m.label.offsetWidth || 40, lh = m.label.offsetHeight || 40;
      const [x, y] = m.screen;
      const b = [x - lw / 2 - 4, y - lh / 2 - 4, x + lw / 2 + 4, y + lh / 2 + 4];
      const ok = !hit(b) && inside(b);
      m.label.classList.toggle('is-hidden', !ok);
      if (ok) placed.push(b);
    }
  }

  function spotRegion(id) {
    return spots.find((s) => s.id === id)?.region;
  }

  function go(regionId, spotId, animate) {
    const target = regions.has(regionId) ? regionId : 'japan';
    const changed = target !== state.region;
    state.spot = spotId || null;
    const dest = fit(boxFor(target));
    cancelAnimationFrame(state.anim);
    const finish = () => {
      Object.assign(state, dest);
      state.region = target;
      frame.classList.remove('is-moving');
      setLayers();
      setMarks();
      applyView();
      placeLabels();
    };
    if (!animate || reducedMotion() || !state.W || (!changed && Math.abs(Math.log(dest.k / state.k)) < 0.01 && Math.hypot(dest.cx - state.cx, dest.cy - state.cy) * state.k < 2)) {
      finish();
      return;
    }
    const from = [state.cx, state.cy, state.W / state.k];
    const to = [dest.cx, dest.cy, state.W / dest.k];
    const path = interpolateZoom(from, to);
    const duration = Math.min(1700, Math.max(650, Math.abs(path.S) * 520));
    const t0 = performance.now();
    let swapped = false;
    frame.classList.add('is-moving');
    if (changed) { state.regionNext = target; for (const m of [...spotMarks, ...wardMarks]) m.el.classList.add('is-off'); for (const m of regionMarks) m.el.classList.add('is-off'); }
    const tick = (now) => {
      const t = Math.min(1, (now - t0) / duration);
      const [cx, cy, w] = path.at(ease(t));
      Object.assign(state, { cx, cy, k: state.W / w });
      if (changed && !swapped && t > 0.55) {
        swapped = true;
        state.region = target;
        setLayers();
      }
      applyView();
      if (t < 1) state.anim = requestAnimationFrame(tick);
      else finish();
    };
    state.anim = requestAnimationFrame(tick);
  }

  function setProgress(chapterIndex, legChapters) {
    let current = null;
    legs.forEach((leg) => {
      const at = legChapters.get(leg.id);
      const shown = at !== undefined && at <= chapterIndex;
      leg.el.classList.toggle('is-pending', !shown);
      leg.echo?.classList.toggle('is-pending', !shown);
      const isCurrent = shown && at === chapterIndex;
      leg.el.classList.toggle('is-current', isCurrent);
      if (isCurrent) current = leg;
    });
    legLabel.textContent = current ? current.label?.[lang] || current.label?.en || '' : '';
  }

  function resize() {
    const r = frame.getBoundingClientRect();
    if (!r.width || !r.height) return;
    state.W = r.width;
    state.H = r.height;
    svgEl.setAttribute('viewBox', `0 0 ${state.W} ${state.H}`);
    Object.assign(state, fit(boxFor(state.region)));
    setMarks();
    applyView();
    placeLabels();
  }

  function setText(nextUi, nextLang) {
    ui = nextUi;
    lang = nextLang;
    back.textContent = ui.backToJapan;
    back.setAttribute('aria-label', ui.backToJapanLabel);
    panel.setAttribute('aria-label', ui.mapRegion);
    for (const m of regionMarks) m.el.setAttribute('aria-label', fill(ui.zoomTo, { name: regions.get(m.id)?.name?.[lang] || regions.get(m.id)?.name?.en || m.id }));
    for (const m of spotMarks) m.el.setAttribute('aria-label', fill(ui.goTo, { name: m.s.name?.[lang] || m.s.name?.en || m.s.id }));
    const second = (n, fallback) => (lang === 'ja' ? n?.en : n?.[lang] || n?.en) || fallback;
    for (const m of spotMarks) m.el.querySelector('.mk-en').textContent = second(m.s.name, m.s.id);
    for (const m of regionMarks) m.el.querySelector('.rg-en').textContent = lang === 'ja' ? shortName(regions.get(m.id), 'en') : shortName(regions.get(m.id), lang);
    panel.classList.toggle('is-ja', lang === 'ja');
    setMarks();
    updateScale();
    placeLabels();
  }

  new ResizeObserver(() => resize()).observe(frame);
  setText(ui, lang);
  setLayers();
  setMarks();

  return {
    show(regionId, spotId, { fromScroll = false, chapter } = {}) {
      if (chapter !== undefined && chapter !== state.chapter) state.chapter = chapter;
      if (fromScroll && state.user) {
        state.spot = spotId || null;
        setMarks();
        placeLabels();
        return;
      }
      go(regionId || 'japan', spotId, true);
    },
    release() { state.user = false; },
    setChapters(map) { state.chapterSpots = map; },
    setProgress,
    setText,
    resize,
    sizeButton: size,
  };
}

function seigaihaArcs() {
  const arcs = [];
  const rows = [[0, 14], [14, 7], [28, 14], [0, 0], [28, 0]];
  for (const [cx, cy] of rows) {
    for (const r of [13, 9.5, 6, 2.6]) {
      arcs.push(svg('path', { class: 'm-wave-arc', d: `M${cx - r} ${cy}A${r} ${r} 0 0 1 ${cx + r} ${cy}` }));
    }
  }
  return arcs;
}

function rings(list, q) {
  const land = [], coast = [], border = [];
  for (const ring of list || []) {
    const pts = decode(ring.p, q);
    const n = pts.length;
    land.push(pts);
    const flags = [];
    for (let i = 0; i < ring.f.length; i += 2) for (let c = 0; c < ring.f[i + 1]; c++) flags.push(ring.f[i]);
    let start = flags.findIndex((f, i) => f !== flags[(i - 1 + n) % n]);
    if (start < 0) {
      if (flags[0] === 1) coast.push([...pts, pts[0]]);
      if (flags[0] === 2) border.push([...pts, pts[0]]);
      continue;
    }
    let run = null, runFlag = 0;
    for (let c = 0; c < n; c++) {
      const i = (start + c) % n;
      if (flags[i] !== runFlag) {
        if (run && runFlag === 1) coast.push(run);
        if (run && runFlag === 2) border.push(run);
        run = flags[i] ? [pts[i]] : null;
        runFlag = flags[i];
      }
      if (run) run.push(pts[(i + 1) % n]);
    }
    if (run && runFlag === 1) coast.push(run);
    if (run && runFlag === 2) border.push(run);
  }
  return { land, coast, border };
}

function shortName(region, lang) {
  if (region.label?.[lang]) return region.label[lang];
  const full = region.name?.[lang] || region.name?.en || region.id;
  return full.split('・')[0].split(' and ')[0];
}

function sealChar(spot) {
  const ja = spot.name?.ja || spot.name?.en || '?';
  return Array.from(ja)[0];
}

function compass() {
  const size = 64, c = size / 2, r = 25;
  const labels = ZODIAC.map((z, i) => {
    const a = (i * 30 - 90) * (Math.PI / 180);
    return svg('text', { x: (c + Math.cos(a) * r).toFixed(1), y: (c + Math.sin(a) * r).toFixed(1), class: i === 0 ? 'n' : '' }, z);
  });
  const ticks = Array.from({ length: 12 }, (_, i) => {
    const a = (i * 30 - 75) * (Math.PI / 180);
    return svg('line', { x1: (c + Math.cos(a) * 16).toFixed(1), y1: (c + Math.sin(a) * 16).toFixed(1), x2: (c + Math.cos(a) * 19).toFixed(1), y2: (c + Math.sin(a) * 19).toFixed(1), stroke: 'currentColor', 'stroke-width': 0.6, opacity: 0.6 });
  });
  return svg('svg', { class: 'map-compass', viewBox: `0 0 ${size} ${size}`, 'aria-hidden': 'true' },
    svg('circle', { cx: c, cy: c, r: 31, fill: 'var(--cartouche)', stroke: 'currentColor', 'stroke-width': 0.8, opacity: 0.9 }),
    svg('circle', { cx: c, cy: c, r: 19.5, fill: 'none', stroke: 'currentColor', 'stroke-width': 0.8 }),
    svg('circle', { cx: c, cy: c, r: 15.5, fill: 'none', stroke: 'currentColor', 'stroke-width': 0.5 }),
    svg('path', { d: `M${c} ${c - 14}L${c + 2.6} ${c}L${c} ${c + 14}L${c - 2.6} ${c}Z`, fill: 'currentColor', opacity: 0.75 }),
    svg('path', { d: `M${c} ${c - 14}L${c + 2.6} ${c}L${c - 2.6} ${c}Z`, fill: 'var(--map-route)' }),
    svg('path', { d: `M${c - 14} ${c}L${c} ${c - 2.6}L${c + 14} ${c}L${c} ${c + 2.6}Z`, fill: 'currentColor', opacity: 0.35 }),
    ...ticks,
    ...labels);
}
