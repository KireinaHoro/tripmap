# Trip map public archive v2

Use this document with the [ChatGPT workflow](chatgpt.md). Produce one
`<trip-id>.trip.zip` for a public blog repository. Treat every byte as public,
including filenames and ZIP metadata. The Markdown extension loads this format at build time.

For a separate places export, follow [POI companion archive v1](#poi-companion-archive-v1) below. The three-file rule applies only to the trip ZIP.

## Publication boundary

Keep source recordings and the private reconstruction outside the checkout.
Create a fresh ZIP from the allowlist below. Never copy the source ZIP and
delete selected entries. Use neutral ZIP timestamps and no comments or extra
metadata. Keep the reviewed result in `tripmap-data/`.

Include local calendar dates, journey order, transport stops and lines,
route shapes and recorded GPS paths by default. Preserve full coordinate
precision and accommodation locations, including arrivals and departures.
Split tracks at recording gaps. Clip only locations the author specifically
asks to exclude. Report any omissions separately in chat.

Omit personal identifiers, device and activity IDs, raw GPX, point times,
elevation, health data, tickets, payment records, private URLs, free-form
notes and raw evidence. Use public IDs unrelated to account or recording IDs.

## Trip ZIP files and types

Use exactly three UTF-8 JSON files at the ZIP root. Reject duplicate keys,
unknown fields, duplicate members and non-finite numbers. All fields shown
are required unless marked optional. IDs match `[a-z0-9][a-z0-9_-]*`.
Reuse IDs from the preceding public export. Never renumber existing objects
when inserting a leg. Supply that export when regenerating a trip.

### manifest.json

```json
{
  "format": "tripmap",
  "version": 2,
  "id": "kansai-2026",
  "timezone": "Asia/Tokyo",
  "language": "ja"
}
```

Use an IANA time zone for grouping days and a BCP 47 language tag for
local names. Confirm ambiguous years with the author.

### itinerary.json

The ordered days and their ordered legs are the sole timeline. Each leg
represents one line traversal, continuous walk, other ride or unobserved
interval. A journey groups consecutive legs. This complete example records
one train continuing onto a second line.

```json
{
  "stops": {
    "kix-nankai": {"name":"関西空港","en":"Kansai Airport","point":null},
    "izumisano": {"name":"泉佐野","en":"Izumisano","point":null},
    "namba-nankai": {"name":"難波","en":"Namba","point":null}
  },
  "lines": {
    "nankai-airport": {"operator":"Nankai","name":"南海空港線","en":"Nankai Airport Line","mode":"rail","operatorCode":"NK","color":"#157EAB","colorBasis":"custom"},
    "nankai-main": {"operator":"Nankai","name":"南海本線","en":"Nankai Main Line","mode":"rail","operatorCode":"NK","color":"#12519A","colorBasis":"custom"}
  },
  "days": [
    {
      "date":"2026-12-10",
      "legs":[
        {"id":"kix-airport","journey":"arrival","line":"nankai-airport","via":["kix-nankai","izumisano"],"confidence":"confirmed","next":"through","shape":null},
        {"id":"kix-main","journey":"arrival","line":"nankai-main","via":["izumisano","namba-nankai"],"confidence":"confirmed","next":"end","shape":null}
      ]
    }
  ]
}
```

- Stops and lines are dictionaries keyed by ID. Use operator-specific stops.
  Names and operators are nonempty strings. Use null for unknown English
  labels or unverified stop points. A point is [longitude, latitude] in WGS84.
- Line modes are rail, metro, tram, bus, ferry, air or other. A line leg
  references a line and at least two ordered stop IDs in via. Include known
  routing anchors without asserting every stop. For a leg without a line,
  replace line and via with mode (walk, cycle, car, other or gap).
- Keep one stable line ID across days, directions and reboardings. Split
  each change of line into its own leg even if the train continues. Set
  the preceding leg's `next` to `through` only when the traveller stays on
  board. Through chains form one navigation step, preserving each line's
  name, badge, colour and path. Use `transfer` for a change of vehicle
  within the journey, including reboarding the same line. Start a new
  journey after a walk or visit. Reuse the original line ID in either case.
- Optional line fields `code` and `operatorCode` are short plain-text signs
  (1–12 characters). Use the published line symbol, e.g. D for JR奈良線,
  and a consistent operator abbreviation, e.g. JR. A company-wide station
  numbering prefix belongs in `operatorCode`. Omit an unknown code. Use
  the operator badge when a line has no code. Stations show the operator
  badges of the selected services. Keep artwork and markup out of the ZIP.
- Optional line `color` is an sRGB string in `#RRGGBB` format. Supply
  `colorBasis` as `official` for an operator-specified value (for example
  [GTFS routes.txt route_color](https://gtfs.org/documentation/schedule/reference/#routestxt)
  with a leading # added), `sampled` for an approximation taken from an
  operator's map, or `custom` for a display choice (default). For official
  and sampled colours include `colorSource`, the HTTPS URL of the source.
  Preserve colour provenance across exports. If uncertain, omit colour
  fields for a deterministic fallback based on line ID.
- Dates are unique, increasing local YYYY-MM-DD values. Assign overnight
  journeys to their departure day. Journey IDs are author-friendly aliases
  such as arrival or rccs-outbound. Each occupies one contiguous run on one
  day. Leg IDs are unique across the trip. Keep leg and journey IDs disjoint.
  Reserve overview and date-shaped IDs for map controls.
- A leg with a line may include `"service":{"name":"特急サザン","en":"Limited Express Southern"}`.
  Use a nonempty local name and a nonempty English label or null. Repeat the
  service on each leg of a named through ride. Keep the usual line IDs and
  omit service when unknown. The map and itinerary show both names.
- Confidence is confirmed, inferred or unknown and describes the itinerary.
  Next is through (same vehicle), transfer (change vehicle), or end (last
  leg of the journey). Use a separate gap journey for missing travel.
  A gap always has null shape. Never infer a walk solely from nearby stops.
- Optional day field stats is an array of objects with mode, metric
  (distanceM or movingSeconds), value (nonnegative number), and basis
  (recorded or estimated). Use the modes above except gap. Omit unknown
  values. Do not substitute simplified path length for recorded distance.

### shapes.geojson

```json
{"type":"FeatureCollection","features":[]}
```

Each non-null shape is the ID of one GeoJSON Feature. Use a unique string
id, a 2D LineString in travel order, and properties with exactly these keys:

| Key | Value |
| --- | --- |
| source | recorded or public-route |
| dataset | Public dataset name and version, or null for recorded |
| reference | Stable public route/source identifier, or null for recorded |
| attribution | Required public credit and licence information, or null for recorded |

Include only referenced features. Each line needs at least two distinct
positions. Longitude must be within ±180 and latitude within ±90.
Split discontinuous tracks into legs. Never bridge a gap.

## Geometry and export checks

Resolve public transit shapes only when you can access a verifiable,
redistributable source. Check operator, branch, direction, ordered anchors,
and endpoints. Trim the shape to the travelled section. Preserve attribution.
If evidence is insufficient, set shape to null. Never invent coordinates,
join stops with straight lines or export the whole network. A later offline
resolver can fill nulls using the same contract. Keep valid itinerary legs
even when their geometry is unavailable.

Before delivery, reopen the ZIP, check all rules above, resolve every
reference, and compare journey order against the source. In chat, list the
journey IDs by day, unresolved routes, privacy omissions and any uncertain
dates. Keep the report outside the ZIP.

## POI companion archive v1

Generate `<trip-id>.pois.zip` separately from the itinerary. For Kansai use
`kansai-2026.pois.zip`. Read the latest `<trip-id>.trip.zip` for its manifest,
journey IDs and local dates. Leave it unchanged. Apply the publication
boundary above to both archives.

The entire companion ZIP is one UTF-8 JSON file named `pois.json` at the
root. No directory, manifest, photos or other files. Use stored or deflated
ZIP compression. Reject duplicate JSON keys, unknown fields and non-finite
numbers. This example uses real journey IDs and leaves the building point
unresolved. Supply verified coordinates where available.

```json
{
  "format": "tripmap-pois",
  "version": 1,
  "trip": "kansai-2026",
  "places": {
    "r-ccs": {
      "name": "理化学研究所 計算科学研究センター",
      "en": "RIKEN Center for Computational Science",
      "kind": "research",
      "point": null,
      "url": "https://www.r-ccs.riken.jp/access/",
      "visits": [
        {
          "id": "r-ccs-first",
          "date": "2026-12-11",
          "after": "portliner-outbound",
          "during": null,
          "before": "portliner-return",
          "confidence": "confirmed"
        },
        {
          "id": "r-ccs-second",
          "date": "2026-12-16",
          "after": "portliner-revisit-outbound",
          "during": null,
          "before": "portliner-trade-center",
          "confidence": "confirmed"
        }
      ]
    }
  }
}
```

All keys shown are required. Use JSON null for an unavailable nullable value.

- `trip` equals the main manifest ID. Inherit its language and timezone.
  Place keys and visit IDs follow the trip ID syntax and are unique across
  both sets. Keep them stable across revisions so article references survive.
  Reserve `overview` and date-shaped IDs. Use a single place per physical
  location, even on repeat visits. Distinguish branches of a chain.
- `name` is a nonempty local name. `en` is an English label or null.
  `kind` is one of `lodging`, `restaurant`, `cafe`, `research`, `park`,
  `temple`, `shrine`, `castle`, `museum`, `onsen`, `shop`, `viewpoint`,
  `landmark` or `other`. Use the primary purpose of the visit.
- `point` is a verified WGS84 [longitude, latitude] at the actual venue
  or entrance, or null. Never substitute a station or guess a building.
  Use coordinates cleared for publication. `url` is a public HTTPS venue
  or source link, or null. Exclude booking links, tracking and credentials.
- `visits` is a nonempty array in chronological order. `date` is the local
  date the visit began, present in the itinerary. For an overnight stay,
  use the arrival date and the departure journey on the later day.
- Use **journey IDs** from the main itinerary. For a stop within a walk,
  set `during` to that journey and both other fields to null. For a visit
  between rides set `after` to the arriving journey and `before` to the
  departing journey. Either may be null. When present, `after` and `during`
  must be on the visit date. `before` must be on or after that date and
  strictly later in itinerary order than `after`. If only the day is known,
  set all three to null. Never create a transfer, journey or GPS track to
  fill missing evidence.
- Segment pins follow these anchors regardless of distance. For a meal
  after the last ride, leave `before` null. For lodging, set `before` to
  the checkout journey so each night links the final segment of that day
  and the first segment of the following day to the hotel.
- `confidence` is `confirmed` for explicit evidence of a visit or `inferred`
  for a well-supported deduction. A nearby GPS point alone cannot identify
  a restaurant or hotel. Report ambiguous alternatives in chat and omit
  them from the public file.

### Local additions and corrections

Validate the companion with the command below before applying local edits.
Keep the original export in `tripmap-data/`. An optional sibling
`<trip-id>.pois.local.json` contains a JSON object keyed by place ID.
Each value is a complete place record in the same format, replacing or
adding that place including its visits. A null value hides that place.
Local values take precedence. The validator checks the merged places.
Review overrides when regenerating the ZIP.
Both inputs are public. Validate with
`python -m tripmap.pois tripmap-data/kansai-2026.trip.zip`.
