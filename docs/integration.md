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
are trusted HTML for Leaflet attribution. Supply these from site configuration
and keep untrusted text out of this field.

Include these tags in the article template's head. The generated URLs assume
the site is served from the domain root.

```html
{% if article.trip %}
<link rel="stylesheet" href="/trips/assets/leaflet/leaflet.css">
<link rel="stylesheet" href="/trips/assets/tripmap.css">
<script defer src="/trips/assets/leaflet/leaflet.js"></script>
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

## Japan railway provider

The optional MLIT provider builds a new archive before Markdown conversion.
The source ZIP stays unchanged. Nix fetches the nationwide
[MLIT N02-24 railway dataset](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2024.html)
by hash and shares its index across trips. The resolver itself runs offline.

```nix
tripmap.lib.mkTrip {
  inherit system;
  id = "kansai-2026";
  archive = ./tripmap-data/kansai-2026.trip.zip;
  overrides = ./tripmap-data/kansai-2026.mlit.json;
  strict = true;
}
```

Pass the resulting directory to the extension or merge its ZIP into the
site's input directory. Credit MLIT, link the dataset and
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and describe
how you derived station centres and route paths in the site credits.

For local inspection in the Tripmap development shell, run the following
from the Tripmap checkout. Replace the example input directory as needed.

```sh
index=$(nix build .#mlit-index --no-link --print-out-paths)
python -m tripmap.mlit resolve "$index" /path/to/kansai-2026.trip.zip /tmp/resolved
```

The optional `--overrides FILE` accepts a JSON object. Station values are
MLIT N02_005c strings including leading zeros. Line values list allowed
N02_003 infrastructure names for a service under its existing operator.

```json
{
  "stations": {"himeji": "006509"},
  "lines": {"jr-kobe": ["山陽線", "東海道線"]}
}
```

Station matching uses normalised Japanese names, operator and line aliases.
Multiple platforms in one N02_005g group share a marker, by default on
the first matching service. A station override selects a marker or
disambiguates groups. Routing still uses the appropriate line's platform.
The graph splits station sections at their length midpoints, rounds
coordinates to nine decimal places and joins section endpoints to matching vertices, including those inside
other sections. Two crossing interiors alone do not form a junction. It
chooses the shortest undirected path through the supplied anchors within
the allowed lines. Put additional anchors in the archive to constrain
branches. This reconstruction cannot prove a train's stopping pattern,
directional restrictions, historical timetable or exact track.

Inspect `<id>.report.json` for station codes, generated route lengths in
metres and unresolved IDs. Missing connections stay empty. With `--strict`
or `strict = true`, unresolved railway references fail the build. Bus and
walking legs are outside this check. Existing archive points and shapes
take precedence. Review routes after changing the archive or dataset year.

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
