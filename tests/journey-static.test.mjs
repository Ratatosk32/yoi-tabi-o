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
  assert.equal(ld.publisher['@type'], 'Organization');
  assert.ok(ld.publisher.name && ld.publisher.url);
  assert.deepEqual(ld.author, { '@type': 'Person', name: 'Oleksii Stavriianov', url: 'https://www.linkedin.com/in/oleksiistavriianov/' });
});

test('journey static: the colophon credits the photographs with a link that opens in a new tab', () => {
  const colophon = between(page, 'story').split('<footer class="colophon">')[1];
  assert.match(colophon, /<p class="credit-author">Photographs and direction: <a href="https:\/\/www\.linkedin\.com\/in\/oleksiistavriianov\/" target="_blank" rel="noopener">Oleksii Stavriianov<\/a><\/p>/);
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

test('journey static: source quotes and the "how it was checked" box render when their files exist, and nothing renders without them', async () => {
  const firstFact = [...JSON.stringify(data.story).matchAll(/\{fact:([\w-]+)\}/g)].map((m) => m[1]).find((id) => data.facts[id]);
  const aside = data.story.chapters.flatMap((c) => c.blocks).find((b) => b.type === 'aside' && b.source?.url);
  const quotes = {
    checked: '2026-12-27',
    facts: { [firstFact]: { text: '池の名は不忍池', lang: 'ja', en: 'The pond is called Shinobazu', url: data.facts[firstFact].source.url } },
    asides: { [aside.source.url]: { text: 'A short verbatim line from the page', lang: 'en', url: aside.source.url } },
  };
  const verification = {
    title: 'How this story was checked', intro: 'Every claim was opened at its source.',
    stats: [{ value: '249', label: 'claims checked' }, { value: '12', label: 'corrected' }],
    steps: [{ role: 'Researcher', text: 'Opened each source.' }, { role: 'Editor', text: 'Read it again.' }],
    caught: [{ claim: 'The pond is a lake', verdict: 'It is a pond', detail: 'The city site says pond.' }],
    limits: 'Sources can be wrong too.',
  };
  const rendered = await renderStatic({ quotes, verification });
  const story = rendered.story.replace(/>\s+</g, '><');
  const { hero } = rendered;
  assert.match(story, /<figure class="quote"><blockquote cite="[^"]+"><p class="quote-text" lang="ja">池の名は不忍池…<\/p><p class="quote-en" lang="en">The pond is called Shinobazu…<\/p><\/blockquote><figcaption class="quote-meta">Quoted from the source · checked 27 Dec 2026<\/figcaption><\/figure>/);
  const footnote = story.split('<li id="fn-1"')[1].split('</li>')[0];
  assert.match(footnote, /class="quote-text" lang="ja">池の名は不忍池/, 'the static sources list carries the quote');
  assert.ok(story.includes('<p class="quote-text" lang="en">A short verbatim line from the page…</p>'), 'aside quote');
  const box = story.split('<section class="checked" id="how-checked"')[1]?.split('</section>')[0] || '';
  assert.ok(box, 'how-checked section');
  assert.ok(story.indexOf('id="how-checked"') < story.indexOf('<footer class="colophon">'), 'the box sits before the sources');
  assert.match(box, /<span class="hc-num">249<\/span>/);
  assert.equal(box.split('<span class="hc-seal">').length - 1, 2);
  assert.match(box, /<p class="hc-claim"><s>The pond is a lake<\/s><\/p>/);
  assert.match(box, /Sources can be wrong too\./);
  assert.doesNotMatch(hero, /how-checked/);
  const bare = await renderStatic({ quotes: null, verification: null });
  assert.doesNotMatch(bare.story + bare.hero, /how-checked|class="quote"/);
});
