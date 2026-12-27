import io
import json
import math
import re
import sys
from pathlib import Path

from PIL import Image, ImageCms, ImageEnhance, ImageOps

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "app"
DATA = APP / "journey" / "data"
OUT = APP / "journey" / "photos"
INDEX = DATA / "photo-index.json"
STARTER = ROOT / "tools" / "content" / "journey-photos.json"
CATALOGUE = Path("D:/japan-journey/brief/photos.json")
FIXES = ROOT / "tools" / "content" / "journey-photo-fixes.json"

DEFAULT_COVER = "P080"
DEFAULT_COVER_TALL = "P079"
LARGE_EDGE = 1500
SMALL_EDGE = 640
WIDE_RATIO = 2.4
WIDE_LARGE_SHORT = 1000
WIDE_SMALL_SHORT = 420
LARGE_QUALITY = 66
SMALL_QUALITY = 70
SHARE_SIZE = (1200, 630)
SHARE_QUALITY = 84
SRGB = ImageCms.createProfile("sRGB")


def story_ids():
    ids = []
    for path in sorted(DATA.glob("story.*.json")):
        story = json.loads(path.read_text(encoding="utf-8"))
        for chapter in story.get("chapters", []):
            if chapter.get("cover"):
                ids.append(chapter["cover"])
            for block in chapter.get("blocks", []):
                if block.get("type") == "photo":
                    ids.append(block["id"])
                if block.get("type") == "gallery":
                    ids.extend(block.get("ids", []))
        ids.append(story.get("cover") or DEFAULT_COVER)
        ids.append(story.get("coverTall") or DEFAULT_COVER_TALL)
    covers = DATA / "covers.json"
    if ids and covers.exists():
        ids += [c["id"] for c in json.loads(covers.read_text(encoding="utf-8")).get("chapters", {}).values()]
    return ids


def wanted_ids(extra):
    from_story = story_ids()
    base = from_story if from_story else json.loads(STARTER.read_text(encoding="utf-8"))["ids"]
    seen = []
    for pid in base + extra:
        if pid not in seen:
            seen.append(pid)
    return seen, bool(from_story)


def to_srgb(image):
    icc = image.info.get("icc_profile")
    if not icc:
        return image.convert("RGB")
    try:
        source = ImageCms.ImageCmsProfile(io.BytesIO(icc))
        return ImageCms.profileToProfile(image.convert("RGB"), source, SRGB, outputMode="RGB")
    except (ImageCms.PyCMSError, OSError):
        return image.convert("RGB")


def percentile(histogram, fraction):
    total = sum(histogram)
    target = total * fraction
    running = 0
    for level, count in enumerate(histogram):
        running += count
        if running >= target:
            return level
    return 255


def gentle_levels(image):
    luminance = image.convert("L").histogram()
    low = percentile(luminance, 0.004)
    high = percentile(luminance, 0.996)
    low = min(low, 18)
    high = max(high, 236)
    gain = min(255 / max(high - low, 1), 1.12)
    table = [max(0, min(255, round((v - low) * gain))) for v in range(256)]
    stretched = image.point(table * 3)
    return Image.blend(image, stretched, 0.6)


def level(image, degrees):
    if not degrees:
        return image
    w, h = image.size
    t = math.radians(abs(degrees))
    scale = 1 / (math.cos(t) + max(w, h) / min(w, h) * math.sin(t))
    turned = image.rotate(-degrees, resample=Image.Resampling.BICUBIC, expand=False)
    cw, ch = round(w * scale), round(h * scale)
    left, top = (w - cw) // 2, (h - ch) // 2
    return turned.crop((left, top, left + cw, top + ch))


def trim(image, box):
    if not box:
        return image
    w, h = image.size
    left, top, right, bottom = box
    return image.crop((round(w * left), round(h * top), round(w * right), round(h * bottom)))


def correct(image):
    image = gentle_levels(image)
    image = ImageEnhance.Contrast(image).enhance(1.03)
    return ImageEnhance.Color(image).enhance(1.05)


def balance(image, fix):
    gain = 2 ** fix.get("exposure", 0)
    warmth = fix.get("warmth", 0)
    tint = fix.get("tint", 0)
    if gain == 1 and not warmth and not tint:
        return image
    gains = (gain * (1 + warmth), gain * (1 - tint), gain * (1 - warmth))
    return image.point([max(0, min(255, round(v * g))) for g in gains for v in range(256)])


def tone(image, fix):
    image = balance(image, fix)
    if fix.get("contrast"):
        image = ImageEnhance.Contrast(image).enhance(fix["contrast"])
    if fix.get("saturation"):
        image = ImageEnhance.Color(image).enhance(fix["saturation"])
    return image


def target_size(w, h, long_edge, wide_short):
    ratio = max(w, h) / min(w, h)
    if ratio >= WIDE_RATIO:
        short = min(wide_short, min(w, h))
        scale = short / min(w, h)
    else:
        scale = min(1.0, long_edge / max(w, h))
    return max(1, round(w * scale)), max(1, round(h * scale))


def save_webp(image, size, path, quality):
    resized = image.resize(size, Image.Resampling.LANCZOS)
    resized.save(path, "WEBP", quality=quality, method=6)
    return path.stat().st_size


def prepared(entry, fix):
    with Image.open(Path(entry["file"])) as raw:
        upright = ImageOps.exif_transpose(raw)
        upright.info["icc_profile"] = raw.info.get("icc_profile")
        return tone(correct(trim(level(to_srgb(upright), fix.get("level", 0)), fix.get("crop"))), fix)


def build(entry, fix):
    image = prepared(entry, fix)
    w, h = image.size
    large = target_size(w, h, LARGE_EDGE, WIDE_LARGE_SHORT)
    small = target_size(w, h, SMALL_EDGE, WIDE_SMALL_SHORT)
    pid = entry["id"]
    bytes_large = save_webp(image, large, OUT / f"{pid}-l.webp", LARGE_QUALITY)
    bytes_small = save_webp(image, small, OUT / f"{pid}-s.webp", SMALL_QUALITY)
    done = {"w": large[0], "h": large[1], "sw": small[0], "sh": small[1], "bytes": bytes_large + bytes_small}
    if fix:
        done["fix"] = fix
    return done


def share_id():
    path = DATA / "story.en.json"
    story = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    return story.get("cover") or DEFAULT_COVER


def build_share(entry, fix):
    image = prepared(entry, fix)
    w, h = image.size
    tw, th = SHARE_SIZE
    scale = max(tw / w, th / h)
    rw, rh = max(tw, round(w * scale)), max(th, round(h * scale))
    resized = image.resize((rw, rh), Image.Resampling.LANCZOS)
    focus = fix.get("shareFocus", 0.5)
    left = (rw - tw) // 2
    top = round((rh - th) * focus)
    name = f"{entry['id']}-share.jpg"
    path = OUT / name
    resized.crop((left, top, left + tw, top + th)).save(path, "JPEG", quality=SHARE_QUALITY, optimize=True, progressive=True)
    return {"id": entry["id"], "file": name, "w": tw, "h": th, "bytes": path.stat().st_size}


def main():
    extra = [a for a in sys.argv[1:] if re.fullmatch(r"P\d{3}", a)]
    force = "--force" in sys.argv
    catalogue = {p["id"]: p for p in json.loads(CATALOGUE.read_text(encoding="utf-8"))}
    ids, from_story = wanted_ids(extra)
    refused = [pid for pid in ids if catalogue.get(pid, {}).get("status") != "usable"]
    if refused:
        print("refused (not usable or unknown): " + ", ".join(refused))
        ids = [pid for pid in ids if pid not in refused]
    OUT.mkdir(parents=True, exist_ok=True)
    DATA.mkdir(parents=True, exist_ok=True)
    previous_index = json.loads(INDEX.read_text(encoding="utf-8")) if INDEX.exists() else {}
    previous = previous_index.get("photos", {})
    fixes = json.loads(FIXES.read_text(encoding="utf-8")).get("photos", {}) if FIXES.exists() else {}
    photos = {}
    for pid in ids:
        done = previous.get(pid)
        if done and not force and done.get("fix") == (fixes.get(pid) or None) and (OUT / f"{pid}-l.webp").exists() and (OUT / f"{pid}-s.webp").exists():
            photos[pid] = done
            continue
        photos[pid] = build(catalogue[pid], fixes.get(pid) or {})
        print(pid, photos[pid]["w"], "x", photos[pid]["h"], round(photos[pid]["bytes"] / 1024), "KB")
    keep = {f"{pid}-{size}.webp" for pid in photos for size in ("l", "s")}
    for stale in OUT.glob("*.webp"):
        if stale.name not in keep:
            stale.unlink()
    share = None
    sid = share_id()
    if catalogue.get(sid, {}).get("status") == "usable":
        done = previous_index.get("share")
        fix = fixes.get(sid) or {}
        if done and not force and done.get("id") == sid and done.get("fix") == (fix or None) and (OUT / done["file"]).exists():
            share = done
        else:
            share = build_share(catalogue[sid], fix)
            if fix:
                share["fix"] = fix
            print("share", share["file"], share["w"], "x", share["h"], round(share["bytes"] / 1024), "KB")
    for stale in OUT.glob("*-share.jpg"):
        if not share or stale.name != share["file"]:
            stale.unlink()
    total = sum(p["bytes"] for p in photos.values())
    index = {
        "selection": "story" if from_story else "starter",
        "totalBytes": total,
        "photos": photos,
    }
    if share:
        index["share"] = share
    INDEX.write_text(json.dumps(index, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(photos)} photos, {total / 1048576:.1f} MB, selection from {'story' if from_story else 'starter list'}")


if __name__ == "__main__":
    main()
