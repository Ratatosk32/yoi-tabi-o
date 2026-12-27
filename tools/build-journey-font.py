import json
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "app"
JOURNEY = APP / "journey"
DATA = JOURNEY / "data"
SRC = ROOT / "design" / "fonts" / "src" / "shipporimincho-ShipporiMincho-Medium.ttf"
OUT = JOURNEY / "fonts"
JA = re.compile(r"[　-〿぀-ヿ㐀-䶿一-鿿＀-￯]")
MARKER = re.compile(r"\{ja:([^|}]+)\|")
DISPLAY_KEYS = {"title", "subtitle", "kicker", "titleJa", "heroJa", "dates", "date"}


def load(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def walk_strings(value, keys=None, key=None):
    if isinstance(value, dict):
        for k, v in value.items():
            yield from walk_strings(v, keys, k)
    elif isinstance(value, list):
        for v in value:
            yield from walk_strings(v, keys, key)
    elif isinstance(value, str) and (keys is None or key in keys):
        yield value


def story_display(story):
    text = []
    for k in DISPLAY_KEYS:
        if isinstance(story.get(k), str):
            text.append(story[k])
    for ch in story.get("chapters", []):
        text += [ch.get(k, "") for k in DISPLAY_KEYS if isinstance(ch.get(k), str)]
        for b in ch.get("blocks", []):
            if b.get("type") == "pull":
                text.append(b.get("text", ""))
            if b.get("type") == "tip":
                text.append(b.get("title", ""))
            for s in walk_strings(b):
                text += MARKER.findall(s)
    return text


def corpus():
    text = []
    for folder in (DATA, DATA / "fixture"):
        for name in ("story.en.json", "story.ja.json"):
            story = load(folder / name)
            if story:
                text += story_display(story)
        places = load(folder / "places.json")
        if places:
            text += list(walk_strings(places))
        for name in ("facts.json", "facts-story.json"):
            facts = load(folder / name)
            if facts:
                for fact in facts.values():
                    text.append(fact.get("ja", ""))
                    text += list(walk_strings(fact.get("title", {})))
    for name in ("route.json", "map.json"):
        data = load(DATA / name)
        if data:
            text += [s for s in walk_strings(data) if JA.search(s)]
    for path in list((JOURNEY / "js").glob("*.js")) + [APP / "journey.html"]:
        text.append(path.read_text(encoding="utf-8"))
    return "".join(text)


def ranges(cps):
    cps = sorted(set(cps))
    out = []
    i = 0
    while i < len(cps):
        j = i
        while j + 1 < len(cps) and cps[j + 1] == cps[j] + 1:
            j += 1
        out.append(f"U+{cps[i]:04X}" if i == j else f"U+{cps[i]:04X}-{cps[j]:04X}")
        i = j + 1
    return ", ".join(out)


def main():
    if not SRC.exists():
        sys.exit(f"missing source font {SRC}")
    chars = sorted({c for c in JA.findall(corpus())})
    font = TTFont(SRC)
    have = set(font.getBestCmap())
    wanted = sorted({ord(c) for c in chars} & have)
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = ["kern", "palt", "vert", "vrt2", "locl", "ccmp"]
    opts.name_IDs = [0, 1, 2, 3, 4, 6, 13, 14]
    opts.notdef_outline = True
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=wanted)
    sub.subset(font)
    OUT.mkdir(parents=True, exist_ok=True)
    target = OUT / "journey-mincho.woff2"
    font.flavor = "woff2"
    font.save(target)
    licence = ROOT / "app" / "fonts" / "LICENSE-ShipporiMincho-OFL.txt"
    (OUT / "LICENSE-ShipporiMincho-OFL.txt").write_bytes(licence.read_bytes())
    css = (
        '@font-face {\n'
        '  font-family: "Journey Mincho"; font-style: normal; font-weight: 400 700; font-display: swap;\n'
        '  src: url("journey-mincho.woff2") format("woff2");\n'
        f'  unicode-range: {ranges(wanted)};\n'
        '}\n'
    )
    (OUT / "journey-fonts.css").write_text(css, encoding="utf-8")
    print(f"{len(wanted)} glyphs, {target.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
