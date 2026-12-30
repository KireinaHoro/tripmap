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

Use the arrows beside the picker to step through individual legs in
chronological order. The first forward step from the overview selects
the first leg. Stepping back from that leg restores the overview.
For a day or journey, the arrows move outside the selected range.
Unobserved gaps are skipped. A leg without geometry remains selectable.

Consecutive walking recordings on the same day appear as one walk when
only gaps separate them. Selecting either recording highlights the entire
walk. Each recorded path retains its own endpoints, so the map draws no
line through an unobserved underground passage. A ride or a new day starts
a separate walk.
