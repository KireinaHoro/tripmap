"""Validate a public POI companion against its source itinerary."""

import argparse
import json
import re
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZipFile, ZIP_STORED, ZIP_DEFLATED

from . import ID, check, fields, load_trip, point, unique

KINDS = frozenset(("lodging restaurant cafe research park temple shrine castle museum "
                  "onsen shop viewpoint landmark other").split())


def validate(places, days):
    dates = {day["date"] for day in days}
    journeys = {}
    for day in days:
        for leg in day["legs"]:
            journeys.setdefault(leg["journey"], (day["date"], len(journeys)))
    seen = set()

    def identifier(key):
        check(isinstance(key, str) and ID.fullmatch(key) and key != "overview"
              and not re.fullmatch(r"\d{4}-\d\d-\d\d", key) and key not in seen,
              f"duplicate or invalid POI ID {key}")
        seen.add(key)

    for key, place in places.items():
        identifier(key)
        check(isinstance(place, dict), key)
        fields(place, "name en kind point url visits")
        for label in [place["name"]] + ([] if place["en"] is None else [place["en"]]):
            check(isinstance(label, str) and label.strip(), f"invalid label for {key}")
        check(isinstance(place["kind"], str) and place["kind"] in KINDS, f"invalid kind for {key}")
        check(place["point"] is None or point(place["point"]), f"invalid point for {key}")
        if place["url"] is not None:
            url = place["url"]
            check(isinstance(url, str) and not re.search(r"\s", url), f"invalid URL for {key}")
            parsed = urlsplit(url)
            check(parsed.scheme == "https" and parsed.hostname and parsed.username is None,
                  f"invalid URL for {key}")
        check(isinstance(place["visits"], list) and place["visits"], f"missing visits for {key}")
        previous = ""
        for visit in place["visits"]:
            check(isinstance(visit, dict), key)
            fields(visit, "id date after during before confidence")
            vid, stamp = visit["id"], visit["date"]
            identifier(vid)
            check(isinstance(stamp, str) and stamp in dates and stamp >= previous,
                  f"invalid or out-of-order date for {vid}")
            previous = stamp
            check(visit["confidence"] in ("confirmed", "inferred"), f"invalid confidence for {vid}")
            after, during, before = (visit[k] for k in ("after", "during", "before"))
            check(during is None or after is before is None, f"conflicting anchors for {vid}")
            for anchor in (after, during, before):
                if anchor is not None:
                    check(isinstance(anchor, str) and anchor in journeys,
                          f"unknown journey {anchor} for {vid}")
            for anchor in (after, during):
                check(anchor is None or journeys[anchor][0] == stamp, f"wrong journey date for {vid}")
            if before is not None:
                check(journeys[before][0] >= stamp and
                      (after is None or journeys[after][1] < journeys[before][1]),
                      f"invalid departure for {vid}")


def load_pois(trip, directory, days=None):
    if days is None:
        data, _ = load_trip(trip, directory)
        days = data["days"]
    companion = directory / f"{trip}.pois.zip"
    local = directory / f"{trip}.pois.local.json"
    check(companion.exists() or local.exists(), f"no POI input for {trip}")
    places = {}
    if companion.exists():
        with ZipFile(companion) as archive:
            check(archive.namelist() == ["pois.json"], "expected only pois.json")
            check(archive.getinfo("pois.json").compress_type in (ZIP_STORED, ZIP_DEFLATED),
                  "unsupported ZIP compression")
            obj = json.loads(archive.read("pois.json").decode(), object_pairs_hook=unique)
        check(isinstance(obj, dict), "expected POI object")
        fields(obj, "format version trip places")
        check(obj["format"] == "tripmap-pois" and type(obj["version"]) is int
              and obj["version"] == 1 and obj["trip"] == trip, "wrong POI trip or version")
        places = obj["places"]
        check(isinstance(places, dict), "expected places object")
    if local.exists():
        edits = json.loads(local.read_text(encoding="utf-8"), object_pairs_hook=unique)
        check(isinstance(edits, dict), "expected local places object")
        for key, value in edits.items():
            if value is None:
                places.pop(key, None)
            else:
                places[key] = value
    validate(places, days)
    return places


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    path = parser.parse_args().archive
    check(path.name.endswith(".trip.zip"), "expected a .trip.zip file")
    result = load_pois(path.name.removesuffix(".trip.zip"), path.parent)
    print(f"Places {len(result)}, visits {sum(len(p['visits']) for p in result.values())}")
