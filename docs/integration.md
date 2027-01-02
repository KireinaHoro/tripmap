# Pelican integration

In the site's Nix flake, declare the following input and add `tripmap` to
the arguments of `outputs`.

```nix
inputs.tripmap = {
  url = "github:KireinaHoro/tripmap";
  inputs.nixpkgs.follows = "nixpkgs";
};
```

Include `tripmap.packages.${system}.default` in the list passed to
`pkgs.python3.withPackages` alongside Pelican and Markdown. Following the
site's nixpkgs keeps both packages on the same Python. Outside Nix, install
the checkout with `python -m pip install .` in the site's virtual environment.

Register the extension after defining the output path. Retain the site's
other Markdown extensions, including metadata support.

```python
from pathlib import Path
from tripmap import TripExtension

MARKDOWN = {
    "extensions": [
        "markdown.extensions.meta",
        TripExtension(OUTPUT_PATH, directory=Path(__file__).parent / "tripmap-data"),
    ],
    "output_format": "html5",
}
```

The optional `credits` argument is a dictionary keyed by trip ID. Its values
are trusted HTML for MapLibre attribution. Supply these from site configuration
and keep untrusted text out of this field. The basemap credits OpenStreetMap
contributors and links the ODbL terms. To replace a route credit with a
shorter linked label, put the exact original credit in the link’s
`data-attribution` attribute. The archive retains its full source metadata.
Other route credits remain visible.

Serve MapLibre GL JS 6, its module worker, CSS and licence at `/maplibre/`.
The [Japan ÖV flake](https://github.com/KireinaHoro/jpn-oev-basemap)
provides this directory as `packages.${system}.maplibre`. Serve `.mjs` as
JavaScript. For another module location set `data-runtime` on the Tripmap
script to an absolute URL and update the CSS link.

Include these tags in the article template's head. The generated URLs assume
the site is served from the domain root.

```html
{% if article.trip %}
<link rel="stylesheet" href="/maplibre/maplibre-gl.css">
<link rel="stylesheet" href="/trips/assets/tripmap.css">
<script defer src="/trips/assets/tripmap.js"></script>
{% endif %}
```

The extension reads `<trip-id>.trip.zip` at Markdown conversion time and
publishes `trips/<trip-id>.json` and `trips/assets/`. Keep the input directory
outside Pelican's content tree. Rebuild without cached article content after
changing an archive. Serve the output over HTTP so the browser can fetch JSON.

An optional `<trip-id>.stops.json` beside the archive maps stop IDs to
longitude and latitude pairs. Each ID must exist in the archive. Only null
points are filled. Credit the supplement's source in the site configuration.

The map is sticky within its containing block. Use site CSS to place
`#trip-map` in a desktop gutter and keep it within the article on small
screens. Keep the map in the same scrolling container as the article.

## Optional vector basemap

Serve the Japan ÖV flake’s default output under `/basemap/`. Use this
Tripmap script tag in place of the one above.

```html
<script defer src="/trips/assets/tripmap.js" data-style="/basemap/style.json"></script>
```

Tripmap fetches the style as JSON. Use absolute tile URLs. Omitting
`data-style`, failure to fetch the style or repeated errors before the
first Shortbread tile loads select the OSM raster background. Both
backgrounds require WebGL 2. See [tile policies](cartography.md#current-rendering-and-data-provenance).

## Japan railway provider

The OSM provider fills missing rail geometry in a new archive before Markdown
conversion. Keep the source ZIP, reviewed line-to-relation mapping and a
pinned regional OSM extract recipe in the consuming project. Given a
`pbf` from `pkgs.fetchurl` with a dated URL and hash, build the graph once
and reuse it across trips with the same corridors.

```nix
let
  relations = ./tripmap-data/kansai-2026.osm.json;
  index = tripmap.lib.mkRailIndex { inherit system pbf relations; };
in tripmap.lib.mkTrip {
  inherit system index relations;
  id = "kansai-2026";
  archive = ./tripmap-data/kansai-2026.trip.zip;
  strict = true;
}
```

The index derivation returns a single gzip file. The PBF must have a
`.osm.pbf` or `.pbf` suffix so osmium recognises its format. Only the fetch
needs network access. Use the resolved ZIP in the extension's input
directory and publish the same index file for the graph download.

The mapping assigns archive line IDs to lists of OSM relation IDs, for
example `{"portliner": [6031863, 7712867]}`. Review service variants and
branches when selecting relations. The graph must include all selected
relations. For a manual build, use [the graph builder](../tools/rail_index.py)
with Python osmium and the same mapping used for resolution.

```sh
python tools/rail_index.py kansai.osm.pbf kansai-2026.osm.json > kansai.osm.json.gz
python -m tripmap.osm kansai.osm.json.gz kansai-2026.osm.json kansai-2026.trip.zip /tmp/resolved --strict
```

The resolver matches Japanese station names against `name` and `name:ja`
and checks operator and mode tags where available. Existing points and
shapes win. The first matched station supplies a missing interchange
marker. Each line uses its own graph of undirected track ways. Routing
minimizes track length plus twice the distance from markers to candidate
nodes, considering anchors in order. Candidates must lie within 150 m,
extended to 200 m at through boundaries to accommodate junctions beyond
the platforms. Consecutive through legs must share a stop ID and a physical
node. Transfers start a fresh search. Review the result against the intended
service, since connectivity alone cannot establish direction or timetable.

Inspect `<id>.report.json` for station object IDs, route lengths in metres
and unresolved rides. Strict mode fails on unresolved rail references.
Walks and buses retain the archive geometry. Credit OpenStreetMap
contributors and link the [ODbL terms](https://www.openstreetmap.org/copyright)
and the downloadable derived graph.

For a desktop layout that starts inline, set `--trip-gutter: 1` on
`#trip-map` at the theme's wide breakpoint. Use relative positioning with
zero margins for the inline panel. When its lower edge enters the top
quarter of the viewport, the renderer adds `.trip-docked` and reserves the
inline height. Float the docked panel into the gutter with a negative
right margin and sticky positioning. The renderer refits the selection
when the canvas changes size. Leave the variable unset on narrow screens.

## Local operator and line artwork

Place an optional `<trip-id>.signs.json` next to the ZIP. The site serves the
artwork and credits, so regenerating the archive preserves the site's choices.
Keys under `operators` match the exact operator strings in the archive.
Keys under `lines` are stable line IDs.

```json
{
  "operators": {"Nankai": "/theme/marks/nankai.svg"},
  "lines": {"nankai-main": "/theme/marks/main.png"},
  "credits": "/theme/marks/credits.html"
}
```

Each field is optional. Use site-root paths with letters, digits, hyphens
or underscores in directory and file names. Supported image extensions
are svg, png and webp. The HTML credits link appears on the map. Confirm
reuse terms and record the authors, sources and licences there.
