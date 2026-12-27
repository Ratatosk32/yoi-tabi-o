import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP = join(ROOT, 'app');
const DATA = join(APP, 'journey', 'data');
const PAGE = join(APP, 'journey.html');
const SITE = 'https://yoi-tabi-o.noetx.com';
const SITE_NAME = 'Yoi tabi o';
const PAGE_URL = `${SITE}/journey`;
const PUBLISHED = '2026-12-27';
const PHOTO_BASE = 'journey/photos/';
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const LAYOUT = new Set(['main', 'section', 'header', 'footer', 'aside', 'article', 'figure', 'details', 'blockquote', 'div', 'ol', 'ul']);

class MiniNode {
  constructor() {
    this.parentNode = null;
    this.childNodes = [];
  }

  get firstChild() {
    return this.childNodes[0] || null;
  }

  append(...items) {
    for (const item of items) {
      const node = item instanceof MiniNode ? item : new MiniText(item);
      if (node instanceof MiniFragment) {
        for (const child of [...node.childNodes]) this.append(child);
        continue;
      }
      node.remove();
      node.parentNode = this;
      this.childNodes.push(node);
    }
  }

  remove() {
    if (!this.parentNode) return;
    const siblings = this.parentNode.childNodes;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentNode = null;
  }

  addEventListener() {}
}

class MiniText extends MiniNode {
  constructor(data) {
    super();
    this.data = String(data);
  }
}

class MiniFragment extends MiniNode {}

const kebab = (key) => key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

class MiniElement extends MiniNode {
  constructor(tag) {
    super();
    this.localName = tag.toLowerCase();
    this.attributes = new Map();
    this.styles = new Map();
    const element = this;
    this.style = {
      setProperty(name, value) {
        if (!element.attributes.has('style')) element.attributes.set('style', '');
        element.styles.set(name, String(value));
      },
    };
    this.dataset = new Proxy({}, {
      set(target, key, value) {
        element.setAttribute('data-' + kebab(String(key)), value);
        return true;
      },
      get(target, key) {
        return element.getAttribute('data-' + kebab(String(key))) ?? undefined;
      },
    });
  }

  get id() {
    return this.getAttribute('id') || '';
  }

  set className(value) {
    this.setAttribute('class', value);
  }

  get className() {
    return this.getAttribute('class') || '';
  }

  set textContent(value) {
    this.childNodes.forEach((child) => { child.parentNode = null; });
    this.childNodes = [];
    this.append(String(value));
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }
}

const miniDocument = {
  createElement: (tag) => new MiniElement(tag),
  createElementNS: (ns, tag) => new MiniElement(tag),
  createTextNode: (data) => new MiniText(data),
  createDocumentFragment: () => new MiniFragment(),
};

const escapeText = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (text) => escapeText(text).replace(/"/g, '&quot;');

function attributesHtml(el) {
  let out = '';
  for (const [name, value] of el.attributes) {
    const text = name === 'style' ? [...el.styles].map(([k, v]) => `${k}: ${v}`).join('; ') : value;
    out += ` ${name}="${escapeAttr(text)}"`;
  }
  return out;
}

function nodeHtml(node, depth) {
  if (node instanceof MiniText) return escapeText(node.data);
  const open = `<${node.localName}${attributesHtml(node)}>`;
  if (VOID.has(node.localName)) return open;
  const close = `</${node.localName}>`;
  const kids = node.childNodes;
  const layout = LAYOUT.has(node.localName) && kids.length && kids.every((k) => k instanceof MiniElement);
  if (!layout) return open + kids.map((k) => nodeHtml(k, depth)).join('') + close;
  return open + childrenHtml(node, depth + 1) + '\n' + '  '.repeat(depth) + close;
}

function childrenHtml(el, depth) {
  return el.childNodes.map((k) => '\n' + '  '.repeat(depth) + nodeHtml(k, depth)).join('');
}

function installDom() {
  globalThis.document ??= miniDocument;
  globalThis.Node ??= MiniNode;
  globalThis.location ??= new URL(PAGE_URL);
}

const readJson = (name) => JSON.parse(readFileSync(join(DATA, name), 'utf8'));
const optionalJson = (name) => (existsSync(join(DATA, name)) ? readJson(name) : null);

export function loadData() {
  return {
    story: readJson('story.en.json'),
    places: readJson('places.json'),
    facts: { ...readJson('facts.json'), ...(optionalJson('facts-story.json') || {}) },
    photoIndex: readJson('photo-index.json'),
    map: optionalJson('map.json'),
    covers: optionalJson('covers.json')?.chapters || {},
    quotes: optionalJson('quotes.json'),
    verification: optionalJson('verification.en.json'),
  };
}

export async function renderStatic(overrides = {}) {
  installDom();
  const { renderArticle } = await import('../app/journey/js/article.js');
  const { setPhotoBase } = await import('../app/journey/js/data.js');
  const { uiStrings } = await import('../app/journey/js/i18n.js');
  const { plain } = await import('../app/journey/js/markup.js');
  const { AUTHOR } = await import('../app/journey/js/article.js');
  const data = { ...loadData(), ...overrides };
  const ui = uiStrings('en', data.story.ui);
  const shared = { places: data.places, facts: data.facts, photos: data.photoIndex.photos, map: data.map, covers: data.covers, quotes: data.quotes };
  const verification = data.verification ? { data: data.verification, lang: 'en' } : null;
  const heroEl = new MiniElement('section');
  const storyEl = new MiniElement('main');
  setPhotoBase(PHOTO_BASE);
  try {
    renderArticle({ story: data.story, shared, lang: 'en', ui, notice: null, heroEl, storyEl, staticHtml: true, verification });
  } finally {
    setPhotoBase(null);
  }
  return {
    hero: childrenHtml(heroEl, 1).slice(1),
    story: childrenHtml(storyEl, 3).slice(1),
    meta: metaHtml(data, plain, AUTHOR),
  };
}

function shareAlt(story, id) {
  for (const ch of story.chapters) {
    for (const b of ch.blocks || []) {
      if (b.type === 'photo' && b.id === id && b.alt) return b.alt;
      const i = (b.ids || []).indexOf(id);
      if (i >= 0 && b.alts?.[i]) return b.alts[i];
    }
  }
  return '';
}

function metaHtml({ story, photoIndex }, plain, author) {
  const share = photoIndex.share;
  if (!share) throw new Error('photo-index.json has no share image: run python tools/build-journey-photos.py');
  const title = plain(story.title);
  const description = plain(story.dek);
  const image = `${SITE}/${PHOTO_BASE}${share.file}`;
  const alt = shareAlt(story, share.id);
  const meta = (key, name, content) => (content ? `<meta ${key}="${name}" content="${escapeAttr(content)}">` : null);
  const article = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: title,
    description,
    image: [image],
    datePublished: PUBLISHED,
    inLanguage: 'en',
    mainEntityOfPage: PAGE_URL,
    author: { '@type': 'Person', name: author.name, url: author.url },
    publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE + '/', logo: { '@type': 'ImageObject', url: `${SITE}/icons/icon-512.png` } },
  };
  return [
    `<title>${escapeText(title)}</title>`,
    meta('name', 'description', description),
    `<link rel="canonical" href="${PAGE_URL}">`,
    meta('property', 'og:type', 'article'),
    meta('property', 'og:site_name', SITE_NAME),
    meta('property', 'og:title', title),
    meta('property', 'og:description', description),
    meta('property', 'og:url', PAGE_URL),
    meta('property', 'og:locale', 'en_GB'),
    meta('property', 'og:image', image),
    meta('property', 'og:image:type', 'image/jpeg'),
    meta('property', 'og:image:width', String(share.w)),
    meta('property', 'og:image:height', String(share.h)),
    meta('property', 'og:image:alt', alt),
    meta('property', 'article:published_time', PUBLISHED),
    meta('name', 'twitter:card', 'summary_large_image'),
    meta('name', 'twitter:title', title),
    meta('name', 'twitter:description', description),
    meta('name', 'twitter:image', image),
    meta('name', 'twitter:image:alt', alt),
    `<script type="application/ld+json">${JSON.stringify(article).replace(/</g, '\\u003c')}</script>`,
  ].filter(Boolean).map((line) => '  ' + line).join('\n');
}

function inject(html, name, content, indent) {
  const pattern = new RegExp(`(<!-- static:${name} -->)[\\s\\S]*?(<!-- /static:${name} -->)`);
  if (!pattern.test(html)) throw new Error(`journey.html: marker static:${name} is missing`);
  return html.replace(pattern, (_, start, end) => `${start}\n${content}\n${indent}${end}`);
}

export async function buildStatic(html = readFileSync(PAGE, 'utf8')) {
  const parts = await renderStatic();
  let out = inject(html, 'meta', parts.meta, '  ');
  out = inject(out, 'hero', parts.hero, '');
  out = inject(out, 'story', parts.story, '');
  return out;
}

async function main() {
  const before = readFileSync(PAGE, 'utf8');
  const after = await buildStatic(before);
  if (after === before) {
    console.log('journey.html is up to date');
    return;
  }
  writeFileSync(PAGE, after);
  console.log(`journey.html updated, ${(Buffer.byteLength(after) / 1024).toFixed(1)} KB`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e); process.exit(1); });
