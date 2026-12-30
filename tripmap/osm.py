"""Fill missing rail geometry from an offline OSM graph and reviewed corridor IDs."""

import argparse
import gzip
import heapq
import json
import math
from collections import defaultdict
from itertools import pairwise
from pathlib import Path
from zipfile import ZipFile, ZipInfo

from . import FILES, check, load_trip, unique

OPERATORS = {
    "南海電鉄": {"南海電気鉄道"},
    "JR西日本": {"西日本旅客鉄道"},
    "阪神電車": {"阪神電気鉄道"},
    "京阪電車": {"京阪電気鉄道"},
    "神戸市営地下鉄": {"神戸市交通局"},
    "京都市営地下鉄": {"京都市交通局"},
    "Osaka Metro": {"大阪メトロ", "大阪市高速電気軌道"},
}


def compatible(tags, line, operator):
    company = tags.get("operator")
    if line == "shintetsu-arima" and tags.get("network") == "神戸電鉄有馬線":
        return True  # 谷上 has a shared station operator
    if company and company not in OPERATORS.get(operator, {operator}) | {operator}:
        return False
    if (
        tags.get("highspeed") == "yes" or "新幹線" in tags.get("KSJ2:LIN", "")
    ) and line != "shinkansen-sanyo":
        return False
    metro = line.startswith(("kobe-", "metro-", "kyoto-"))
    if tags.get("station") == "subway" or tags.get("subway") == "yes":
        return metro or tags.get("train") == "yes"
    return True


def distance(a, b):
    return 111195 * math.hypot(
        (a[0] - b[0]) * math.cos(math.radians((a[1] + b[1]) / 2)), a[1] - b[1]
    )


def graph(db, ids, coords):
    edges = defaultdict(dict)
    for rid in ids:
        for wid in db["routes"][str(rid)]:
            for a, b in pairwise(db["ways"][str(wid)]):
                edges[a][b] = edges[b][a] = distance(coords[a], coords[b])
    return edges


def advance(edges, costs, targets):
    """Multi-source Dijkstra retains alternative platforms until the ride ends."""
    queue = [(cost, n) for n, cost in costs.items()]
    heapq.heapify(queue)
    dist = costs.copy()
    parent = {}
    remaining = set(targets)
    while queue and remaining:
        cost, n = heapq.heappop(queue)
        if cost != dist[n]:
            continue
        remaining.discard(n)
        for m, length in edges[n].items():
            total = cost + length
            if total < dist.get(m, math.inf):
                dist[m] = total
                parent[m] = n
                heapq.heappush(queue, (total, m))
    return {n: dist[n] + 2 * targets[n][0] for n in targets if n in dist}, parent


def trace(layers, links):
    costs = {n: 2 * d for n, (d, k) in layers[0].items()}
    history = []
    for edges, target in zip(links, layers[1:]):
        costs, parents = advance(edges, costs, target)
        if not costs:
            return None
        history.append(parents)
    end = min(costs, key=costs.get)
    paths = []
    for parents in reversed(history):
        path = [end]
        while end in parents:
            end = parents[end]
            path.append(end)
        if len(path) < 2:
            return None
        paths.append(path[::-1])
    return paths[::-1]


def resolve(data, db, lines):
    check(db["format"] == "osm-rail-1", "unsupported OSM graph")
    coords = {int(n): xy for n, xy in db["nodes"].items()}
    stations = defaultdict(list)
    for key, (tags, xy) in db["stops"].items():
        for name in {tags.get("name"), tags.get("name:ja")} - {None}:
            stations[name].append((key, tags, xy))
    graphs = {}
    report = {"stations": {}, "routes": {}, "unresolved": {}}

    def ride(group):
        if all(
            leg["shape"] is not None
            and all(data["stops"][s]["point"] is not None for s in leg["via"])
            for leg in group
        ):
            return
        layers = []
        links = []
        stops = []
        for leg in group:
            lid = leg["line"]
            if not lines.get(lid):
                return f"no relations for {lid}"
            missing = [rid for rid in lines[lid] if str(rid) not in db["routes"]]
            if missing:
                return f"missing OSM relations {missing} for {lid}"
            if lid not in graphs:
                graphs[lid] = graph(db, lines[lid], coords)
            edges = graphs[lid]
            for i, sid in enumerate(leg["via"]):
                stop = data["stops"][sid]
                boundary = (i == 0 and bool(layers)) or (
                    i == len(leg["via"]) - 1 and leg is not group[-1]
                )
                radius = 200 if boundary else 150
                options = {}
                for key, tags, xy in stations[stop["name"]]:
                    if not compatible(tags, lid, data["lines"][lid]["operator"]):
                        continue
                    if stop["point"] and distance(stop["point"], xy) > 500:
                        continue
                    for n in edges:
                        d = distance(coords[n], xy)
                        if d <= radius and (d, key) < options.get(n, (math.inf, "")):
                            options[n] = (d, key)
                if not options:
                    return f"missing station {sid} on {lid}"
                if i == 0 and bool(layers):
                    if stops[-1] != sid:
                        return f"inconsistent through boundary {sid}"
                    # Change corridor only at a shared physical node.
                    layers[-1] = {n: v for n, v in layers[-1].items() if n in options}
                    if not layers[-1]:
                        return f"no shared track at {sid}"
                else:
                    stops.append(sid)
                    layers.append(options)
                    if i:
                        links.append(edges)
        paths = trace(layers, links)
        if not paths:
            return "disconnected"
        for sid, layer, n in zip(stops, layers, [paths[0][0]] + [p[-1] for p in paths]):
            key = layer[n][1]
            report["stations"].setdefault(sid, key)
            if data["stops"][sid]["point"] is None:
                data["stops"][sid]["point"] = db["stops"][key][1]
        cursor = 0
        for leg in group:
            count = len(leg["via"]) - 1
            path = [coords[paths[cursor][0]]]
            for part in paths[cursor : cursor + count]:
                path.extend(coords[n] for n in part[1:])
            cursor += count
            if leg["shape"] is not None:
                continue
            key = leg["id"]
            shape = "osm-" + key
            check(shape not in data["shapes"], f"duplicate shape {shape}")
            leg["shape"] = shape
            data["shapes"][shape] = {
                "type": "Feature",
                "id": shape,
                "geometry": {"type": "LineString", "coordinates": path},
                "properties": {
                    "source": "public-route",
                    "dataset": "OpenStreetMap " + db["timestamp"],
                    "reference": "Candidate relations "
                    + ", ".join(map(str, lines[leg["line"]])),
                    "attribution": db["credit"],
                },
            }
            report["routes"][key] = round(
                sum(distance(a, b) for a, b in pairwise(path))
            )

    for day in data["days"]:
        group = []
        for leg in day["legs"]:
            if data["lines"].get(leg.get("line"), {}).get("mode") not in (
                "rail",
                "metro",
                "tram",
            ):
                check(not group, "through ride must continue by rail")
                continue
            group.append(leg)
            if leg["next"] != "through":
                error = ride(group)
                if error:
                    report["unresolved"].update({item["id"]: error for item in group})
                group = []
        check(not group, "unfinished through ride")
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
    features = {
        "type": "FeatureCollection",
        "features": list(data.pop("shapes").values()),
    }
    data.pop("language")
    with ZipFile(destination, "w") as archive:
        for name, obj in zip(FILES, (manifest, data, features)):
            archive.writestr(
                ZipInfo(name), json.dumps(obj, ensure_ascii=False, allow_nan=False)
            )
    load_trip(trip, output)
    (output / f"{trip}.report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("index", "relations", "archive", "output"):
        parser.add_argument(arg, type=Path)
    parser.add_argument("--strict", action="store_true")
    args = parser.parse_args()
    with gzip.open(args.index) as source:
        db = json.load(source, object_pairs_hook=unique)
    report = export(
        args.archive,
        db,
        json.loads(args.relations.read_bytes(), object_pairs_hook=unique),
        args.output,
    )
    if report["unresolved"]:
        print(json.dumps(report["unresolved"], ensure_ascii=False))
        if args.strict:
            raise SystemExit("unresolved OSM references")


if __name__ == "__main__":
    main()
