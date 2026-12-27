import { readPref, writePref } from './store.js';

export const LANGS = [
  { id: 'en', tag: 'en', label: 'EN', name: 'English' },
  { id: 'ja', tag: 'ja', label: '日本語', name: '日本語' },
];

const DEFAULT_UI = {
  en: {
    backToApp: 'Back to the phrasebook',
    top: 'Top of the story',
    map: 'Map',
    mapRegion: 'Route map',
    showMap: 'Show the map',
    hideMap: 'Hide the map',
    enlargeMap: 'Enlarge the map',
    shrinkMap: 'Make the map smaller',
    backToJapan: 'Japan',
    backToJapanLabel: 'Back to the map of Japan',
    zoomTo: 'Zoom the map to {name}',
    goTo: '{name}: go to this place in the story',
    mapTitle: '旅程図',
    language: 'Language',
    darkTheme: 'Dark theme',
    lightTheme: 'Light theme',
    chapter: 'Chapter {n}',
    fact: 'Fact {n}',
    factLabel: '豆知識',
    source: 'Source',
    close: 'Close',
    listen: 'Listen',
    photo: 'Photo',
    openPhoto: 'Open the photo: {alt}',
    prevPhoto: 'Previous photo',
    nextPhoto: 'Next photo',
    ifYouGo: 'If you go',
    sources: 'Sources',
    backToText: 'Back to the text',
    credits: 'Credits',
    photoCredit: 'All photographs were taken on the journey. Colour and exposure corrected only; nothing added or removed.',
    scrollHint: 'Begin the story',
    readTime: '{n} min read',
    placeholder: 'Placeholder text: the finished story has not been delivered yet. Layout, map and photos are real.',
    translationPending: 'This translation is not ready yet, so the story is shown in English.',
    loadError: 'The story could not be loaded. Check the connection and reload.',
    km: 'km',
    menuTitle: 'Menu board',
    menuJa: 'お品書き',
    quoteFromSource: 'Quoted from the source',
    checkedOn: 'checked {date}',
    howChecked: 'How this story was checked',
    howCheckedLink: 'How it was checked',
    howCheckedJa: '検証',
    caughtTitle: 'Caught and corrected',
    limitsTitle: 'Limits of the check',
    creditPhotos: 'Photographs and direction',
  },
  ja: {
    backToApp: 'フレーズ帳に戻る',
    top: '記事の先頭へ',
    map: '地図',
    mapRegion: '旅程の地図',
    showMap: '地図を表示',
    hideMap: '地図を隠す',
    enlargeMap: '地図を大きく',
    shrinkMap: '地図を小さく',
    backToJapan: '日本全図',
    backToJapanLabel: '日本全体の地図に戻る',
    zoomTo: '{name}を拡大',
    goTo: '{name}：記事のこの場所へ',
    mapTitle: '旅程図',
    language: '言語',
    darkTheme: 'ダークテーマ',
    lightTheme: 'ライトテーマ',
    chapter: '第{n}章',
    fact: '豆知識 {n}',
    factLabel: '豆知識',
    source: '出典',
    close: '閉じる',
    listen: '聞く',
    photo: '写真',
    openPhoto: '写真を開く：{alt}',
    prevPhoto: '前の写真',
    nextPhoto: '次の写真',
    ifYouGo: '旅のヒント',
    sources: '出典一覧',
    backToText: '本文に戻る',
    credits: 'クレジット',
    photoCredit: '写真はすべて旅の途中で撮影したものです。明るさと色の補正のみで、何も加えたり消したりしていません。',
    scrollHint: '読み始める',
    readTime: '約{n}分',
    placeholder: '仮のテキストです。本文はまだ届いていません。レイアウト・地図・写真は本番のものです。',
    translationPending: '日本語版はまだ準備中のため、英語の本文を表示しています。',
    loadError: '記事を読み込めませんでした。接続を確認して再読み込みしてください。',
    km: 'km',
    menuTitle: 'お品書き',
    menuJa: 'お品書き',
    quoteFromSource: '出典からの引用',
    checkedOn: '{date}確認',
    howChecked: 'この記事の検証方法',
    howCheckedLink: '検証方法',
    howCheckedJa: '検証',
    caughtTitle: '見つけて直した誤り',
    limitsTitle: '検証の限界',
    creditPhotos: '写真・構成',
  },
};

export const HIDDEN_LANGS = [
  { id: 'ru', tag: 'ru', label: 'RU', name: 'Russian' },
];

export function hiddenLang() {
  const wanted = new URLSearchParams(location.search).get('lang');
  return HIDDEN_LANGS.some((l) => l.id === wanted) ? wanted : null;
}

export function urlLang() {
  const wanted = new URLSearchParams(location.search).get('lang');
  return LANGS.some((l) => l.id === wanted) ? wanted : null;
}

export function savedLang() {
  const saved = readPref('journey.lang');
  return LANGS.some((l) => l.id === saved) ? saved : LANGS[0].id;
}

export function saveLang(id) {
  if (!LANGS.some((l) => l.id === id)) return;
  writePref('journey.lang', id);
}

export function langById(id) {
  return [...LANGS, ...HIDDEN_LANGS].find((l) => l.id === id) || LANGS[0];
}

const ALIASES = { zoomOut: 'backToJapanLabel', previous: 'prevPhoto', next: 'nextPhoto', backToTop: 'top', langLabel: 'language', readingTime: 'readTimeFixed' };

export function uiStrings(id, fromStory) {
  const own = { ...(fromStory || {}) };
  for (const [from, to] of Object.entries(ALIASES)) if (typeof own[from] === 'string' && !(to in own)) own[to] = own[from];
  for (const [k, v] of Object.entries(own)) if (typeof v !== 'string') delete own[k];
  return { ...DEFAULT_UI.en, ...(DEFAULT_UI[id] || {}), ...own };
}

export function fill(template, values) {
  const text = String(template);
  if ('n' in values && !text.includes('{n}')) return `${text} ${values.n}`;
  return text.replace(/\{(\w+)\}/g, (_, k) => (k in values ? values[k] : `{${k}}`));
}
