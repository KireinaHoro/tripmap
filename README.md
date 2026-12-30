# Tripmap

Tripmap links a travel article to an interactive map. Readers can follow
the route as they scroll or explore a day or journey using the map picker.
The Python-Markdown extension validates a public trip archive and writes
the data and browser assets alongside a static site.

- [Install and integrate with Pelican](docs/integration.md)
- [Write an article and select routes](docs/articles.md)
- [Prepare or revise a trip with ChatGPT](docs/chatgpt.md)
- [Public archive format v2](docs/archive-v2.md)
- [Cartography, design rationale and source rights](docs/cartography.md)

Run `nix flake check` to build the Python package and check the documented
examples and JavaScript syntax. Use `nix develop` for an interactive shell
and `python -m unittest discover -s tests` for the Python tests.

The repository includes [Leaflet 1.9.4](tripmap/static/leaflet/LICENSE).
Trip archives, site-specific layouts and credits belong to the consuming site.
