const BASE = new URL('../data/', import.meta.url);
const FORCE_FIXTURE = new URLSearchParams(location.search).has('fixture');
const HIDDEN_DIRS = { ru: 'ru' };

async function getJson(path) {
  const res = await fetch(new URL(path, BASE), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  const type = res.headers.get('content-type') || '';
  if (type.includes('text/html')) throw new Error(`${path}: not JSON`);
  return res.json();
}

async function optional(path) {
  try { return await getJson(path); } catch { return null; }
}

async function realOrFixture(name) {
  const real = FORCE_FIXTURE ? null : await optional(name);
  if (real) return { value: real, fixture: false };
  const fixture = await getJson(`fixture/${name}`);
  return { value: fixture, fixture: true };
}

const shared = {};

export async function loadShared() {
  if (shared.ready) return shared;
  const [places, facts, factsStory, photos, route, map, covers, quotes] = await Promise.all([
    realOrFixture('places.json'),
    realOrFixture('facts.json'),
    optional('facts-story.json'),
    optional('photo-index.json'),
    optional('route.json'),
    optional('map.json'),
    optional('covers.json'),
    FORCE_FIXTURE ? null : optional('quotes.json'),
  ]);
  Object.assign(shared, {
    ready: true,
    places: places.value,
    facts: { ...facts.value, ...(factsStory || {}) },
    photos: photos?.photos || {},
    route: route || { legs: [], peaks: [], tokaido: [] },
    map,
    covers: covers?.chapters || {},
    quotes: quotes || null,
    fixture: { places: places.fixture, facts: facts.fixture },
  });
  return shared;
}

const extras = {};

export async function loadLangExtras(lang) {
  if (!HIDDEN_DIRS[lang] || extras[lang]) return;
  extras[lang] = true;
  const dir = HIDDEN_DIRS[lang];
  const [facts, covers, places] = await Promise.all([
    optional(`${dir}/facts.${lang}.json`),
    optional(`${dir}/covers.${lang}.json`),
    optional(`${dir}/places.${lang}.json`),
  ]);
  for (const [id, f] of Object.entries(facts || {})) {
    const fact = shared.facts[id];
    if (!fact) continue;
    shared.facts[id] = { ...fact, title: { ...fact.title, [lang]: f.title }, text: { ...fact.text, [lang]: f.text } };
  }
  for (const [id, c] of Object.entries(covers || {})) {
    const cover = shared.covers[id];
    if (!cover) continue;
    shared.covers[id] = { ...cover, caption: { ...(cover.caption || {}), [lang]: c.caption }, alt: { ...(cover.alt || {}), [lang]: c.alt } };
  }
  for (const item of [...shared.places.regions, ...shared.places.spots]) {
    const name = places?.[item.id];
    if (name) item.name = { ...item.name, [lang]: typeof name === 'string' ? name : name.name };
  }
}

const langFile = (name, lang) => (HIDDEN_DIRS[lang] ? `${HIDDEN_DIRS[lang]}/${name}.${lang}.json` : `${name}.${lang}.json`);

const verifications = {};

export async function loadVerification(lang) {
  if (lang in verifications) return verifications[lang];
  const own = FORCE_FIXTURE ? null : await optional(langFile('verification', lang));
  if (own) verifications[lang] = { data: own, lang };
  else verifications[lang] = lang === 'en' || FORCE_FIXTURE ? null : await loadVerification('en');
  return verifications[lang];
}

const stories = {};

export async function loadStory(lang) {
  if (stories[lang]) return stories[lang];
  const real = FORCE_FIXTURE ? null : await optional(langFile('story', lang));
  const realEn = FORCE_FIXTURE || real || lang === 'en' ? null : await optional('story.en.json');
  if (real) stories[lang] = { story: real, fixture: false };
  else if (realEn) stories[lang] = { story: realEn, fixture: false, fallback: 'en' };
  else stories[lang] = { story: await getJson(`fixture/story.${lang}.json`).catch(() => getJson('fixture/story.en.json')), fixture: true };
  return stories[lang];
}

let photoBase = null;

export function setPhotoBase(base) {
  photoBase = base;
}

export function photoUrl(id, size) {
  const file = `${id}-${size}.webp`;
  return photoBase === null ? new URL(`../photos/${file}`, import.meta.url).href : photoBase + file;
}
