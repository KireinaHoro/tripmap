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
