"""Resolve Japanese passenger rail legs against MLIT N02-24."""

import argparse
import heapq
import json
import math
import unicodedata
from collections import defaultdict
from pathlib import Path
from typing import NamedTuple
from zipfile import ZipFile, ZipInfo

from . import FILES, check, load_trip, unique

OPERATORS = {
    "南海電鉄": "南海電気鉄道", "Osaka Metro": "大阪市高速電気軌道",
    "JR西日本": "西日本旅客鉄道", "神戸市営地下鉄": "神戸市",
    "京都市営地下鉄": "京都市", "京阪電車": "京阪電気鉄道", "阪神電車": "阪神電気鉄道",
}
# Passenger-facing services can span several infrastructure lines.
LINES = {
    "南海空港線": ["空港線"], "南海加太線": ["加太線"],
    "阪急神戸本線": ["神戸線"], "阪急京都本線": ["京都線", "宝塚線"],
    "ポートライナー": ["ポートアイランド線"], "JR神戸線": ["山陽線", "東海道線"],
    "西神・山手線": ["西神線", "西神延伸線", "山手線"],
    "神戸電鉄有馬線": ["有馬線"], "JR奈良線": ["奈良線", "関西線"],
    "琵琶湖線": ["東海道線", "北陸線"], "阪神本線": ["本線"],
    "きのくに線": ["紀勢線"], "紀勢本線(和歌山〜和歌山市)": ["紀勢線"],
}
CREDIT = "Stations and routes derived from MLIT N02 (2024) · CC BY 4.0"


class Station(NamedTuple):
    operator: str
    line: str
    code: str
    coords: list
    group: str


def norm(name):
    return unicodedata.normalize("NFKC", name).strip()


def index(source):
    stations, tracks = defaultdict(list), defaultdict(list)
    with ZipFile(source) as archive:
        for kind in ("Station", "RailroadSection"):
            features = json.loads(archive.read(f"UTF-8/N02-24_{kind}.geojson"))["features"]
            for feature in features:
                p = feature["properties"]
                # Remove sub-millimetre export noise at shared endpoints.
                coords = [[round(x, 9), round(y, 9)]
                          for x, y in feature["geometry"]["coordinates"]]
                op, line = norm(p["N02_004"]), norm(p["N02_003"])
                if op == "大阪市高速電気軌道" and "(" in line:
                    line = line.split("(")[1].rstrip(")")
                if kind == "Station":
                    stations[norm(p["N02_005"])].append([op, line, p["N02_005c"], coords, p["N02_005g"]])
                else:
                    tracks[op + "/" + line].append(coords)
    return {"stations": stations, "tracks": tracks}


def centre(coords):
    return [round((a+b)/2, 6) for a, b in zip(coords[0], coords[-1])]


def distance(a, b):
    x = (a[0]-b[0]) * math.cos(math.radians((a[1]+b[1])/2))
    return math.hypot(x, a[1]-b[1]) * 111195


def midpoint(coords):
    lengths = list(map(distance, coords, coords[1:]))
    remaining = sum(lengths) / 2
    for n, length in enumerate(lengths):
        if length and remaining <= length:
            return n, [round(a + (b-a)*remaining/length, 9) for a, b in zip(coords[n], coords[n+1])]
        remaining -= length
    raise ValueError("zero-length station")


def graph(sections, platforms=()):
    edges = defaultdict(list)

    # A branch can end on a vertex inside a longer section (e.g. 中公園).
    # Do not turn crossings between two interior vertices into junctions.
    sections = list(sections)
    endpoints = {tuple(p) for coords in sections for p in (coords[0], coords[-1])}

    def add(coords):
        start = 0
        for i in range(1, len(coords) - 1):
            if tuple(coords[i]) in endpoints:
                link(coords[start:i+1])
                start = i
        link(coords[start:])

    def link(coords):
        cost = sum(map(distance, coords, coords[1:]))
        for path in (coords, coords[::-1]):
            edges[tuple(path[0])].append((cost, path))

    for coords in sections:
        key = tuple(sorted((tuple(coords[0]), tuple(coords[-1]))))
        if key in platforms:
            n, mid = midpoint(coords)
            add(coords[:n+1] + [mid])
            add([mid] + coords[n+1:])
        else:
            add(coords)
    return edges


def shortest(edges, start, end):
    """Dijkstra over coincident section endpoints, preserving all vertices."""
    start, end = tuple(start), tuple(end)
    queue = [(0, start)]
    costs, previous = {start: 0}, {}
    while queue:
        cost, node = heapq.heappop(queue)
        if node == end:
            parts = []
            while node != start:
                node, path = previous[node]
                parts.append(path[1:])
            return [list(start)] + [p for part in reversed(parts) for p in part]
        if cost > costs[node]:
            continue
        for weight, path in edges.get(node, []):
            target = tuple(path[-1])
            if cost + weight < costs.get(target, math.inf):
                costs[target] = cost + weight
                previous[target] = (node, path)
                heapq.heappush(queue, (cost + weight, target))
    return None


def trace(edges, anchors):
    path = []
    for left, right in zip(anchors, anchors[1:]):
        part = shortest(edges, left, right)
        if not part:
            return None
        path.extend(part[1:] if path else part)
    return path if len(path) > 1 else None


def match_stations(data, db, overrides, report):
    stops, lines = data["stops"], data["lines"]
    pins = overrides.get("stations", {})
    check(set(overrides) <= {"stations", "lines"}, "unexpected MLIT options")
    check(pins.keys() <= stops.keys(), "unknown station override")
    check(overrides.get("lines", {}).keys() <= lines.keys(), "unknown line override")
    routes, uses = {}, defaultdict(list)
    for day in data["days"]:
        for leg in day["legs"]:
            if "line" not in leg:
                continue
            key = leg["line"]
            line = lines[key]
            if line["mode"] not in ("rail", "metro", "tram"):
                continue
            operator, name = norm(line["operator"]), norm(line["name"])
            op = OPERATORS.get(operator, operator)
            names = overrides.get("lines", {}).get(key, LINES.get(name, [name]))
            check(isinstance(names, list) and names and all(isinstance(n, str) for n in names),
                  f"invalid MLIT lines for {key}")
            routes[key] = (op, names)
            for stop in leg["via"]:
                uses[stop].append(key)
    check(pins.keys() <= uses.keys(), "station override outside railway itinerary")
    matches = {}
    for key, keys in uses.items():
        name = norm(stops[key]["name"])
        candidates = [Station(*row) for row in db["stations"].get(name, [])]
        if name == "なんば":
            candidates.extend(Station(*row) for row in db["stations"].get("難波", []))
        possible = [c for c in candidates if any(
            c.operator == routes[k][0] and c.line in routes[k][1] for k in keys)]
        codes = sorted({c.code for c in possible})
        if key in pins:
            check(pins[key] in codes, f"{key}: expected one of {codes}")
            possible = [c for c in possible if c.code == pins[key]]
        if not possible or len({c.group for c in possible}) > 1:
            report["unresolved"][key] = codes
            continue
        # One marker per interchange. Route each leg on its own platform.
        possible.sort(key=lambda c: next(n for n, k in enumerate(keys)
                                        if routes[k][0] == c.operator and c.line in routes[k][1]))
        matches[key] = [c for c in candidates if c.group == possible[0].group]
        report["stations"][key] = possible[0].code
        if stops[key]["point"] is None:
            stops[key]["point"] = centre(possible[0].coords)
    return matches, routes


def resolve(data, db, overrides):
    """Fill only absent geometry and return a separate review report."""
    report = {"stations": {}, "routes": {}, "unresolved": {}}
    matches, routes = match_stations(data, db, overrides, report)
    stops = data["stops"]
    platforms = {tuple(sorted((tuple(c.coords[0]), tuple(c.coords[-1]))))
                 for candidates in matches.values() for c in candidates}
    networks = {}
    for day in data["days"]:
        for leg in day["legs"]:
            key, lid = leg["id"], leg.get("line")
            if lid not in routes or leg["shape"] is not None:
                continue
            op, names = routes[lid]
            if lid not in networks:
                sections = (section for name in names
                            for section in db["tracks"].get(op + "/" + name, []))
                networks[lid] = graph(sections, platforms)
            edges = networks[lid]
            anchors = []
            for stop in leg["via"]:
                candidates = [c for c in matches.get(stop, []) if c.operator == op and c.line in names]
                if not candidates:
                    break
                candidate = min(candidates, key=lambda c: distance(centre(c.coords), stops[stop]["point"]))
                anchors.append(midpoint(candidate.coords)[1])
            if len(anchors) != len(leg["via"]):
                report["unresolved"][key] = "missing station"
                continue
            path = trace(edges, anchors)
            if not path:
                report["unresolved"][key] = "disconnected"
                continue
            shape = "mlit-" + key
            check(shape not in data["shapes"], f"duplicate shape {shape}")
            leg["shape"] = shape
            data["shapes"][shape] = {
                "type": "Feature", "id": shape,
                "geometry": {"type": "LineString", "coordinates": path},
                "properties": {"source": "public-route", "dataset": "MLIT N02-24",
                               "reference": op + "/" + ",".join(names),
                               "attribution": CREDIT},
            }
            report["routes"][key] = round(sum(map(distance, path, path[1:])))
    return report


def export(source, db, options, output):
    with ZipFile(source) as archive:
        manifest = json.loads(archive.read("manifest.json"), object_pairs_hook=unique)
    trip = manifest["id"]
    check(source.name == f"{trip}.trip.zip", "archive name must match trip ID")
    data, _ = load_trip(trip, source.parent)
    report = resolve(data, db, options)
    output.mkdir(parents=True, exist_ok=True)
    destination = output / source.name
    check(destination.resolve() != source.resolve(), "use a separate output directory")
    features = {"type": "FeatureCollection", "features": list(data.pop("shapes").values())}
    data.pop("language")
    with ZipFile(destination, "w") as archive:
        for name, obj in zip(FILES, (manifest, data, features)):
            archive.writestr(ZipInfo(name), json.dumps(obj, ensure_ascii=False, allow_nan=False))
    load_trip(trip, output)
    (output / f"{trip}.report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    build = commands.add_parser("index")
    build.add_argument("source", type=Path)
    build.add_argument("output", type=Path)
    run = commands.add_parser("resolve")
    run.add_argument("index", type=Path)
    run.add_argument("archive", type=Path)
    run.add_argument("output", type=Path)
    run.add_argument("--overrides", type=Path)
    run.add_argument("--strict", action="store_true")
    args = parser.parse_args()
    if args.action == "index":
        args.output.write_text(json.dumps(index(args.source), ensure_ascii=False), encoding="utf-8")
    else:
        options = json.loads(args.overrides.read_bytes(), object_pairs_hook=unique) if args.overrides else {}
        report = export(args.archive, json.loads(args.index.read_bytes()), options, args.output)
        if report["unresolved"]:
            print(json.dumps(report["unresolved"], ensure_ascii=False))
            if args.strict:
                raise SystemExit("unresolved MLIT references")


if __name__ == "__main__":
    main()
