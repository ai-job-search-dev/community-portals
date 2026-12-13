"""Build the community wingman formation GIF.

Pip leads; every country under portals/ flies as a wingman in its national
colors, ranked by how many portals it has. The GIF is cropped to the birds.
Pip is vendored verbatim from ai-job-search-dev/ai-job-search@09f0417d
(assets/mascot/pip_flight_loop.gif). wingmen.json covers every ISO 3166-1
code; its generated entries were derived from flag-icons 7.2.3 (MIT, see
assets/mascot/FLAG-ICONS-LICENSE).
CI rebuilds it when a push to main touches portals/ or the mascot files,
and publishes it to the mascot branch.

    uv run --no-project --with-requirements tools/requirements-mascot.txt \\
        python tools/build_formation.py --out /tmp/formation.gif
"""

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CROP = (150, 90, 430, 430)
WIDTH, HEIGHT, CELL = 640, 360, 4
PIP_SCALE, PIP_X, MID_Y = 0.42, 450, 168
PIP_BODY, PIP_WING = (0x2A, 0x9D, 0x8F), (0x1F, 0x6F, 0x65)
PIP_BELLY, PIP_BEAK, PIP_BEAK_SHADE = (
    (0xFF, 0xFF, 0xFF),
    (0xE7, 0x6F, 0x51),
    (0xE6, 0x39, 0x46),
)
# Belly and beak share colors with the envelope and feet below them, so they are told apart by height in CROP.
BELLY_MAX_Y, BEAK_MAX_Y = 228, 160
FLAG_SIZE = (7, 5)
BASE_COLORS = {"o": "#22333b", "w": "#ffffff"}


def mascot_dir(root: Path) -> Path:
    return root / "assets" / "mascot"


def rank_countries(portals: Path) -> list[tuple[str, int]]:
    counts = []
    for country in sorted(portals.iterdir()) if portals.is_dir() else []:
        if (
            not country.is_dir()
            or country.name == "global"
            or country.name.startswith(".")
        ):
            continue
        n = sum(
            1 for p in country.iterdir() if p.is_dir() and p.name.endswith("-search")
        )
        if n:
            counts.append((country.name, n))
    return sorted(counts, key=lambda c: (-c[1], c[0]))


def _rgb(value: str) -> tuple[int, int, int]:
    if not (isinstance(value, str) and len(value) == 7 and value.startswith("#")):
        raise ValueError(f"not a #rrggbb color: {value!r}")
    return tuple(int(value[i : i + 2], 16) for i in (1, 3, 5))


def load_wingmen(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as err:
        raise SystemExit(f"wingmen.json: {err}")
    if not isinstance(data, dict):
        raise SystemExit("wingmen.json: must be an object keyed by country code")
    for country, style in data.items():
        try:
            _rgb(style["body"])
            _rgb(style["wing"])
            for key in ("belly", "beak"):
                if key in style:
                    _rgb(style[key])
            colors = {**BASE_COLORS, **style.get("colors", {})}
            for value in colors.values():
                _rgb(value)
            rows = style["flag"]
            if len(rows) != FLAG_SIZE[1] or any(len(r) != FLAG_SIZE[0] for r in rows):
                raise ValueError(
                    f"flag must be {FLAG_SIZE[1]} rows of {FLAG_SIZE[0]} cells"
                )
            unknown = {ch for r in rows for ch in r} - set(colors)
            if unknown:
                raise ValueError(
                    f"flag uses colors with no entry: {''.join(sorted(unknown))}"
                )
        except (KeyError, TypeError, ValueError) as err:
            raise SystemExit(f"wingmen.json: {country}: {err}")
    return data


def recolor(img, style):
    if not style.get("body"):
        return img
    swaps = {
        PIP_BODY: (_rgb(style["body"]), img.height),
        PIP_WING: (_rgb(style["wing"]), img.height),
    }
    if style.get("belly"):
        swaps[PIP_BELLY] = (_rgb(style["belly"]), BELLY_MAX_Y)
    if style.get("beak"):
        beak = _rgb(style["beak"])
        swaps[PIP_BEAK] = (beak, BEAK_MAX_Y)
        swaps[PIP_BEAK_SHADE] = (tuple(v * 3 // 4 for v in beak), BEAK_MAX_Y)
    data = []
    for i, (r, g, b, a) in enumerate(img.get_flattened_data()):
        new, max_y = swaps.get((r, g, b), (None, 0))
        data.append((*new, a) if new and i // img.width <= max_y else (r, g, b, a))
    img.putdata(data)
    return img


def build(root: Path, out: Path) -> int:
    from PIL import Image

    mascot = mascot_dir(root)
    wingmen = load_wingmen(mascot / "wingmen.json")
    ranking = rank_countries(root / "portals")

    with Image.open(mascot / "pip_flight_loop.gif") as gif:
        pip = []
        for i in range(gif.n_frames):
            gif.seek(i)
            pip.append(gif.convert("RGBA").crop(CROP))

    def sprite(style, frame, scale):
        img = recolor(pip[frame].copy(), style)
        size = (round(img.width * scale), round(img.height * scale))
        return img.resize(size, Image.NEAREST)

    missing = [c for c, _ in ranking if c not in wingmen]
    if missing:
        raise SystemExit(
            f"not ISO 3166-1 alpha-2 codes in assets/mascot/wingmen.json: {', '.join(f'portals/{c}' for c in missing)}"
        )
    styles = [wingmen[c] for c, _ in ranking]
    slots, layer = [], 2
    while len(slots) < len(styles):
        offsets = sorted(
            (j - (layer - 1) / 2 for j in range(layer)), key=lambda o: (abs(o), o)
        )
        slots += [(layer, o) for o in offsets]
        layer += 1
    depth = max(1, slots[len(styles) - 1][0] - 1) if styles else 1
    dy, dx = min(80, 240 / depth), min(100, 400 / depth)
    scale = 0.22 * dy / 80
    lead_x = PIP_X + 140 * PIP_SCALE

    frames = []
    for f in range(len(pip)):
        canvas = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
        free = Image.new("L", (WIDTH, HEIGHT), 255)
        for i, style in enumerate(styles):
            layer, offset = slots[i]
            x = round(lead_x - 100 - (layer - 2) * dx - 140 * scale)
            y = round(MID_Y + offset * dy - 170 * scale)
            bird = sprite(style, (f + 2 * i + 1) % len(pip), scale)
            canvas.alpha_composite(bird, (x, y))
            fx, fy = round(x + 196 * scale), round(y + 250 * scale)
            colors = {**BASE_COLORS, **style.get("colors", {})}
            for row, line in enumerate(style["flag"]):
                for col, ch in enumerate(line):
                    x0, y0 = fx + col * CELL, fy + row * CELL
                    box = (x0, y0, x0 + CELL, y0 + CELL)
                    canvas.paste((*_rgb(colors[ch]), 255), box, free.crop(box))
            free.paste(0, (x, y), bird)
        canvas.alpha_composite(
            sprite({}, f, PIP_SCALE), (PIP_X, round(MID_Y - 170 * PIP_SCALE))
        )
        frames.append(canvas)

    boxes = [fr.getbbox() for fr in frames]
    pad = 2 * CELL
    box = (
        min(b[0] for b in boxes) - pad,
        min(b[1] for b in boxes) - pad,
        max(b[2] for b in boxes) + pad,
        max(b[3] for b in boxes) + pad,
    )
    frames = [fr.crop(box) for fr in frames]

    palette = sorted(
        {px[:3] for fr in frames for px in fr.get_flattened_data() if px[3] >= 128}
    )
    if len(palette) > 255:
        raise SystemExit(
            f"formation uses {len(palette)} colors; a GIF holds 255 plus transparency"
        )
    index = {color: i + 1 for i, color in enumerate(palette)}
    flat = [0, 0, 0] + [c for color in palette for c in color]
    indexed = []
    for fr in frames:
        p = Image.new("P", fr.size)
        p.putpalette(flat)
        p.putdata(
            [index[px[:3]] if px[3] >= 128 else 0 for px in fr.get_flattened_data()]
        )
        indexed.append(p)
    indexed[0].save(
        out,
        save_all=True,
        append_images=indexed[1:],
        duration=110,
        loop=0,
        transparency=0,
        disposal=2,
        optimize=False,
    )
    print(
        f"Wrote {out}: {', '.join(f'{c} ({n})' for c, n in ranking) or 'no countries'}"
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--root", type=Path, default=ROOT, help=argparse.SUPPRESS)
    args = parser.parse_args()
    return build(args.root, args.out)


if __name__ == "__main__":
    sys.exit(main())
