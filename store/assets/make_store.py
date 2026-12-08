#!/usr/bin/env python3
"""Every picture and video of the App Store page, in all 50 store languages (#338).

Run from anywhere:
  python3 store/assets/make_store.py                      # everything, every language
  python3 store/assets/make_store.py uk de-DE             # just these languages
  python3 store/assets/make_store.py --only header ar-SA  # iphone, ipad, film, header or search

Words: texts.json. App screens: screens/ (real app, real articles, README says how).
art.html draws the pictures in Chrome, so every script and right-to-left text is set properly.
Out: store/assets/out/<locale>/ (not in git).

Sizes and safe areas are Apple's (README):
- header 3840x1646: words and art inside 1646x661 at (1097, 493); an iPhone shows about
  x 555-3285, and the store's back/share buttons float over y 400-665;
- search results 3840x2560: words and art inside 2168x1030 at (836, 765);
- preview film: 886x1920, 15-30 s, at most 30 fps, H.264 High 4.0, with a (silent) sound track.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

from PIL import Image, ImageDraw
from PIL.PngImagePlugin import PngInfo

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
TEXTS = json.load(open(os.path.join(HERE, "texts.json"), encoding="utf-8"))
KINDS = ("iphone", "ipad", "film", "header", "search")
RTL = ("ar-SA", "he", "ur-PK")
FPS = 30

# The app's news comes in four languages; every other page shows the English app.
# Catalan readers read the Spanish one.
SCREENS = {"uk": "uk", "ru": "ru", "es-ES": "es", "es-MX": "es", "ca": "es"}

# When the topic, the article and the question screen open in each film (seconds).
CUTS = {"en": (5.0, 8.2, 14.85), "uk": (5.0, 7.6, 14.65), "ru": (5.0, 7.6, 14.1), "es": (5.1, 7.8, 14.25)}
LAST = 4.0   # how long the question screen stays


def draw(path, w, h, **params):
    """One picture from art.html, drawn until two drawings are the same: about one in 400 comes out
    of Chrome with a damaged edge, in the right size and without an error (8 Dec 2026)."""
    seen = []
    for n in range(6):
        draw_once(f"{path}.{n}.png", w, h, **params)
        with Image.open(f"{path}.{n}.png") as im:
            pixels = im.convert("RGBA").tobytes()
        if pixels in seen:
            os.replace(f"{path}.{n}.png", path)
            return path
        seen.append(pixels)
    raise RuntimeError(f"no two drawings of {path} are the same")


def draw_once(path, w, h, **params):
    """Transparent where nothing is drawn."""
    q = urllib.parse.urlencode({"w": w, "h": h, **params})
    for attempt in range(3):
        prof = tempfile.mkdtemp(prefix="chrome-")
        try:
            subprocess.run(
                [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
                 "--allow-file-access-from-files", "--default-background-color=00000000",
                 "--virtual-time-budget=4000", f"--user-data-dir={prof}", f"--window-size={w},{h}",
                 f"--screenshot={path}", f"file://{HERE}/art.html?{q}"],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=90, check=True)
            with Image.open(path) as im:
                assert im.size == (w, h), im.size
            return path
        except (subprocess.SubprocessError, OSError, AssertionError):
            if attempt == 2:
                raise
        finally:
            shutil.rmtree(prof, ignore_errors=True)


def flat(src, dst, title):
    """No transparency (Apple refuses it), and a title of its own: Apple stalls byte-identical files."""
    info = PngInfo()
    info.add_text("Title", title)
    with Image.open(src) as im:
        im.convert("RGB").save(dst, pnginfo=info)


def ffmpeg(args):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error"] + args, check=True)


def shots(loc, device, count, size, tmp):
    t = TEXTS[loc]
    for n in range(1, count + 1):
        raw = draw(os.path.join(tmp, f"{device}{n}.png"), *size, kind=device, n=n, lang=loc,
                   scr=SCREENS.get(loc, "en"), a=t[f"s{n}h"], b=t[f"s{n}s"])
        flat(raw, os.path.join(OUT, loc, f"{device}-{n}.png"), f"Outer News {device} {n} {loc}")


def film(loc, tmp):
    W, H, FH, TOP = 886, 1920, 1560, 300
    FW = round(FH * 1320 / 2868 / 2) * 2
    x, scr, t = (W - FW) // 2, SCREENS.get(loc, "en"), TEXTS[loc]
    cut = CUTS[scr]
    total = cut[2] + LAST
    bg = Image.open(draw(os.path.join(tmp, "light.png"), W, H, kind="light")).convert("RGB")
    ImageDraw.Draw(bg).rounded_rectangle((x - 16, TOP - 16, x + FW + 15, TOP + FH + 15), radius=112, fill=(11, 10, 12))
    bg.save(os.path.join(tmp, "bg.png"))
    mask = Image.new("L", (FW * 4, FH * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, FW * 4 - 1, FH * 4 - 1), radius=96 * 4, fill=255)
    mask.resize((FW, FH), Image.LANCZOS).save(os.path.join(tmp, "mask.png"))
    # The simulator's recording loses the black island while a screen changes: ours stays on top of it.
    pill = Image.new("RGBA", (154 * 4, 59 * 4), (0, 0, 0, 0))
    ImageDraw.Draw(pill).rounded_rectangle((0, 0, 154 * 4 - 1, 59 * 4 - 1), radius=118, fill=(0, 0, 0, 255))
    pill.resize((154, 59), Image.LANCZOS).save(os.path.join(tmp, "island.png"))
    args = ["-loop", "1", "-framerate", "30", "-i", f"{tmp}/bg.png", "-i", f"{HERE}/screens/film-{scr}.mp4",
            "-loop", "1", "-framerate", "30", "-i", f"{tmp}/mask.png",
            "-loop", "1", "-framerate", "30", "-i", f"{tmp}/island.png"]
    graph = (f"[1:v]fps=30,tpad=stop_mode=clone:stop_duration=10,trim=duration={total},scale={FW}:{FH}:flags=lanczos,"
             f"format=rgba[f];[2:v]format=gray[m];[f][m]alphamerge[p];[0:v][p]overlay={x}:{TOP}[s];"
             "[s][3:v]overlay=366:323[v0]")
    times = (0,) + cut + (total + 1,)
    for i, key in enumerate(("s1h", "s4h", "s2h", "s3h")):
        cap = draw(os.path.join(tmp, f"c{i}.png"), W, 276, kind="caption", lang=loc, a=t[key])
        args += ["-loop", "1", "-framerate", "30", "-i", cap]
        a, b = times[i], times[i + 1]
        # the old words go, then the new ones come: two lines never lie over each other
        fade = ("" if i == 0 else f"fade=in:st={a}:d=0.15:alpha=1,") + f"fade=out:st={b - 0.15:.2f}:d=0.15:alpha=1,"
        graph += (f";[{4 + i}:v]format=rgba,{fade}null[c{i}];"
                  f"[v{i}][c{i}]overlay=0:8:enable='gte(t,{a})*lt(t,{b})'[v{i + 1}]")
    args += ["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000", "-filter_complex", graph,
             "-map", "[v4]", "-map", "8:a", "-t", f"{total:.2f}", "-c:v", "libx264", "-profile:v", "high",
             "-level", "4.0", "-pix_fmt", "yuv420p", "-r", "30", "-b:v", "11M", "-maxrate", "12M", "-bufsize", "24M",
             "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart",
             "-metadata", f"title=Outer News film {loc}", os.path.join(OUT, loc, "film.mp4")]
    ffmpeg(args)


def layers(loc, tmp, size, phones, icon, brand, low):
    """The light, three phones, the icon and the words as (png, x, y, sway, phase).
    phones: (which screen, left, top, width, tilt). Right-to-left languages get the mirror image."""
    W, H = size
    rtl = loc in RTL
    scr = SCREENS.get(loc, "en")
    out = []

    def put(im, x, y, sway, phase):
        p = os.path.join(tmp, f"l{len(out)}.png")
        im.save(p)
        out.append((p, W - x - im.width if rtl else x, y, sway, phase))

    for n, left, top, width, tilt in phones:
        w = round(width / 0.76)
        h = round(w * 1.95)
        im = Image.open(draw(os.path.join(tmp, f"p{n}.png"), w, h, kind="phone", n=n, scr=scr)).convert("RGBA")
        im = im.rotate(tilt if rtl else -tilt, resample=Image.BICUBIC, expand=True)
        put(im, left - (im.width - width) // 2, top - round(w * 0.1), 16, n * 0.31)
    ix, iy, iw, it = icon
    im = Image.open(draw(os.path.join(tmp, "icon.png"), iw * 2, iw * 2, kind="icon")).convert("RGBA")
    put(im.rotate(-it if rtl else it, resample=Image.BICUBIC, expand=True), ix - iw // 2, iy - round(iw * 0.4), 10, 0.6)
    bx, mid, bw, bh, hs, ss = brand
    im = Image.open(draw(os.path.join(tmp, "brand.png"), bw, bh, kind="brand", lang=loc, hs=hs, ss=ss,
                         a="<span class=serif>Outer News</span>", b=TEXTS[loc]["tagline"])).convert("RGBA")
    put(im, bx, mid - bh // 2, 0, 0)
    light = draw(os.path.join(tmp, "light.png"), W, H, kind="light", flip=int(rtl), low=low)
    return light, out


def header(loc, tmp):
    W, H, secs = 3840, 1646, 8
    light, ls = layers(loc, tmp, (W, H),
                       phones=[(2, 1960, 660, 420, -7), (3, 2800, 660, 420, 7), (1, 2345, 520, 490, 0)],
                       icon=(1112, 500, 170, 0), brand=(1107, 915, 740, 460, 132, 66), low=0.5)
    args = ["-loop", "1", "-framerate", "30", "-i", light]
    graph, last = "[0:v]format=gbrp[v0]", "v0"
    for i, (p, x, y, sway, phase) in enumerate(ls):
        args += ["-loop", "1", "-framerate", "30", "-i", p]
        # whole turns per loop, so the end meets the start
        graph += f";[{last}][{i + 1}:v]overlay={x}:'{y}+{sway}*sin(2*PI*(t/{secs}+{phase}))':format=gbrp[v{i + 1}]"
        last = f"v{i + 1}"
    dst = os.path.join(OUT, loc, "header.mp4")
    ffmpeg(args + ["-filter_complex", f"{graph};[{last}]format=yuv420p[v]", "-map", "[v]", "-t", str(secs), "-r", "30",
                   "-c:v", "libx264", "-profile:v", "high", "-crf", "17", "-preset", "medium", "-an",
                   "-movflags", "+faststart", "-metadata", f"title=Outer News header {loc}", dst])
    poster = os.path.join(OUT, loc, "header-poster.jpg")
    ffmpeg(["-i", dst, "-frames:v", "1", "-q:v", "2", poster])
    with Image.open(poster) as im:   # what an iPhone shows, to check by eye
        im.crop((555, 0, 3285, H)).resize((1365, 823)).save(os.path.join(OUT, loc, "header-iphone.jpg"), quality=88)


def search(loc, tmp):
    W, H = 3840, 2560
    light, ls = layers(loc, tmp, (W, H),
                       phones=[(2, 1760, 960, 500, -7), (3, 2670, 960, 500, 7), (1, 2165, 800, 590, 0)],
                       icon=(862, 850, 220, 0), brand=(856, 1380, 840, 640, 140, 80), low=0.6)
    im = Image.open(light).convert("RGBA")
    for p, x, y, _, _ in ls:
        with Image.open(p) as layer:
            full = Image.new("RGBA", im.size)
            full.paste(layer, (x, y))
            im.alpha_composite(full)
    raw = os.path.join(tmp, "search.png")
    im.save(raw)
    flat(raw, os.path.join(OUT, loc, "search.png"), f"Outer News search {loc}")


def make(job):
    loc, kind = job
    os.makedirs(os.path.join(OUT, loc), exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        if kind == "iphone":
            shots(loc, "iphone", 4, (1320, 2868), tmp)
        elif kind == "ipad":
            shots(loc, "ipad", 3, (2064, 2752), tmp)
        else:
            {"film": film, "header": header, "search": search}[kind](loc, tmp)
    print("ok", loc, kind, flush=True)


def main(argv):
    kinds = KINDS
    if argv[:1] == ["--only"]:
        kinds, argv = argv[1].split(","), argv[2:]
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(make, [(loc, k) for loc in argv or TEXTS for k in kinds]))


if __name__ == "__main__":
    main(sys.argv[1:])
