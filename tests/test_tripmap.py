import json
import re
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

import markdown

from tripmap import FILES, TripExtension, load_trip, selection


class TripTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        spec = Path(__file__).parents[1] / "docs/archive-v2.md"
        examples = re.findall(r"```json\n(.*?)```", spec.read_text().split("## POI companion")[0], re.S)
        with ZipFile(self.directory / "kansai-2026.trip.zip", "w") as archive:
            for name, example in zip(FILES, examples, strict=True):
                archive.writestr(name, example)
        self.data, self.index = load_trip("kansai-2026", self.directory)

    def test_selection(self):
        self.assertEqual(selection("overview", self.index), [])
        self.assertEqual(selection("arrival, kix-airport", self.index), [0, 1])
        self.assertEqual(selection("2026-12-10", self.index), [0, 1])
        self.assertEqual(selection("kix-airport..kix-main", self.index),
                         [0, 1])
        for expr in ("typo", "kix-main..kix-airport"):
            with self.assertRaises(ValueError):
                selection(expr, self.index)

    def test_color_source(self):
        name = "kansai-2026.trip.zip"
        with tempfile.TemporaryDirectory() as tmp:
            with ZipFile(self.directory / name) as source, ZipFile(Path(tmp) / name, "w") as dest:
                for key in source.namelist():
                    obj = json.loads(source.read(key))
                    if key == "itinerary.json":
                        obj["lines"]["nankai-main"]["colorBasis"] = "official"
                    dest.writestr(key, json.dumps(obj))
            with self.assertRaisesRegex(ValueError, "colorSource"):
                load_trip("kansai-2026", Path(tmp))

    def test_article(self):
        with tempfile.TemporaryDirectory() as output:
            html = markdown.markdown(
                "Trip: kansai-2026\n\n[trip-map]\n\n[trip: arrival]\n\n`[trip: typo]`",
                extensions=["meta", TripExtension(output, self.directory)])
            self.assertIn('data-trip-legs="[0, 1]"', html)
            self.assertIn('<code>[trip: typo]</code>', html)
            path = Path(output) / "trips/kansai-2026.json"
            self.assertEqual(json.loads(path.read_text()), self.data)
            for asset in ("tripmap.js", "tripmap.css", "leaflet/leaflet.js", "leaflet/LICENSE"):
                self.assertTrue((path.parent / "assets" / asset).is_file())

    def test_walk_places(self):
        path = self.directory / "kansai-2026.trip.zip"
        with ZipFile(path) as archive:
            files = {name: archive.read(name) for name in FILES}
        itinerary = json.loads(files["itinerary.json"])
        day = itinerary["days"][0]
        day["legs"].append(dict(id="walk-1", journey="garden", mode="walk",
                                confidence="confirmed", next="end", shape=None))
        files["itinerary.json"] = json.dumps(itinerary)
        with ZipFile(path, "w") as archive:
            for name, content in files.items():
                archive.writestr(name, content)
        visit = dict(id="garden-first", date=day["date"], during="garden",
                     after=None, before=None, confidence="inferred")
        place = dict(name="庭園", en="Garden", kind="park", visits=[visit], point=None, url=None)
        hotel = dict(name="宿", en="Inn", kind="lodging", point=[135, 35], url=None,
                     visits=[dict(visit, id="overnight", during=None, after="arrival", before="garden")])
        (self.directory / "kansai-2026.pois.local.json").write_text(
            json.dumps({"park": place, "inn": hotel}))
        with tempfile.TemporaryDirectory() as output:
            html = markdown.markdown(
                "Trip: kansai-2026\n\n[trip-map]\n\n[trip: @park]\n\n[trip: @garden-first]\n\n[庭園](poi:park)",
                extensions=["meta", TripExtension(output, self.directory)])
            self.assertEqual(html.count('data-trip-visit="garden-first"'), 3)
            self.assertIn('href="#trip-map"', html)
            with self.assertRaisesRegex(ValueError, "unknown place"):
                markdown.markdown("Trip: kansai-2026\n\n[trip-map]\n\n[trip: @typo]",
                                  extensions=["meta", TripExtension(output, self.directory)])
            data = json.loads((Path(output) / "trips/kansai-2026.json").read_text())
            self.assertEqual(data["places"]["park"]["visits"][0]["legs"], [2])
            stay = data["places"]["inn"]["visits"][0]
            self.assertEqual(stay["legs"], [1])
            self.assertEqual(stay["departure"], 2)

    def test_signs(self):
        signs = self.directory / "kansai-2026.signs.json"
        icons = {"operators": {"Nankai": "/marks/nankai.svg"},
                 "lines": {"nankai-main": "/marks/main.png"}}
        signs.write_text(json.dumps(icons))
        with tempfile.TemporaryDirectory() as output:
            def render():
                markdown.markdown("Trip: kansai-2026\n\n[trip-map]",
                                  extensions=["meta", TripExtension(output, self.directory)])
            render()
            data = json.loads((Path(output) / "trips/kansai-2026.json").read_text())
            self.assertEqual(data["signs"], icons)
            signs.write_text('{"lines":{"nankai-main":"//external/mark.png"}}')
            with self.assertRaisesRegex(ValueError, "invalid local sign"):
                render()

    def test_broken_reference(self):
        name = "kansai-2026.trip.zip"
        with tempfile.TemporaryDirectory() as tmp:
            with ZipFile(self.directory / name) as source, ZipFile(Path(tmp) / name, "w") as dest:
                for key in source.namelist():
                    obj = json.loads(source.read(key))
                    if key == "itinerary.json":
                        obj["days"][0]["legs"][0]["shape"] = "missing"
                    dest.writestr(key, json.dumps(obj))
            with self.assertRaisesRegex(ValueError, "shape reference"):
                load_trip("kansai-2026", Path(tmp))
