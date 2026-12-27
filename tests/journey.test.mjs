import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const JOURNEY = fileURLToPath(new URL('../app/journey/', import.meta.url));
const DATA = join(JOURNEY, 'data');
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const realOrFixture = (name) => (existsSync(join(DATA, name)) ? read(join(DATA, name)) : read(join(DATA, 'fixture', name)));
const optional = (name) => (existsSync(join(DATA, name)) ? read(join(DATA, name)) : null);

const places = realOrFixture('places.json');
const facts = { ...realOrFixture('facts.json'), ...(optional('facts-story.json') || {}) };
const photos = (optional('photo-index.json') || { photos: {} }).photos;
const route = read(join(DATA, 'route.json'));
const regionIds = new Set(places.regions.map((r) => r.id));
const spotIds = new Set(places.spots.map((s) => s.id));
const realStories = ['en', 'ja'].map((l) => optional(`story.${l}.json`)).filter(Boolean);
const stories = realStories.length ? realStories : ['en', 'ja'].map((l) => read(join(DATA, 'fixture', `story.${l}.json`)));
const BLOCKS = new Set(['p', 'photo', 'gallery', 'fact', 'pull', 'tip', 'aside', 'h3']);

test('journey places: regions have boxes, spots are unique, placed in Japan and in a known region', () => {
  assert.ok(regionIds.has('japan'));
  for (const r of places.regions) assert.ok(r.bbox.length === 4 && r.bbox[0] < r.bbox[2] && r.bbox[1] < r.bbox[3], 'bbox of ' + r.id);
  assert.equal(spotIds.size, places.spots.length, 'unique spot ids');
  for (const s of places.spots) {
    assert.ok(regionIds.has(s.region), `${s.id}: region ${s.region}`);
    assert.ok(s.lon > 122 && s.lon < 154 && s.lat > 20 && s.lat < 46, `${s.id}: coordinates`);
    assert.ok(s.name?.en && s.name?.ja, `${s.id}: names`);
  }
});

test('journey facts: every fact has a title, a text and a web source', () => {
  for (const [id, f] of Object.entries(facts)) {
    assert.ok(f.title?.en && f.text?.en, id + ': title and text');
    assert.ok(/^https?:\/\//.test(f.source?.url || ''), id + ': source url');
  }
});

test('journey story: known block types, regions, spots and facts; photos exist; languages share chapter ids', () => {
  for (const story of stories) {
    const ids = story.chapters.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length, `${story.lang}: unique chapter ids`);
    for (const ch of story.chapters) {
      assert.ok(!ch.region || regionIds.has(ch.region), `${story.lang}/${ch.id}: region ${ch.region}`);
      assert.ok(!ch.spot || spotIds.has(ch.spot), `${story.lang}/${ch.id}: spot ${ch.spot}`);
      for (const b of ch.blocks) {
        assert.ok(BLOCKS.has(b.type), `${story.lang}/${ch.id}: block type ${b.type}`);
        for (const m of JSON.stringify(b).matchAll(/\{fact:([\w-]+)\}/g)) assert.ok(facts[m[1]], `${story.lang}/${ch.id}: fact ${m[1]}`);
        if (b.type === 'fact') assert.ok(facts[b.id], `${story.lang}/${ch.id}: fact block ${b.id}`);
        if (b.spot) assert.ok(spotIds.has(b.spot), `${story.lang}/${ch.id}: block spot ${b.spot}`);
        if (realStories.length) for (const id of [b.type === 'photo' ? b.id : null, ...(b.ids || [])].filter(Boolean)) assert.ok(photos[id], `${story.lang}/${ch.id}: photo ${id} is not built (run tools/build-journey-photos.py)`);
      }
    }
  }
  if (realStories.length === 2) assert.deepEqual(realStories[1].chapters.map((c) => c.id), realStories[0].chapters.map((c) => c.id), 'ja and en chapters match');
});

test('journey photos: both sizes on disk, nothing excluded by the owner, total weight within budget', () => {
  const files = new Set(existsSync(join(JOURNEY, 'photos')) ? readdirSync(join(JOURNEY, 'photos')) : []);
  for (const id of Object.keys(photos)) {
    assert.ok(files.has(`${id}-l.webp`) && files.has(`${id}-s.webp`), id + ' files');
    assert.notEqual(id, 'P183', 'P183 must not be used');
  }
  for (const f of files) assert.ok(photos[f.split('-')[0]], f + ' is not in photo-index.json');
  const total = Object.values(photos).reduce((a, p) => a + p.bytes, 0);
  assert.ok(total < 26 * 1024 * 1024, `photo weight ${(total / 1048576).toFixed(1)} MB`);
});

test('journey route and map: legs arrive in known regions, the map data decodes', () => {
  for (const leg of route.legs) {
    assert.ok(regionIds.has(leg.arrive), `${leg.id}: arrive ${leg.arrive}`);
    assert.ok(leg.path.length >= 2, leg.id);
  }
  const map = optional('map.json');
  if (!map) return;
  assert.ok(map.attribution.length >= 1 && map.q > 0);
  for (const ring of map.overview.rings) {
    assert.equal(ring.p.length % 2, 0);
    assert.equal(ring.f.filter((_, i) => i % 2).reduce((a, n) => a + n, 0), ring.p.length / 2, 'one flag per vertex');
  }
});

test('Cyrillic is allowed only in the hidden Russian data folder of the journey', async () => {
  const { cyrillicAllowed } = await import('../tools/cyrillic-allow.mjs');
  for (const ok of ['app/journey/data/ru/story.ru.json', 'app/journey/data/ru/facts.ru.json', 'app\\journey\\data\\ru\\covers.ru.json']) assert.ok(cyrillicAllowed(ok), ok);
  for (const no of ['app/journey/data/story.en.json', 'app/journey/data/ru/nested/x.json', 'app/journey/data/ru/notes.md', 'app/journey/data/rux/story.json', 'app/journey/js/main.js', 'app/data/ru/x.json', 'tools/ru/x.json', 'README.md']) assert.ok(!cyrillicAllowed(no), no);
});

test('hidden Russian story, when present, mirrors the English chapters', () => {
  const ru = optional('ru/story.ru.json');
  const en = optional('story.en.json');
  if (!ru || !en) return;
  assert.deepEqual(ru.chapters.map((c) => c.id), en.chapters.map((c) => c.id));
});

const CHAR_COUNTED = new Set(['ja', 'zh']);

function quoteLength(text, lang) {
  const clean = String(text || '').trim();
  if (CHAR_COUNTED.has(String(lang || '').split('-')[0])) return { count: Array.from(clean.replace(/\s+/g, '')).length, limit: 45, unit: 'characters' };
  return { count: clean ? clean.split(/\s+/).length : 0, limit: 15, unit: 'words' };
}

function quoteProblems(where, q) {
  const out = [];
  if (!q || typeof q !== 'object') return [`${where}: not an object`];
  if (typeof q.text !== 'string' || !q.text.trim()) out.push(`${where}: empty text`);
  if (typeof q.lang !== 'string' || !/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(q.lang)) out.push(`${where}: lang "${q.lang}"`);
  const { count, limit, unit } = quoteLength(q.text, q.lang);
  if (count > limit) out.push(`${where}: ${count} ${unit}, limit ${limit}`);
  if (q.lang && !q.lang.startsWith('en') && !(typeof q.en === 'string' && q.en.trim())) out.push(`${where}: a ${q.lang} quote needs an English rendering`);
  if ('en' in q && typeof q.en !== 'string') out.push(`${where}: en is not text`);
  if (!/^https?:\/\//.test(q.url || '')) out.push(`${where}: url`);
  return out;
}

test('journey quotes: the length rule counts words in spaced languages and characters in Japanese', () => {
  assert.deepEqual(quoteLength('one two three', 'en'), { count: 3, limit: 15, unit: 'words' });
  assert.ok(quoteLength(Array(16).fill('w').join(' '), 'en').count > 15);
  assert.ok(quoteLength(Array(15).fill('w').join(' '), 'fr').count <= 15);
  assert.deepEqual(quoteLength('不忍池は上野恩賜公園の南にある池', 'ja'), { count: 16, limit: 45, unit: 'characters' });
  assert.ok(quoteLength('あ'.repeat(46), 'ja').count > 45);
  assert.deepEqual(quoteProblems('x', { text: 'a b', lang: 'ja', url: 'https://example.org' }), ['x: a ja quote needs an English rendering']);
});

test('journey quotes: quotes.json, when present, quotes known facts and aside sources within the length limits', () => {
  const quotes = optional('quotes.json');
  if (!quotes) return;
  assert.match(quotes.checked || '', /^\d{4}-\d{2}-\d{2}$/, 'checked is an ISO date');
  assert.ok(!Number.isNaN(Date.parse(quotes.checked)), 'checked is a real date');
  const asideUrls = new Set(stories.flatMap((s) => s.chapters.flatMap((c) => c.blocks.filter((b) => b.type === 'aside' && b.source?.url).map((b) => b.source.url))));
  const problems = [];
  for (const [id, q] of Object.entries(quotes.facts || {})) {
    if (!facts[id]) problems.push(`facts.${id}: unknown fact id`);
    problems.push(...quoteProblems(`facts.${id}`, q));
  }
  for (const [url, q] of Object.entries(quotes.asides || {})) {
    if (!asideUrls.has(url)) problems.push(`asides[${url}]: no aside cites this url`);
    problems.push(...quoteProblems(`asides[${url}]`, q));
  }
  assert.deepEqual(problems, []);
});

const VERIFICATION_FILES = { en: 'verification.en.json', ja: 'verification.ja.json', ru: 'ru/verification.ru.json' };

function verificationProblems(lang, v) {
  const out = [];
  const text = (where, value) => { if (typeof value !== 'string' || !value.trim()) out.push(`${lang}: ${where} is not text`); };
  text('title', v.title);
  text('intro', v.intro);
  text('limits', v.limits);
  const rows = { stats: ['value', 'label'], steps: ['role', 'text'], caught: ['claim', 'verdict', 'detail'] };
  for (const [key, fields] of Object.entries(rows)) {
    if (!Array.isArray(v[key]) || !v[key].length) { out.push(`${lang}: ${key} is not a non-empty list`); continue; }
    v[key].forEach((row, i) => fields.forEach((f) => text(`${key}[${i}].${f}`, row?.[f])));
  }
  return out;
}

test('journey verification: each language file has the methods-box shape and matches the English one row for row', () => {
  const files = Object.fromEntries(Object.entries(VERIFICATION_FILES).map(([lang, f]) => [lang, optional(f)]).filter(([, v]) => v));
  const problems = Object.entries(files).flatMap(([lang, v]) => verificationProblems(lang, v));
  assert.deepEqual(problems, []);
  if (!files.en) {
    assert.equal(Object.keys(files).length, 0, 'translations of the verification box need the English file');
    return;
  }
  for (const [lang, v] of Object.entries(files)) {
    for (const key of ['stats', 'steps', 'caught']) assert.equal(v[key].length, files.en[key].length, `${lang}: ${key} rows match English`);
  }
});
