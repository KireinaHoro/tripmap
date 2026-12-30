"""Compile public trip archives and Markdown scroll anchors."""

import json
import math
import re
import shutil
from datetime import date
from pathlib import Path
from zipfile import ZipFile

from markdown.extensions import Extension
from markdown.treeprocessors import Treeprocessor

DATA = Path("tripmap-data")
ID = re.compile(r"[a-z0-9][a-z0-9_-]*")
FILES = ("manifest.json", "itinerary.json", "shapes.geojson")


def check(condition, message):
    if not condition:
        raise ValueError(f"tripmap: {message}")


def unique(pairs):
    result = {}
    for key, value in pairs:
        check(key not in result, f"duplicate key {key}")
        result[key] = value
    return result


def fields(obj, required, optional=""):
    keys = set(required.split())
    check(keys <= obj.keys() <= keys.union(optional.split()),
          f"expected fields {required}, got {list(obj)}")


def point(p):
    return (isinstance(p, list) and len(p) == 2
            and all(type(v) in (int, float) and abs(v) <= limit
                    for v, limit in zip(p, (180, 90))))


def load_trip(trip, directory=DATA):
    check(ID.fullmatch(trip), f"invalid trip ID {trip}")
    with ZipFile(directory / f"{trip}.trip.zip") as archive:
        check(sorted(archive.namelist()) == sorted(FILES), "unexpected ZIP contents")
        manifest, itinerary, shapes = [
            json.loads(archive.read(name).decode(), object_pairs_hook=unique)
            for name in FILES
        ]
    fields(manifest, "format version id timezone language")
    fields(itinerary, "stops lines days")
    fields(shapes, "type features")
    check(manifest["format"] == "tripmap" and manifest["version"] == 2
          and manifest["id"] == trip, "wrong archive ID or version")
    check(shapes["type"] == "FeatureCollection", "expected GeoJSON FeatureCollection")
    features = {}
    for f in shapes["features"]:
        fields(f, "id type geometry properties")
        fields(f["geometry"], "type coordinates")
        fields(f["properties"], "source dataset reference attribution")
        key, geom = f["id"], f["geometry"]
        check(ID.fullmatch(key) and key not in features, f"invalid shape ID {key}")
        coords = geom["coordinates"]
        check(f["type"] == "Feature" and geom["type"] == "LineString"
              and all(map(point, coords)) and len(set(map(tuple, coords))) >= 2,
              f"invalid LineString {key}")
        props = f["properties"]
        check(props["source"] in ("recorded", "public-route"), key)
        if props["source"] == "public-route":
            check(all(props[k] for k in ("dataset", "reference", "attribution")),
                  f"missing provenance for {key}")
        features[key] = f

    stops, lines = itinerary["stops"], itinerary["lines"]
    # Reviewed station centres survive re-exports. Explicit archive points win.
    supplement = directory / f"{trip}.stops.json"
    if supplement.exists():
        points = json.loads(supplement.read_text(), object_pairs_hook=unique)
        for key, coords in points.items():
            check(key in stops and point(coords), f"invalid station supplement {key}")
            if stops[key]["point"] is None:
                stops[key]["point"] = coords
    modes = {"rail", "metro", "tram", "bus", "ferry", "air", "other"}
    for key, line in lines.items():
        fields(line, "operator name en mode", "color colorBasis colorSource code operatorCode")
        for field in ("code", "operatorCode"):
            if field in line:
                check(isinstance(line[field], str) and 0 < len(line[field].strip()) <= 12,
                      f"invalid {field} for {key}")
        if {"color", "colorBasis", "colorSource"} & line.keys():
            check(re.fullmatch(r"#[0-9a-fA-F]{6}", line.get("color", "")), f"invalid color for {key}")
            basis = line.get("colorBasis", "custom")
            check(basis in ("official", "sampled", "custom"), f"invalid colorBasis for {key}")
            if basis != "custom" or "colorSource" in line:
                check(re.fullmatch(r"https://[^\s]+", line.get("colorSource", "")),
                      f"missing or invalid colorSource for {key}")
        check(ID.fullmatch(key) and line["mode"] in modes, f"invalid line {key}")
    for key, stop in stops.items():
        fields(stop, "name en point")
        check(ID.fullmatch(key), f"invalid stop ID {key}")
        check(stop["point"] is None or point(stop["point"]), f"invalid stop {key}")
    index = {}
    used = set()
    previous = ""
    offset = 0
    for day in itinerary["days"]:
        fields(day, "date legs", "stats")
        stamp, legs = day["date"], day["legs"]
        check(date.fromisoformat(stamp).isoformat() == stamp and stamp > previous
              and legs, f"invalid day {stamp}")
        previous = stamp
        index[stamp] = (offset, offset + len(legs))
        for stat in day.get("stats", []):
            fields(stat, "mode metric value basis")
            check(stat["mode"] in modes | {"walk", "cycle", "car"}
                  and stat["basis"] in ("recorded", "estimated")
                  and stat["metric"] in ("distanceM", "movingSeconds"), stamp)
            check(math.isfinite(stat["value"]) and stat["value"] >= 0, stamp)
        for n, leg in enumerate(legs):
            fields(leg, "id journey confidence next shape " +
                   ("line via" if "line" in leg else "mode"),
                   "service" if "line" in leg else "")
            if "service" in leg:
                service = leg["service"]
                check(isinstance(service, dict), "invalid service")
                fields(service, "name en")
                check(isinstance(service["name"], str) and service["name"].strip()
                      and (service["en"] is None or
                           isinstance(service["en"], str) and service["en"].strip()),
                      "invalid service label")
            key, journey = leg["id"], leg["journey"]
            for name in (key, journey):
                check(ID.fullmatch(name) and name != "overview"
                      and not re.fullmatch(r"\d{4}-\d\d-\d\d", name), name)
            if n == 0 or legs[n-1]["journey"] != journey:
                check(journey not in index, f"duplicate journey {journey}")
                index[journey] = (offset, offset)
            check(key not in index, f"duplicate ID {key}")
            index[key] = (offset, offset + 1)
            offset += 1
            index[journey] = (index[journey][0], offset)
            continues = n+1 < len(legs) and legs[n+1]["journey"] == journey
            check(leg["next"] in (("through", "transfer") if continues else ("end",)),
                  f"invalid connection at {key}")
            check(leg["confidence"] in ("confirmed", "inferred", "unknown"), key)
            if "line" in leg:
                check(leg["line"] in lines and len(leg["via"]) >= 2
                      and all(s in stops for s in leg["via"]), f"invalid route {key}")
            else:
                check(leg["mode"] in ("walk", "cycle", "car", "other", "gap"), key)
            if leg["shape"] is not None:
                check(leg.get("mode") != "gap" and leg["shape"] in features,
                      f"invalid shape reference {key}")
                used.add(leg["shape"])
    check(used == features.keys(), "unreferenced geometry")
    return dict(**itinerary, shapes=features, language=manifest["language"]), index


def selection(expression, index):
    if expression == "overview":
        return []
    result = set()
    for token in expression.split(","):
        parts = [s.strip() for s in token.split("..")]
        check(len(parts) <= 2 and all(s in index for s in parts),
              f"unknown selection {token}")
        start, end = index[parts[0]][0], index[parts[-1]][1]
        check(start < end, f"reversed range {token}")
        result.update(range(start, end))
    return sorted(result)


class TripProcessor(Treeprocessor):
    def __init__(self, md, output, directory, credits):
        self.directory = directory
        self.credits = credits
        super().__init__(md)
        self.output = output

    def run(self, root):
        if "trip" not in getattr(self.md, "Meta", {}):
            return
        trip, = self.md.Meta["trip"]
        data, index = load_trip(trip, self.directory)
        visits = {}
        if any((self.directory / f"{trip}.pois.{suffix}").is_file()
               for suffix in ("zip", "local.json")):
            from .pois import load_pois
            data["places"] = load_pois(trip, self.directory, data["days"])
            for key, place in data["places"].items():
                for visit in place["visits"]:
                    # Attach a visit to the correct end of a multi-ride journey.
                    after, before = visit["after"], visit["before"]
                    if visit["during"]:
                        ids = selection(visit["during"], index)
                    elif after or before:
                        ids = [index[after][1] - 1] if after else [index[before][0]]
                    else:
                        ids = selection(visit["date"], index)
                    visit["legs"] = ids
                    if after and before:
                        visit["departure"] = index[before][0]
                    visits[visit["id"]] = visit
                visits[key] = place["visits"][0]
        if trip in self.credits:
            data["credit"] = self.credits[trip]
        signs = self.directory / f"{trip}.signs.json"
        if signs.is_file():
            artwork = json.loads(signs.read_bytes(), object_pairs_hook=unique)
            fields(artwork, "", "operators lines credits")
            if "credits" in artwork:
                check(re.fullmatch(r"/[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)*[.]html", artwork["credits"]),
                      "invalid sign credits URL")
            for entries in (artwork.get("operators", {}), artwork.get("lines", {})):
                for url in entries.values():
                    check(re.fullmatch(r"/[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)*[.](?:png|svg|webp)", url),
                          f"invalid local sign URL {url}")
            data["signs"] = artwork

        def resolve_visit(key):
            check(key in visits, f"unknown place or visit {key}")
            return visits[key]

        for link in root.iter("a"):
            href = link.get("href", "")
            if href.startswith("poi:"):
                visit = resolve_visit(href[4:])
                link.set("href", "#trip-map")
                link.set("data-trip-visit", visit["id"])

        maps = 0
        for p in root.iter("p"):
            if len(p):
                continue
            text = (p.text or "").strip()
            if text == "[trip-map]":
                maps += 1
                p.tag = "aside"
                p.set("id", "trip-map")
                p.set("data-url", f"/trips/{trip}.json")
                p.text = "Interactive trip map requires JavaScript."
            elif match := re.fullmatch(r"\[trip:\s*(.*?)\]", text):
                token = match[1].strip()
                if token.startswith("@"):
                    visit = resolve_visit(token[1:])
                    ids = visit["legs"]
                    p.set("data-trip-visit", visit["id"])
                else:
                    ids = selection(token, index)
                p.tag = "div"
                p.set("data-trip-legs", json.dumps(ids))
                p.text = None
        check(maps == 1, f"{trip} requires one [trip-map]")
        assets = Path(__file__).parent / "static"
        for source in assets.rglob("*"):
            if source.is_file():
                target = self.output / "assets" / source.relative_to(assets)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source, target)
        (self.output / f"{trip}.json").write_text(
            json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")),
            encoding="utf-8")


class TripExtension(Extension):
    def __init__(self, output, directory=DATA, credits=None):
        self.directory = Path(directory)
        self.credits = credits or {}
        super().__init__()
        self.output = Path(output) / "trips"

    def extendMarkdown(self, md):
        md.treeprocessors.register(TripProcessor(md, self.output, self.directory, self.credits), "tripmap", 15)
