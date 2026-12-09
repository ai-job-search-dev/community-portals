"""Build or check the community wingman formation GIF.

Pip leads; every country under portals/ flies as a wingman in its national
colors, ranked by how many portals it has. The GIF is cropped to the birds.
Pip is vendored verbatim from ai-job-search-dev/ai-job-search@09f0417d
(assets/mascot/pip_flight_loop.gif).

    python tools/build_formation.py --check   # stdlib only, warns when stale, never fails
    uv run --no-project --with-requirements tools/requirements-mascot.txt \\
        python tools/build_formation.py       # rebuild formation.gif and formation.json
"""

import argparse
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REGENERATE = (
    "uv run --no-project --with-requirements tools/requirements-mascot.txt "
    "python tools/build_formation.py"
)

CROP = (150, 90, 430, 430)
WIDTH, HEIGHT, CELL = 640, 360, 4
PIP_SCALE, PIP_X, MID_Y = 0.42, 450, 168
PIP_BODY, PIP_WING = (0x2A, 0x9D, 0x8F), (0x1F, 0x6F, 0x65)
FLAG_SIZE = (7, 5)
BASE_COLORS = {"o": "#22333b", "w": "#ffffff"}
UNKNOWN = {
    "body": None,
    "wing": None,
    "flag": ["ooooooo", "owwwwwo", "owwwwwo", "owwwwwo", "ooooooo"],
}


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


def _sha256(path: Path) -> str:
    try:
        data = path.read_bytes()
    except OSError:
        data = b""
    return hashlib.sha256(data).hexdigest()


def expected_manifest(root: Path) -> dict:
    mascot = mascot_dir(root)
    return {
        "countries": [
            {"country": c, "portals": n} for c, n in rank_countries(root / "portals")
        ],
        "sha256": {
            "build_formation.py": _sha256(Path(__file__)),
            "formation.gif": _sha256(mascot / "formation.gif"),
            "pip_flight_loop.gif": _sha256(mascot / "pip_flight_loop.gif"),
            "requirements-mascot.txt": _sha256(
                Path(__file__).with_name("requirements-mascot.txt")
            ),
            "wingmen.json": _sha256(mascot / "wingmen.json"),
        },
    }


def check(root: Path) -> int:
    try:
        current = json.loads(
            (mascot_dir(root) / "formation.json").read_text(encoding="utf-8")
        )
    except (OSError, ValueError):
        current = None
    if current == expected_manifest(root):
        print("Mascot formation is up to date.")
    else:
        print(
            "::warning file=assets/mascot/formation.json::formation.gif no longer matches "
            "portals/, wingmen.json, Pip, the builder or its Pillow pin, or was edited by hand. "
            f"Optional: regenerate it with `{REGENERATE}`. "
            "If you skip it, a maintainer will."
        )
    return 0


def _rgb(value: str) -> tuple[int, int, int]:
    if not (isinstance(value, str) and len(value) == 7 and value.startswith("#")):
        raise ValueError(f"not a #rrggbb color: {value!r}")
    return tuple(int(value[i : i + 2], 16) for i in (1, 3, 5))


def load_wingmen(path: Path) -> dict:
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as err:
        raise SystemExit(f"wingmen.json: not valid JSON: {err}")
    if not isinstance(data, dict):
        raise SystemExit("wingmen.json: must be an object keyed by country code")
    for country, style in data.items():
        try:
            _rgb(style["body"])
            _rgb(style["wing"])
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


def build(root: Path) -> int:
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
        img = pip[frame].copy()
        if style.get("body"):
            body, wing = _rgb(style["body"]), _rgb(style["wing"])
            img.putdata(
                [
                    (*body, a)
                    if (r, g, b) == PIP_BODY
                    else (*wing, a)
                    if (r, g, b) == PIP_WING
                    else (r, g, b, a)
                    for r, g, b, a in img.get_flattened_data()
                ]
            )
        size = (round(img.width * scale), round(img.height * scale))
        return img.resize(size, Image.NEAREST)

    styles = []
    for country, _ in ranking:
        if country not in wingmen:
            print(
                f"warning: no wingmen.json entry for '{country}'; it flies in Pip's colors with a blank tag",
                file=sys.stderr,
            )
        styles.append(wingmen.get(country, UNKNOWN))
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
        mascot / "formation.gif",
        save_all=True,
        append_images=indexed[1:],
        duration=110,
        loop=0,
        transparency=0,
        disposal=2,
        optimize=False,
    )
    (mascot / "formation.json").write_text(
        json.dumps(expected_manifest(root), indent=2) + "\n", encoding="utf-8"
    )
    print(
        f"Wrote formation.gif: {', '.join(f'{c} ({n})' for c, n in ranking) or 'no countries'}"
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--check", action="store_true", help="warn if formation.gif is stale"
    )
    parser.add_argument("--root", type=Path, default=ROOT, help=argparse.SUPPRESS)
    args = parser.parse_args()
    return check(args.root) if args.check else build(args.root)


if __name__ == "__main__":
    sys.exit(main())
