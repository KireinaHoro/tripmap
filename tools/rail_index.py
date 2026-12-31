"""Build a Tripmap rail graph from a regional OpenStreetMap PBF.

python rail_index.py kansai.osm.pbf relations.json > kansai.osm.json.gz
The relation list maps archive line IDs to reviewed OSM corridor candidates.
Coordinates are WGS84. Connectivity is exclusively by shared OSM node ID.
"""

import gzip
import json
import sys
from pathlib import Path

import osmium as osm

TRACKS = {
    "rail",
    "light_rail",
    "subway",
    "monorail",
    "tram",
    "narrow_gauge",
    "funicular",
}
STOPS = {"station", "halt", "tram_stop", "stop"}


def extract(path):
    ways, stops, routes = {}, {}, {}
    source = osm.FileProcessor(path).with_locations("sparse_mem_array")
    source = source.with_filter(
        osm.filter.KeyFilter("railway", "public_transport", "route", "route_master")
    )
    for obj in source:
        tags = obj.tags
        rail = tags.get("railway")
        if obj.is_relation():
            if tags.get("route") in TRACKS | {"train", "railway"}:
                routes[str(obj.id)] = [
                    dict(tags),
                    [
                        m.ref
                        for m in obj.members
                        if m.type == "w" and not m.role.startswith("platform")
                    ],
                ]
        elif obj.is_way() and rail in TRACKS:
            ways[str(obj.id)] = [dict(tags), [[n.ref, n.lon, n.lat] for n in obj.nodes]]
        elif rail in STOPS or tags.get("public_transport") in (
            "stop_position",
            "station",
        ):
            if not tags.get("name") and not tags.get("name:ja"):
                continue
            if obj.is_node():
                xy = [obj.location.lon, obj.location.lat]
            else:
                xy = [
                    sum(x) / len(x) for x in zip(*[(n.lon, n.lat) for n in obj.nodes])
                ]
            stops[obj.type_str() + str(obj.id)] = [dict(tags), xy]
    return {
        "timestamp": source.header.get("osmosis_replication_timestamp"),
        "ways": ways,
        "stops": stops,
        "routes": routes,
    }


def build(data, lines):
    nodes, ways, routes = {}, {}, {}
    for rid in sorted({r for ids in lines.values() for r in ids}):
        members = []
        for wid in data["routes"][str(rid)][1]:
            if str(wid) not in data["ways"]:
                continue
            tags, way = data["ways"][str(wid)]
            if tags.get("service") in ("yard", "spur"):
                continue
            members.append(wid)
            ways[wid] = [n for n, x, y in way]
            nodes.update({n: [x, y] for n, x, y in way})
        if not members:
            raise ValueError(f"no tracks for relation {rid}")
        routes[rid] = members
    fields = [
        "name",
        "name:ja",
        "operator",
        "network",
        "highspeed",
        "KSJ2:LIN",
        "station",
        "subway",
        "train",
    ]
    stops = {
        key: [{k: tags[k] for k in fields if k in tags}, xy]
        for key, (tags, xy) in data["stops"].items()
        if tags.get("railway") in ("station", "halt", "tram_stop")
    }
    return {
        "format": "osm-rail-1",
        "timestamp": data["timestamp"],
        "credit": "Rail graph © OpenStreetMap contributors · ODbL",
        "license": "https://www.openstreetmap.org/copyright",
        "nodes": nodes,
        "ways": ways,
        "routes": routes,
        "stops": stops,
    }


if __name__ == "__main__":
    index = build(extract(sys.argv[1]), json.loads(Path(sys.argv[2]).read_bytes()))
    with gzip.GzipFile(fileobj=sys.stdout.buffer, mode="wb", mtime=0) as out:
        out.write(json.dumps(index, ensure_ascii=False, separators=(",", ":")).encode())
