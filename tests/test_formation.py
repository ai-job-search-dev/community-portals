import functools
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "tools" / "build_formation.py"
MASCOT = ROOT / "assets" / "mascot"

try:
    from PIL import Image
except ImportError:
    Image = None

WINGMEN = {
    "dk": {
        "body": "#c8102e",
        "wing": "#8e0c20",
        "flag": ["ooooooo", "orwrrro", "owwwwwo", "orwrrro", "ooooooo"],
        "colors": {"r": "#c8102e"},
    }
}


def make_root(countries, wingmen=WINGMEN):
    root = Path(tempfile.mkdtemp())
    for country, count in countries.items():
        (root / "portals" / country / "notes").mkdir(parents=True)
        for i in range(count):
            (root / "portals" / country / f"board{i}-search").mkdir()
    mascot = root / "assets" / "mascot"
    mascot.mkdir(parents=True)
    (mascot / "wingmen.json").write_text(json.dumps(wingmen), encoding="utf-8")
    shutil.copy(MASCOT / "pip_flight_loop.gif", mascot)
    return root


def sha256(path):
    return hashlib.sha256(path.read_bytes() if path.exists() else b"").hexdigest()


def write_manifest(root, ranking):
    mascot = root / "assets" / "mascot"
    manifest = {
        "countries": [{"country": c, "portals": n} for c, n in ranking],
        "sha256": {
            "build_formation.py": sha256(SCRIPT),
            "formation.gif": sha256(mascot / "formation.gif"),
            "pip_flight_loop.gif": sha256(mascot / "pip_flight_loop.gif"),
            "requirements-mascot.txt": sha256(
                SCRIPT.with_name("requirements-mascot.txt")
            ),
            "wingmen.json": sha256(mascot / "wingmen.json"),
        },
    }
    (mascot / "formation.json").write_text(json.dumps(manifest), encoding="utf-8")


@functools.cache
def probe_frames(n):
    countries = {f"c{i:02d}": 1 for i in range(n)}
    wingmen = {
        c: dict(WINGMEN["dk"], flag=["fffffff"] * 5, colors={"f": f"#0102{i:02x}"})
        for i, c in enumerate(countries)
    }
    root = make_root(countries, wingmen)
    try:
        result = run(root)
        if result.returncode:
            raise AssertionError(result.stderr)
        with Image.open(root / "assets" / "mascot" / "formation.gif") as im:
            frames = []
            for f in range(im.n_frames):
                im.seek(f)
                frames.append(im.convert("RGB"))
            return frames
    finally:
        shutil.rmtree(root)


def run(root, *args):
    return subprocess.run(
        [sys.executable, str(SCRIPT), "--root", str(root), *args],
        check=False,
        capture_output=True,
        text=True,
    )


TREE = {"se": 2, "dk": 4, "de": 2, "global": 3, "xx": 0, ".hidden": 1}


class FormationCheckTests(unittest.TestCase):
    def setUp(self):
        self.root = make_root(TREE)
        self.addCleanup(shutil.rmtree, self.root)

    def test_check_fresh_when_manifest_matches(self):
        write_manifest(self.root, [("dk", 4), ("de", 2), ("se", 2)])
        result = run(self.root, "--check")
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertNotIn("::warning", result.stdout)

    def test_check_warns_when_country_order_differs(self):
        write_manifest(self.root, [("dk", 4), ("se", 2), ("de", 2)])
        result = run(self.root, "--check")
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn("::warning", result.stdout)

    def test_check_warns_after_new_portal(self):
        write_manifest(self.root, [("dk", 4), ("de", 2), ("se", 2)])
        (self.root / "portals" / "pl" / "solid-search").mkdir(parents=True)
        result = run(self.root, "--check")
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn("::warning", result.stdout)

    def test_check_warns_after_wingmen_edit(self):
        write_manifest(self.root, [("dk", 4), ("de", 2), ("se", 2)])
        (self.root / "assets" / "mascot" / "wingmen.json").write_text(
            "{}", encoding="utf-8"
        )
        result = run(self.root, "--check")
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn("::warning", result.stdout)

    def test_check_warns_when_gif_changes(self):
        write_manifest(self.root, [("dk", 4), ("de", 2), ("se", 2)])
        (self.root / "assets" / "mascot" / "formation.gif").write_bytes(b"GIF89a")
        result = run(self.root, "--check")
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn("::warning", result.stdout)

    def test_check_warns_when_pip_changes(self):
        write_manifest(self.root, [("dk", 4), ("de", 2), ("se", 2)])
        (self.root / "assets" / "mascot" / "pip_flight_loop.gif").write_bytes(b"GIF89a")
        result = run(self.root, "--check")
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn("::warning", result.stdout)

    def test_check_warns_when_manifest_missing(self):
        result = run(self.root, "--check")
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn("::warning", result.stdout)


@unittest.skipIf(Image is None, "build mode needs Pillow")
class FormationBuildTests(unittest.TestCase):
    def build(self, countries, wingmen=WINGMEN):
        root = make_root(countries, wingmen)
        self.addCleanup(shutil.rmtree, root)
        return root, run(root)

    def test_build_writes_gif_matching_contract(self):
        root, result = self.build({"dk": 4, "pl": 1, "global": 2})
        self.assertEqual(0, result.returncode, result.stderr)
        gif = root / "assets" / "mascot" / "formation.gif"
        self.assertLessEqual(gif.stat().st_size, 150_000)
        with Image.open(gif) as im:
            self.assertLess(im.size[0], 640)
            self.assertLess(im.size[1], 360)
            self.assertEqual(6, im.n_frames)
            self.assertEqual(110, im.info["duration"])
            self.assertEqual(0, im.info["loop"])
            self.assertIn("transparency", im.info)
        check = run(root, "--check")
        self.assertEqual(0, check.returncode, check.stderr)
        self.assertNotIn("::warning", check.stdout)

    def test_build_grows_with_more_countries(self):
        sizes = []
        for countries in (
            {"dk": 1},
            {c: 1 for c in ("dk", "de", "fr", "nl", "no", "pl", "se")},
        ):
            root, result = self.build(countries)
            self.assertEqual(0, result.returncode, result.stderr)
            with Image.open(root / "assets" / "mascot" / "formation.gif") as im:
                sizes.append(im.size)
        self.assertGreater(sizes[1][0], sizes[0][0])
        self.assertGreater(sizes[1][1], sizes[0][1])

    def test_build_never_hides_a_flag(self):
        for n in range(1, 28):
            for frame, im in enumerate(probe_frames(n)):
                colors = {rgb: k for k, rgb in im.getcolors(4096)}
                for i in range(n):
                    with self.subTest(countries=n, frame=frame, flag=i):
                        self.assertEqual(28 * 20, colors.get((1, 2, i), 0))

    def test_build_draws_flags_beneath_other_birds(self):
        sys.path.insert(0, str(SCRIPT.parent))
        import build_formation as B

        with Image.open(MASCOT / "pip_flight_loop.gif") as gif:
            pip = []
            for f in range(gif.n_frames):
                gif.seek(f)
                pip.append(gif.convert("RGBA").crop(B.CROP))

        def scaled(f, s):
            size = (round(pip[f].width * s), round(pip[f].height * s))
            return pip[f].resize(size, Image.NEAREST)

        def first_teal(im):
            px = im.load()
            return next(
                (x, y)
                for y in range(im.height)
                for x in range(im.width)
                if px[x, y][:3] == B.PIP_BODY
            )

        slots, layer = [], 2
        while len(slots) < 30:
            offsets = sorted(
                (j - (layer - 1) / 2 for j in range(layer)), key=lambda o: (abs(o), o)
            )
            slots += [(layer, o) for o in offsets]
            layer += 1
        for n in range(1, 31):
            depth = max(1, slots[n - 1][0] - 1)
            dy, dx = min(80, 240 / depth), min(100, 400 / depth)
            scale = 0.22 * dy / 80
            lead_x = B.PIP_X + 140 * B.PIP_SCALE
            for f, im in enumerate(probe_frames(n)):
                px = im.load()
                gx, gy = first_teal(im)
                sx, sy = first_teal(scaled(f, B.PIP_SCALE))
                ox = gx - B.PIP_X - sx
                oy = gy - round(B.MID_Y - 170 * B.PIP_SCALE) - sy
                covered = empty = 0
                for j, (layer, offset) in enumerate(slots[:n]):
                    x = round(lead_x - 100 - (layer - 2) * dx - 140 * scale) + ox
                    y = round(B.MID_Y + offset * dy - 170 * scale) + oy
                    bird = scaled((f + 2 * j + 1) % len(pip), scale).getchannel("A")
                    for v in range(bird.height):
                        for u in range(bird.width):
                            if bird.getpixel((u, v)) >= 128:
                                c = px[x + u, y + v]
                                empty += c == (0, 0, 0)
                                covered += c[:2] == (1, 2) and c[2] != j
                with self.subTest(countries=n, frame=f):
                    self.assertEqual((0, 0), (empty, covered))

    def test_build_flies_only_real_countries(self):
        root, result = self.build({"dk": 1})
        self.assertEqual(0, result.returncode, result.stderr)
        with Image.open(root / "assets" / "mascot" / "formation.gif") as im:
            colors = {rgb for _, rgb in im.convert("RGB").getcolors(4096)}
        self.assertIn((0x8E, 0x0C, 0x20), colors)
        self.assertNotIn((0xB9, 0xBE, 0xC3), colors)
        noisy, result = self.build({"dk": 1, "global": 2, ".hidden": 1, "xx": 0})
        self.assertEqual(0, result.returncode, result.stderr)
        gif = Path("assets", "mascot", "formation.gif")
        self.assertEqual((root / gif).read_bytes(), (noisy / gif).read_bytes())

    def test_build_without_wingmen_file_uses_fallback(self):
        root = make_root({"dk": 1})
        self.addCleanup(shutil.rmtree, root)
        (root / "assets" / "mascot" / "wingmen.json").unlink()
        result = run(root)
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn("dk", result.stderr)

    def test_build_accepts_flag_without_extra_colors(self):
        plain = {"dk": {k: v for k, v in WINGMEN["dk"].items() if k != "colors"}}
        plain["dk"]["flag"] = ["ooooooo", "owwwwwo", "owwwwwo", "owwwwwo", "ooooooo"]
        _, result = self.build({"dk": 1}, plain)
        self.assertEqual(0, result.returncode, result.stderr)

    def test_build_rejects_non_object_wingmen(self):
        _, result = self.build({"dk": 1}, [])
        self.assertEqual(1, result.returncode)
        self.assertIn("wingmen.json", result.stderr)
        self.assertNotIn("Traceback", result.stderr)

    def test_build_is_deterministic(self):
        root, first = self.build({"dk": 4})
        self.assertEqual(0, first.returncode, first.stderr)
        gif = root / "assets" / "mascot" / "formation.gif"
        before = gif.read_bytes()
        self.assertEqual(0, run(root).returncode)
        self.assertEqual(before, gif.read_bytes())

    def test_build_rejects_malformed_flag(self):
        bad = {"dk": dict(WINGMEN["dk"], flag=["oooooo"] * 5)}
        _, result = self.build({"dk": 1}, bad)
        self.assertEqual(1, result.returncode)
        self.assertIn("dk", result.stderr)

    def test_build_unknown_country_warns(self):
        _, result = self.build({"dk": 1, "zz": 1})
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn("zz", result.stderr)


if __name__ == "__main__":
    unittest.main()
