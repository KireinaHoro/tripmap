# Article syntax

Set `Trip: kansai-2026` to select `tripmap-data/kansai-2026.trip.zip`.
Place each directive on a line of its own between blank lines.

```markdown
[trip-map]

### Arrival

[trip: arrival]

### R-CCS visit

[trip: namba-umeda, hankyu-kobe-outbound, portliner-outbound]

[trip: 2026-12-12]

[trip: overview]
```

Select a journey, leg, local date, or comma-separated union directly.
A range such as `[trip: namba-umeda..portliner-outbound]` includes both
endpoints and all intervening legs in timeline order. Use journey or leg
IDs as endpoints. Unknown IDs and reversed ranges are build errors.
A known selection without geometry should show its itinerary and leave
the map at overview. No separate scene file is needed.

The map loads Leaflet 1.9.4 from the extension and requests basemap tiles from
OpenStreetMap in the reader's browser. The build runs offline. Use the map
picker to inspect a day or journey independently of the prose. Scrolling
across the next anchor resumes section tracking. A stop with a point can
appear on its own even if the route shape is missing.
