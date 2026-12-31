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

## Places and visits

Put the optional [POI companion](archive-v2.md#poi-companion-archive-v1)
beside the trip ZIP. Use a place ID to open its first visit or a visit ID
to select a specific occurrence. A link in prose focuses the map on click.
A standalone directive focuses it as the reader scrolls past.

```markdown
We got off the Port Liner to visit [R-CCS](poi:r-ccs).

[trip: @r-ccs]

[trip: @grids-namba-second]
```

Missing IDs fail the build. The two archives and any local overrides
supply the names and locations, so article text needs no coordinates.

Click a map symbol or an itinerary place name for the local and English
names, visit date, category, website when supplied, and other visit dates.
Close the card to return to the route. A dashed outline marks an inferred
visit. A short line points from a displaced icon to the actual location.
Zoom in to separate nearby places. Places without coordinates remain in
the itinerary and open a card without a pin.

A visit during a walk belongs to that walk. Between rides the place appears
under the arriving segment and on the map for connecting rides on its visit date.
With only a departure, it appears on that ride. A date-only visit is
listed under its day heading. A repeat visit shares its venue's pin.

A day selection shows that day's visits. Individual segments show only
their linked places. Date-only places appear in the day overview. For each
overnight stay the last segment of the evening and the first segment the
next morning show the hotel. On a hotel change day these can be different
places. Selecting a place directly always opens that visit.

## Exploring the map

The map uses MapLibre GL JS. Without WebGL 2, the itinerary remains available. The reader’s browser requests
vector or raster tiles from the configured provider. The build runs offline. Use the map
controls to inspect a day or journey independently of the prose. Scrolling
across the next anchor resumes section tracking. A stop with a point can
appear on its own even if the route shape is missing.

Click a numbered dot to select a day or use « and » to change days.
The number is the day of the month. Hover for the full date. A half-filled
dot marks a partial selection. Ctrl-click (Command-click on Mac) combines
days. All restores the trip overview.

The itinerary sits to the right of a wide map and below a narrow one.
Click a date heading to select its day or a row to focus on one ride or
walk. The other rows stay in the list and dim. A through service occupies
one row with its name above the individual lines.

Use ↑ and ↓ to move between segments. From a whole day with multiple
segments, ↓ selects its first segment and ↑ its last. Otherwise the
arrows move beyond the selected rides or walks. Stepping back past the
start restores the overview. Gaps are skipped.

Checkboxes and Ctrl-click (Command-click on Mac) combine segments.
Scrolling across an article anchor
highlights its rows and brings them into view.

Doorway arrows indicate entry or exit. A two-way doorway marks an exit
and return to the same stop, including a visit between independent rides.
Link the visit with both `after` and `before` to mark the stopover even when
the departing ride ends at a different destination.
The map shows a single direction when only one of those rides is selected.
Opposing arrows mark a change of vehicle. Through services keep a plain
station dot at the line boundary.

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
updates labels during movement and omits collisions in tight views. The itinerary
retains each selected line and its endpoints.

With [local artwork](integration.md#local-operator-and-line-artwork), dark
route labels use the line symbol or the operator logo. Station names use
a white halo and the operator logo. Text badges remain the fallback.
