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

The date picker selects a whole day. The segment picker lists that day's
walks and rides. From the overview it shows the first day. If the selection
spans several days it shows the last selected day. Article sections follow
scrolling and stay out of both menus.

Each dot selects a day or a segment. Hover for its name. Hollow
dots mark unselected items ahead, muted dots mark earlier items and
outlined filled dots show the selection. Use checkboxes or Ctrl-click
(Command-click on Mac) to combine items. Whole trip clears the selection.

Use « and » to move by day. From a whole day with multiple segments,
→ selects its first segment and ← its last. Otherwise ← and → move
beyond the selected rides or walks. Stepping back past the start restores
the overview. Gaps are skipped. Through services occupy one dot each.

The bottom panel lists the service once above its lines. Green and rust
door symbols mark entry from a walk and exit to a walk. Independent return
rides that retrace the same line show exit and re-entry even without a
recorded walk. Opposing arrows mark a change of vehicle. Through services
keep a plain station dot at the line boundary.

Walking rows use the dashed route colour and show the approximate length
of the mapped tracks. This excludes gaps and may differ from the recorded
daily total. If the optional [POI companion](archive-v2.md#poi-companion-archive-v1)
is present, visits linked by `during` to a walk appear below its title.
Hover over a place for its English name. Expand the list to see more than
two places. The list collects places without implying a visit order.

Consecutive walking recordings on the same day appear as one walk when
only gaps separate them. Selecting either recording highlights the entire
walk. Each recorded path retains its own endpoints, so the map draws no
line through an unobserved underground passage. A ride or a new day starts
a separate walk.

Staying on board across a line boundary (直通運転) takes one step. Selecting
any of its legs highlights the full ride. Changing trains takes another step,
even on the same line. Each line retains its colour whenever it reappears.

Line badges show a route code or the operator abbreviation. Station labels
show the operator, including both companies at a shared interchange. The map
updates labels during movement and omits collisions in tight views. The list
below the map retains each selected line and its endpoints.

With [local artwork](integration.md#local-operator-and-line-artwork), dark
route labels use the line symbol or the operator logo. Station names use
a white halo and the operator logo. Text badges remain the fallback.
