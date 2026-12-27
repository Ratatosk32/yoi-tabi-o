import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildStatic, renderStatic, loadData } from '../tools/build-journey-static.mjs';
import { plain } from '../app/journey/js/markup.js';

const PAGE = fileURLToPath(new URL('../app/journey.html', import.meta.url));
const page = readFileSync(PAGE, 'utf8');
const between = (html, name) => html.split(`<!-- static:${name} -->`)[1].split(`<!-- /static:${name} -->`)[0];
const data = loadData();
const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

test('journey static: app/journey.html is in sync with the story and its data (run node tools/build-journey-static.mjs)', async () => {
  assert.ok(page === await buildStatic(page), 'journey.html is stale: run node tools/build-journey-static.mjs');
});

test('journey static: every chapter, photo and inline fact is in the HTML without JavaScript', () => {
  const story = between(page, 'story');
  const hero = between(page, 'hero');
  assert.match(hero, /<h1 class="hero-title">/);
  assert.doesNotMatch(story + hero, /<button\b/, 'no buttons in the static article');
  for (const ch of data.story.chapters) {
    assert.ok(story.includes(`<section class="chapter" id="ch-${ch.id}"`), ch.id);
    for (const b of ch.blocks) {
      for (const id of [b.type === 'photo' ? b.id : null, ...(b.ids || [])].filter(Boolean)) assert.ok(story.includes(`srcset="journey/photos/${id}-s.webp`), `${ch.id}: photo ${id}`);
      if (b.type === 'aside') assert.ok(story.includes(`>${escape(plain(b.title))}</`), `${ch.id}: aside ${b.title}`);
      if (b.type === 'p') assert.ok(story.includes(escape(b.text.split(/[{*[]/)[0].slice(0, 60))), `${ch.id}: paragraph`);
    }
  }
  const refs = [...story.matchAll(/href="#fn-(\d+)"/g)].map((m) => m[1]);
  assert.ok(refs.length > 10, 'fact markers are footnote links');
  for (const n of new Set(refs)) {
    assert.ok(story.includes(`<li id="fn-${n}"`), `footnote ${n}`);
    assert.equal(story.split(`id="fnref-${n}"`).length, 2, `one back-reference target for footnote ${n}`);
  }
});

test('journey static: sharing metadata and JSON-LD Article', () => {
  const meta = between(page, 'meta');
  const share = data.photoIndex.share;
  assert.equal(share.w, 1200);
  assert.equal(share.h, 630);
  for (const tag of ['og:title', 'og:description', 'og:image', 'og:url', 'twitter:card', 'twitter:image']) assert.match(meta, new RegExp(`"${tag}" content="[^"]+"`), tag);
  assert.match(meta, /<link rel="canonical" href="https:\/\/[^"]+\/journey">/);
  const ld = JSON.parse(/<script type="application\/ld\+json">(.*)<\/script>/.exec(meta)[1]);
  assert.equal(ld['@type'], 'Article');
  assert.equal(ld.datePublished, '2026-12-27');
  assert.equal(ld.inLanguage, 'en');
  assert.ok(ld.headline && ld.description && ld.image[0].endsWith(share.file));
  assert.ok(ld.publisher.name && !ld.author);
});

test('journey static: a menu board is one article per dish, not a numbered list', () => {
  const story = between(page, 'story');
  const menus = story.split('<aside class="menu"').slice(1).map((m) => m.split('</aside>')[0]);
  assert.ok(menus.length >= 1);
  for (const m of menus) {
    assert.doesNotMatch(m, /<ol|<li/);
    const dishes = m.split('<article class="menu-item">').length - 1;
    assert.ok(dishes >= 3);
    assert.equal(m.split('<h3 class="menu-dish">').length - 1, dishes);
  }
});

test('journey static: an added chapter id renders with its own seal, spot and cover without code changes', async () => {
  const story = structuredClone(data.story);
  const at = story.chapters.findIndex((c) => c.id === 'tokyo-again');
  const source = story.chapters[at];
  const half = Math.ceil(source.blocks.length / 2);
  const added = { ...source, id: 'tokyo-again-late', spot: 'ginza', title: 'Added chapter', blocks: source.blocks.slice(half) };
  story.chapters.splice(at, 1, { ...source, blocks: source.blocks.slice(0, half) }, added);
  const covers = { ...data.covers, 'tokyo-again-late': { id: 'P150', focus: '50% 40%' } };
  const { story: html } = await renderStatic({ story, covers });
  const section = html.split('<section class="chapter" id="ch-tokyo-again-late"')[1].split('</section>')[0];
  assert.match(section, /data-spot="ginza"/);
  assert.match(section, /<span class="ch-seal" aria-hidden="true" lang="ja">十一<\/span>/);
  assert.match(section, /<figure class="ph ch-cover[^"]*" data-photo="P150">/);
  assert.match(html, /<span class="ch-seal" aria-hidden="true" lang="ja">十二<\/span>/);
  const bare = await renderStatic({ story, covers: data.covers });
  const opener = added.blocks[0].type === 'photo' ? added.blocks[0].id : null;
  const uncovered = bare.story.split('<section class="chapter" id="ch-tokyo-again-late"')[1].split('</section>')[0];
  if (opener) assert.match(uncovered, new RegExp(`<figure class="ph ch-cover[^"]*" data-photo="${opener}">`));
  else assert.doesNotMatch(uncovered, /ch-cover/);
});
