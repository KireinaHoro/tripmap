# Cartographic direction and source rights

Tripmap takes inspiration from the way SBB's Trafimage maps make public
transport easy to follow. A reader should be able to pick out a journey at
article-column width and understand where a change of train happened.
A quiet background, legible station names and a clear distinction between
network and journey serve that purpose.

## Independent design

Design the visual system from the needs of the article, geography and local
writing systems. For example, parallel lines around Osaka Bay need room for
operator-specific stations and Japanese labels. At regional scale, the
coastline and major interchanges can orient the reader. At street scale,
entrances and walking connections become more useful.

The [Swiss Federal Institute of Intellectual Property](https://www.ige.ch/en/protecting-your-ip/copyright/the-basics)
distinguishes ideas from their expression. The [Swiss Copyright Act, arts. 2–3](https://www.fedlex.admin.ch/eli/cc/1993/1798_1798_1798/en)
covers maps with individual character and derivative works. Even familiar
symbols and colours can form a distinctive composition. Writing fresh code
alone does not settle whether a visual design reproduces that composition.

Choose palettes, line widths, symbols, label priorities and zoom transitions
independently. Test decisions against actual routes and legibility. Avoid
tracing screenshots, matching SBB's layer rules parameter by parameter,
or copying its styles, sprites, fonts, logos or tiles. Acknowledging the
inspiration is appropriate and confers no licence or endorsement.

The [SBB Flutter client](https://github.com/SchweizerischeBundesbahnen/journey-maps-client-flutter)
is MIT-licensed. Its styler requests a separate hosted style. The
[SBB API catalogue](https://developer.sbb.ch/apis?category=customer_information)
lists Journey-Maps-Tiles for internal SBB applications. The client licence
does not establish permission to redistribute those resources. Treat a
public personal blog as publication when checking rights.

## Current rendering and data provenance

MapLibre GL JS renders the [optional vector style](integration.md#optional-vector-basemap)
or a muted raster background. Separate GeoJSON layers draw walking tracks,
rides and stations. Walks keep the same red dashed stroke at every selection
level. Unselected paths fade into the background.

Line names, pictograms and clickable places remain HTML overlays. When
the map settles in All, Tripmap checks pins and captions against MapLibre’s
rendered place, lake and coastal names. A pin can move aside with a leader line
or hide if no position fits. The itinerary retains every visit.

At startup Tripmap separates station names within 300 metres of matching
trip stops from the other names in `station-names`. A final 駅 is optional.
As each journey label appears or disappears, MapLibre feature state changes
the matching text opacity in the same placement pass, including during
camera flights. Raster tiles have no separate label layer.

Tripmap draws supplied paths and station points independently. Missing geometry
stays missing. Station positions can frame a journey without suggesting an
alignment between them. Background rails describe the general network.
The offline graph determines the actual highlighted trip paths.

- Retain the MapLibre runtime licence, visible
  [OpenStreetMap attribution](https://www.openstreetmap.org/copyright)
  and compliance with the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
  Follow the [vector tile policy](https://operations.osmfoundation.org/policies/vector/)
  when using OSM’s Shortbread endpoint. Fetch only visible tiles, retain the
  browser referrer and respect HTTP cache headers. Do not prefetch or archive
  either hosted tile source.
- Record dataset, version, reference and attribution for public route shapes.
  Check permissions for modifications and redistribution separately for
  data, imagery, fonts and icons.
- Use the [offline rail graph](integration.md#japan-railway-provider)
  to reconstruct tracks. Keep through rides continuous across operator
  boundaries and retain a separate colour for each line.
