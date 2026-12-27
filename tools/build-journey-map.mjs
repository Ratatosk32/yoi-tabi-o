import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'app', 'journey', 'data');
const RAW = process.argv[2] || 'D:/japan-journey/work/geo/raw';
const OSM = process.argv[3] || 'D:/japan-journey/work/geo/osm/features.json';
const Q = 1e4;
const OVERVIEW_TOLERANCE = 0.015;
const DETAIL_DIVISOR = 380;
const EXPAND = 0.9;
const RIVER_TOLERANCE = 0.00035;
const PARK_TOLERANCE = 0.00012;
const MIN_ISLAND = 0.002;
const OVERVIEW_BOX = [127.5, 30.5, 146.2, 45.8];

const MUNICIPAL_FILES = ['N03-21_13_210101.json', 'N03-21_26_210101.json', 'N03-21_29_210101.json', 'N03-21_22_210101.json', 'N03-21_14_210101.json', 'N03-21_12_210101.json', 'N03-21_11_210101.json'];

const WARD_EN = {
  '東京都千代田区': 'Chiyoda', '東京都中央区': 'Chuo', '東京都港区': 'Minato', '東京都新宿区': 'Shinjuku', '東京都文京区': 'Bunkyo',
  '東京都台東区': 'Taito', '東京都墨田区': 'Sumida', '東京都江東区': 'Koto', '東京都品川区': 'Shinagawa', '東京都目黒区': 'Meguro',
  '東京都大田区': 'Ota', '東京都世田谷区': 'Setagaya', '東京都渋谷区': 'Shibuya', '東京都中野区': 'Nakano', '東京都杉並区': 'Suginami',
  '東京都豊島区': 'Toshima', '東京都北区': 'Kita', '東京都荒川区': 'Arakawa', '東京都板橋区': 'Itabashi', '東京都練馬区': 'Nerima',
  '東京都足立区': 'Adachi', '東京都葛飾区': 'Katsushika', '東京都江戸川区': 'Edogawa',
  '京都府北区': 'Kita', '京都府上京区': 'Kamigyo', '京都府左京区': 'Sakyo', '京都府中京区': 'Nakagyo', '京都府東山区': 'Higashiyama',
  '京都府下京区': 'Shimogyo', '京都府南区': 'Minami', '京都府右京区': 'Ukyo', '京都府伏見区': 'Fushimi', '京都府山科区': 'Yamashina', '京都府西京区': 'Nishikyo',
  '奈良県奈良市': 'Nara',
  '静岡県葵区': 'Aoi', '静岡県駿河区': 'Suruga', '静岡県清水区': 'Shimizu', '静岡県伊豆市': 'Izu', '静岡県三島市': 'Mishima',
  '静岡県沼津市': 'Numazu', '静岡県伊豆の国市': 'Izunokuni', '静岡県富士市': 'Fuji', '静岡県富士宮市': 'Fujinomiya', '静岡県函南町': 'Kannami',
};

const RIVER_EN = {
  '隅田川': 'Sumida', '荒川': 'Arakawa', '神田川': 'Kanda', '日本橋川': 'Nihonbashi', '多摩川': 'Tama', '江戸川': 'Edo',
  '鴨川': 'Kamo', '桂川': 'Katsura', '高野川': 'Takano', '宇治川': 'Uji', '狩野川': 'Kano', '巴川': 'Tomoe', '安倍川': 'Abe',
  '富士川': 'Fuji', '大和川': 'Yamato', '佐保川': 'Saho',
};

const PARK_EN = {
  '皇居': 'Imperial Palace', '新宿御苑': 'Shinjuku Gyoen', '代々木公園': 'Yoyogi Park', '芝公園': 'Shiba Park',
  '奈良公園': 'Nara Park', '浜離宮恩賜庭園': 'Hama-rikyu', '明治神宮': 'Meiji Jingu',
};

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const ringsOf = (g) => (g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : []);
const outerRingsOf = (g) => (g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : []);
const key = (p) => `${p[0]},${p[1]}`;
const segKey = (a, b) => { const ka = key(a), kb = key(b); return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`; };

function regions() {
  const own = join(DATA, 'places.json');
  const file = existsSync(own) ? own : join(DATA, 'fixture', 'places.json');
  return readJson(file).regions.filter((r) => r.id !== 'japan');
}

function expand(b, factor) {
  const w = b[2] - b[0], h = b[3] - b[1], m = Math.max(w, h) * factor;
  return [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
}

function perpDistance(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  if (!dx && !dy) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function simplify(points, tolerance) {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let max = 0, index = -1;
    for (let i = s + 1; i < e; i++) {
      const d = perpDistance(points[i], points[s], points[e]);
      if (d > max) { max = d; index = i; }
    }
    if (max > tolerance && index > 0) { keep[index] = 1; stack.push([s, index], [index, e]); }
  }
  return points.filter((_, i) => keep[i]);
}

function simplifyCanonical(points, tolerance) {
  const reversed = key(points[0]) > key(points[points.length - 1]);
  const ordered = reversed ? points.slice().reverse() : points;
  const out = simplify(ordered, tolerance);
  return reversed ? out.reverse() : out;
}

function topology(features) {
  const owners = new Map();
  const rings = [];
  features.forEach((f, fi) => {
    for (const ring of ringsOf(f.geometry)) {
      const ri = rings.length;
      rings.push({ feature: fi, points: ring });
      for (let i = 0; i < ring.length - 1; i++) {
        const k = segKey(ring[i], ring[i + 1]);
        if (!owners.has(k)) owners.set(k, []);
        owners.get(k).push(ri);
      }
    }
  });
  return { owners, rings };
}

function splitRing(ring, ri, owners) {
  const pts = ring.points[ring.points.length - 1][0] === ring.points[0][0] && ring.points[ring.points.length - 1][1] === ring.points[0][1] ? ring.points.slice(0, -1) : ring.points.slice();
  const n = pts.length;
  const neighbour = (i) => {
    const list = owners.get(segKey(pts[i], pts[(i + 1) % n])) || [];
    const other = list.find((r) => r !== ri);
    return other === undefined ? -1 : other;
  };
  const tags = pts.map((_, i) => neighbour(i));
  const breaks = [];
  for (let i = 0; i < n; i++) if (tags[i] !== tags[(i - 1 + n) % n]) breaks.push(i);
  if (!breaks.length) return [{ neighbour: tags[0], points: [...pts, pts[0]], closed: true }];
  const runs = [];
  for (let b = 0; b < breaks.length; b++) {
    const start = breaks[b], end = breaks[(b + 1) % breaks.length];
    const run = [];
    for (let i = start; ; i = (i + 1) % n) {
      run.push(pts[i]);
      if (i === end && run.length > 1) break;
    }
    runs.push({ neighbour: tags[start], points: run, closed: false });
  }
  return runs;
}

function area(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(a / 2);
}

function generalise(features, tolerance, minArea) {
  const { owners, rings } = topology(features);
  const land = [];
  rings.forEach((ring, ri) => {
    const runs = splitRing(ring, ri, owners);
    const out = [];
    for (const run of runs) {
      const simplified = run.closed ? simplify(run.points, tolerance) : simplifyCanonical(run.points, tolerance);
      const flag = run.neighbour === -1 ? 1 : ri < run.neighbour ? 2 : 0;
      const pts = (out.length ? simplified.slice(1) : simplified).map((p) => [p[0], p[1], flag]);
      if (out.length) out[out.length - 1][2] = flag;
      out.push(...pts);
    }
    if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
    if (out.length >= 3 && area(out) >= minArea) land.push(Object.assign(out, { feature: ring.feature }));
  });
  return { land };
}

function clipRing(ring, box) {
  const edges = [
    (p) => p[0] >= box[0], (p) => p[0] <= box[2], (p) => p[1] >= box[1], (p) => p[1] <= box[3],
  ];
  const cut = [
    (a, b) => [box[0], a[1] + (b[1] - a[1]) * (box[0] - a[0]) / (b[0] - a[0])],
    (a, b) => [box[2], a[1] + (b[1] - a[1]) * (box[2] - a[0]) / (b[0] - a[0])],
    (a, b) => [a[0] + (b[0] - a[0]) * (box[1] - a[1]) / (b[1] - a[1]), box[1]],
    (a, b) => [a[0] + (b[0] - a[0]) * (box[3] - a[1]) / (b[1] - a[1]), box[3]],
  ];
  let out = ring;
  for (let e = 0; e < 4 && out.length; e++) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i], prev = input[(i - 1 + input.length) % input.length];
      const ci = edges[e](cur), pi = edges[e](prev);
      if (ci) {
        if (!pi) out.push([...cut[e](prev, cur), prev[2] || 0]);
        out.push(cur);
      } else if (pi) out.push([...cut[e](prev, cur), 0]);
    }
  }
  return out.length >= 3 ? out : null;
}

function encodeRing(points) {
  const flags = [];
  for (const p of points) {
    const f = p[2] || 0;
    if (flags.length && flags[flags.length - 2] === f) flags[flags.length - 1]++;
    else flags.push(f, 1);
  }
  return { p: encode(points, true), f: flags };
}

function clipLine(line, box) {
  const inside = (p) => p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3];
  const parts = [];
  let cur = [];
  for (let i = 0; i < line.length; i++) {
    const p = line[i];
    const keep = inside(p) || (i > 0 && inside(line[i - 1])) || (i < line.length - 1 && inside(line[i + 1]));
    if (keep) cur.push(p);
    else if (cur.length) { if (cur.length > 1) parts.push(cur); cur = []; }
  }
  if (cur.length > 1) parts.push(cur);
  return parts;
}

function encode(points, keepAll = false) {
  const out = [];
  let px = 0, py = 0;
  for (const p of points) {
    const x = Math.round(p[0] * Q), y = Math.round(p[1] * Q);
    if (!keepAll && out.length && x === px && y === py) continue;
    out.push(x - px, y - py);
    px = x; py = y;
  }
  return out;
}

function joinWays(ways) {
  const rings = [];
  const pool = ways.map((w) => w.slice());
  while (pool.length) {
    let ring = pool.shift();
    let grew = true;
    while (grew && key(ring[0]) !== key(ring[ring.length - 1])) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const w = pool[i];
        if (key(w[0]) === key(ring[ring.length - 1])) ring = ring.concat(w.slice(1));
        else if (key(w[w.length - 1]) === key(ring[ring.length - 1])) ring = ring.concat(w.slice().reverse().slice(1));
        else continue;
        pool.splice(i, 1); grew = true; break;
      }
    }
    if (key(ring[0]) === key(ring[ring.length - 1])) rings.push(ring);
  }
  return rings;
}

function osmLayers(boxes) {
  if (!existsSync(OSM)) return { rivers: [], parks: [] };
  const elements = readJson(OSM).elements;
  const geom = (g) => g.map((n) => [n.lon, n.lat]);
  const riverLines = new Map();
  const parkRings = new Map();
  for (const e of elements) {
    const name = e.tags?.name;
    if (e.type === 'way' && e.tags.waterway === 'river' && RIVER_EN[name]) {
      const line = simplify(geom(e.geometry), RIVER_TOLERANCE);
      for (const box of boxes) for (const part of clipLine(line, box)) {
        if (!riverLines.has(name)) riverLines.set(name, []);
        riverLines.get(name).push(part);
      }
    }
    if (PARK_EN[name]) {
      let rings = [];
      if (e.type === 'way' && key(e.geometry[0]) === key(e.geometry[e.geometry.length - 1])) rings = [geom(e.geometry)];
      if (e.type === 'relation') rings = joinWays(e.members.filter((m) => m.type === 'way' && m.role === 'outer' && m.geometry?.length).map((m) => geom(m.geometry)));
      for (const r of rings) {
        if (!parkRings.has(name)) parkRings.set(name, []);
        parkRings.get(name).push(simplify(r, PARK_TOLERANCE));
      }
    }
  }
  const mergeLines = (lines) => {
    const merged = [];
    const pool = lines.map((l) => l.slice());
    while (pool.length) {
      let line = pool.shift();
      let grew = true;
      while (grew) {
        grew = false;
        for (let i = 0; i < pool.length; i++) {
          const w = pool[i];
          if (key(w[0]) === key(line[line.length - 1])) line = line.concat(w.slice(1));
          else if (key(w[w.length - 1]) === key(line[0])) line = w.concat(line.slice(1));
          else continue;
          pool.splice(i, 1); grew = true; break;
        }
      }
      merged.push(line);
    }
    return merged;
  };
  const rivers = [...riverLines].map(([name, lines]) => ({ ja: name, en: RIVER_EN[name], lines: mergeLines(lines).map((l) => encode(simplify(l, RIVER_TOLERANCE))) }));
  const parks = [...parkRings].map(([name, rings]) => ({ ja: name, en: PARK_EN[name], rings: rings.filter((r) => r.length >= 4).map(encode) }));
  return { rivers, parks };
}

function wardsFor(box, tolerance) {
  const items = [];
  for (const file of MUNICIPAL_FILES) {
    const path = join(RAW, file);
    if (!existsSync(path)) continue;
    const features = readJson(path).features;
    const { land } = generalise(features, tolerance, 0);
    const byFeature = new Map();
    land.forEach((ring) => {
      const fi = ring.feature;
      const clipped = clipRing(ring, box);
      if (!clipped) return;
      clipped.forEach((p) => p.length = 2);
      if (!byFeature.has(fi)) byFeature.set(fi, []);
      byFeature.get(fi).push(clipped);
    });
    for (const [fi, parts] of byFeature) {
      const p = features[fi].properties;
      const ja = p.N03_004 || p.N03_003;
      const en = WARD_EN[(p.N03_001 || '') + ja] || null;
      const labelPoint = parts.slice().sort((a, b) => area(b) - area(a))[0];
      const centre = centroid(labelPoint);
      items.push({ ja, en, code: p.N03_007, label: [Math.round(centre[0] * Q), Math.round(centre[1] * Q)], rings: parts.map(encode) });
    }
  }
  return items;
}

function centroid(ring) {
  let x = 0, y = 0, a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    x += (ring[j][0] + ring[i][0]) * f; y += (ring[j][1] + ring[i][1]) * f; a += f;
  }
  if (!a) return ring[0];
  return [x / (3 * a), y / (3 * a)];
}

function main() {
  const prefectures = readJson(join(RAW, 'prefectures.json')).features;
  const overview = generalise(prefectures, OVERVIEW_TOLERANCE, MIN_ISLAND);
  const keepOverview = (ring) => ring.some((p) => p[0] >= OVERVIEW_BOX[0] && p[0] <= OVERVIEW_BOX[2] && p[1] >= OVERVIEW_BOX[1] && p[1] <= OVERVIEW_BOX[3]);
  const regionList = regions();
  const out = {
    attribution: [
      { label: 'Administrative boundaries: National Land Numerical Information (N03), MLIT Japan, CC BY 4.0, simplified via smartnews-smri/japan-topography', url: 'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2024.html' },
      { label: 'Rivers and parks: OpenStreetMap contributors, ODbL', url: 'https://www.openstreetmap.org/copyright' },
    ],
    q: Q,
    overview: { rings: overview.land.filter(keepOverview).map(encodeRing) },
    regions: {},
  };
  const boxes = [];
  for (const r of regionList) {
    const box = expand(r.bbox, EXPAND);
    const tolerance = Math.max(r.bbox[2] - r.bbox[0], r.bbox[3] - r.bbox[1]) / DETAIL_DIVISOR;
    const detail = generalise(prefectures, tolerance, 0);
    boxes.push(box);
    out.regions[r.id] = {
      box: box.map((v) => Math.round(v * Q)),
      rings: detail.land.map((ring) => clipRing(ring, box)).filter(Boolean).map(encodeRing),
      wards: wardsFor(box, tolerance * 1.4),
    };
  }
  const { rivers, parks } = osmLayers(boxes);
  out.rivers = rivers;
  out.parks = parks;
  const text = JSON.stringify(out);
  writeFileSync(join(DATA, 'map.json'), text + '\n');
  console.log(`map.json ${(text.length / 1024).toFixed(1)} KB, regions: ${regionList.map((r) => r.id).join(', ')}, rivers ${rivers.length}, parks ${parks.length}`);
}

main();
