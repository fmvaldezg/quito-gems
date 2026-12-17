# Quito Gems

A web map that ranks Quito's 32 urban parishes (*parroquias urbanas*) by how well they match what a person cares about. The user sets how much each "gem" matters (parks, bike lanes, Metro and so on). The app returns a ranked list and a colored map, and explains each score. A second mode shows the same match on a grid of small hexagons, because parishes are large and uneven inside.

Inspired by GoodNeighbors, a Philadelphia hackathon app: https://goodneighbors.hdblabs.com/map/ (its database is offline, so the map there is empty).

## Current state

- `prototype/quito-gems.html` is a working single-file version and the reference for behavior, formulas and look. Read it before changing scoring or data loading.
- Milestone 1 (port the prototype) is done. It matches the reference result. The OpenStreetMap gems and the "Culture" preset are left out until Milestone 3, because the prototype queried Overpass on page load.
- Milestone 2 (hexagon mode) is built and waiting for the user's review of the starting values. A temporary tuning panel (left side, hexagon mode only) changes the 50-resident cutoff, the 1600 m Metro distance and the top-10% share live. Remove it once the values are settled.

## Stack

- Vite + TypeScript, no UI framework unless the user asks for one
- MapLibre GL JS 5.x, at least 5.24.2 (the prototype uses 5.24.0, which has a critical XSS advisory, GHSA-jrc7-96c5-q579)
- Background map: OpenFreeMap, `https://tiles.openfreemap.org/styles/positron`, no API key
- `h3-js` 4.x for the hexagon grid
- Vitest 4.x for unit tests (Vitest 5 needs Node 22; the development machine has Node 20.20)
- Static hosting (GitHub Pages or Cloudflare Pages). No backend and no database: the original app died because its database went away.

## Target structure

```
prototype/quito-gems.html   reference only, do not edit
src/config.ts               data URLs, gem definitions, presets
src/data/                   fetching, response checks, local cache
src/geo.ts                  distance, point in polygon, line splitting
src/measure.ts              raw data -> numbers per parish (pure functions)
src/hex.ts                  hexagon grid and its measures (pure functions)
src/score.ts                numbers + weights -> ranking (pure functions)
src/map.ts                  MapLibre setup and layers
src/ui/                     sliders, ranking, parish detail
src/ui/text.ts              all interface text (for a future Spanish version)
src/main.ts                 state, loading and events
scripts/                    one-off data preparation and the reference check
public/data/                prepared OpenStreetMap files
tests/
```

Keep `measure.ts`, `hex.ts` and `score.ts` free of DOM, map and network code so they can be tested alone.

## Commands

Keep this list accurate:

- `npm run dev`: local server
- `npm run build`: type check and production build
- `npm test`: unit tests (small invented fixtures, no network)
- `npm run check:reference`: ranks the real city data and compares it with the reference result below, then prints a hexagon summary (grid size, residents, build time, top areas). It saves the five layers to `.cache/city/` (gitignored) and reuses them; `REFRESH=1 npm run check:reference` fetches them again. `scripts/` is not type checked by the build, because `@types/node` is not installed.

## Data sources

### City of Quito map server (live, no sign-in)

Base: `https://geoquito.quito.gob.ec/server/rest/services/`

Browsers can read it directly from other sites (CORS works). Add this to a layer path to get GeoJSON:

`/query?where=1%3D1&outFields=FIELDS&f=geojson&outSR=4326&geometryPrecision=5`

| Data | Layer path | Fields used | Expected rows |
|---|---|---|---|
| Urban parishes | `Hosted/mb_poblacion_por_parroquia_urr_v2_082026_WFL1/FeatureServer/0` | `dpa_despar` (name), `pob_t` (residents), `superf_ha` | 32 |
| Parks | `Hosted/cobertura_verde_parque_a_2025/FeatureServer/0` | `nombre`, `tipo`, `area_ha`, `m2_arbolado`, `estado_dato`, `parroquia` | 1,819 |
| Bike lanes | `Hosted/Ciclov%C3%ADas/FeatureServer/15` | `est_actual`, `vias`, `tipologia` | 295 |
| Metro entrances | `Hosted/bocas_metro_p_2025/FeatureServer/0` | `fid` (no names) | 57 |

Row counts were checked on 2026-12-16. Layer names contain dates, so the city may replace them.

Population by census sector, used for hexagon mode: `web_reference_dmot/dimension_socioeconomica/MapServer/0`, field `pobT`. The layer has 7,221 sectors over the whole district. The app asks only for sectors intersecting the envelope `-78.62,-0.37,-78.43,-0.04` (the urban parishes plus a margin): 5,892 rows, 3 pages, about 2.5 MB. It is loaded after parish mode is on screen.

Known quirks:

- **Bike lanes:** keep only `est_actual === 'EXISTENTE'` (231 rows, 173.5 km). The other 64 are marked as not existing, not viable or not accessible. The survey is from 2023.
- **Bike lanes outside the city:** about 113 km of the 173.5 km fall inside the 32 urban parishes. The rest is in the valleys.
- **Metro:** 2 of the 57 entrances have null geometry. Skip them.
- **Parks:** join to parishes by name, using the `parroquia` field. Names differ in case and accents, so compare them uppercase with accents removed. Parks in rural parishes are expected to have no match.
- **Tree cover:** use only parks where `estado_dato === 'Con dato'`, in both the numerator and the denominator.
- **Unnamed parks:** only about a third of parks have a `nombre`.
- **Row limit:** layers return at most 2,000 rows per request. Use `resultOffset` to page through bigger ones. The hosted layers support pagination and order by `objectid`; `src/data/fetch.ts` pages when the response has `exceededTransferLimit`.
- **Errors:** the server can return HTTP 200 with an `error` object in the JSON. Check for it.

### Tested layers not used yet

All under `web_reference_dmot/`:

| Data | Layer path | Notes |
|---|---|---|
| Heritage buildings | `patrimonio/MapServer/0` | 21,950 polygons. Do not load them all in the browser. Prepare counts per parish in a script |
| Protected ravines (*quebradas vivas*) | `plan_de_uso_y_gestion_del_suelo_2024/MapServer/14` | 685 polygons, `superf_ha` |
| Green corridors | `plan_de_uso_y_gestion_del_suelo_2024/MapServer/13` | 63 lines. From a land-use plan, so some may not be built |
| Metro stations | `plan_de_uso_y_gestion_del_suelo_2024/MapServer/46` | 15 points |
| Municipal schools | `establecimientos_educativos/MapServer/2` and `/3` | 20 schools, 14 early education centers |

### OpenStreetMap (markets, libraries, museums and arts, playgrounds, community gardens)

- Do not query Overpass when the page loads. The main server discourages use by apps, and the community server the prototype uses (`overpass.private.coffee`) was failing on 2026-12-16.
- Export once, save it as `public/data/osm-places.geojson`, and record the export date.
- Area to query (south, west, north, east): `-0.40,-78.62,-0.04,-78.38`
- Tags: `amenity=marketplace|library|public_bookcase|theatre|arts_centre`, `tourism=museum`, `leisure=playground`, `leisure=garden` with `garden:type=community`, `landuse=allotments`
- Also export `place=neighbourhood|suburb|quarter` points. They give hexagons a readable name, since there are no barrio boundaries.
- Hide a category with fewer than 10 places. The real counts are not known yet.
- Show "© OpenStreetMap contributors" (ODbL license).

### Missing data

- **QuitoBici bike share:** 25 stations since 2026-07-30. Names are at https://quitoinforma.quito.gob.ec/2026/07/30/como-usar-quitobici-conozca-el-paso-a-paso-para-usar-la-bicicleta-publica/ but coordinates are not. No public feed was found.
- **Organic markets, school gardens, markets and fairs:** listed at http://geoportal.quito.gob.ec/smiq/Descargas.html, which returned 403 when tested. The user may be able to download them by hand.
- **Barrio boundaries:** no usable file found.
- **Fruit trees:** no inventory found. Tree cover in parks is used instead.

Never invent or guess coordinates, counts or station locations. If data is missing, leave the gem out and say so.

## Scoring: parish mode

1. Measure each gem per parish:

| Gem | By area (default) | By residents |
|---|---|---|
| Park space | % of the parish that is park | m² of park per resident |
| Number of parks | parks per km² | parks per 10,000 residents |
| Leafy parks | % of park land under trees | same |
| Bike lanes | km per km² | km per 10,000 residents |
| Metro on foot | % of the parish within 800 m of an entrance | same |
| Places from OpenStreetMap | count per km² | count per 10,000 residents |

2. Turn each measure into 0 to 100 points: the share of the other 31 parishes this one beats, with ties counting half. A value of 0 always gets 0 points.
3. Final score: average of the points, weighted by the sliders (0 Off, 1 A little, 2 Somewhat, 3 Important, 4 Essential). If every slider is 0, show a message instead of a ranking.

Do not rank on raw counts, because large parishes would always win.

Method details:

- Split bike lanes into pieces of 30 m or less and assign each piece by its midpoint.
- Estimate Metro coverage by sampling a 60 x 60 grid over each parish's bounding box and keeping the points inside the parish. Distance is a straight line.

### Reference result

With the five city gems weighted equally, by area, on 2026-12-16 data:

1. La Magdalena 86
2. San Bartolo 83
3. Iñaquito 76
4. Centro Histórico 74
5. Solanda 73

El Condado was last with 6. If a refactor changes these numbers, find out why before continuing. A change in the city's data is a valid reason; an unexplained change is a bug.

## Scoring: hexagon mode

Built in `src/hex.ts`, run in a Web Worker (`src/hex.worker.ts`). Treat the numbers marked "starting value" as things to tune on the real map; they are in `DEFAULT_TUNING` in `src/config.ts`.

Results on 2026-12-16 data: 2,917 hexagons, 1,761 with at least 50 residents. 1,742,908 residents placed in hexagons, against 1,776,364 in the parish layer. Building the model takes about 3 s in Node; moving a slider about 10 ms. With equal weights the top 10% forms only 6 areas, so the share may need raising.

**Grid:** H3 resolution 9. That gives about 2,900 hexagons over the 32 urban parishes, each about 0.12 km² and 400 m across. For comparison, resolution 8 gives about 420 (0.84 km² each, too coarse) and resolution 10 about 20,400 (too fine for this data). Keep the resolution in one constant.

**Do not count gems inside each hexagon.** Cells are so small that most would contain nothing, and a park across the street would not count. Measure what is within 800 m of the hexagon's center instead:

| Gem | Measure |
|---|---|
| Park space | hectares of park within 800 m |
| Number of parks | parks with any part within 800 m |
| Leafy parks | % of that park land under trees |
| Bike lanes | km of existing lane within 800 m |
| Metro on foot | distance to the nearest entrance, scored as `max(0, 1600 - meters)` (1600 is a starting value) |
| Places from OpenStreetMap | count within 800 m |

Then use the same points and weighting as parish mode, comparing hexagons with each other.

- **Use park shapes, not the `parroquia` name.** Cover each park with resolution 11 cells, share its `area_ha` equally among them, and add up the cells within 800 m. A park too small to contain a cell center gets one cell at its center.
- **Do not stop at the parish border or the urban limit.** A gem just across the line is still walkable, so include parks and lanes from rural parishes.
- **Leave out hexagons where almost nobody lives.** Otherwise forest and mountain slopes to the west will rank near the top for parks. Spread each census sector's `pobT` over the resolution 11 cells inside it, add up per hexagon, and draw those under 50 residents (starting value) in gray with no score. Exclude them from the comparison too.
- **Hide the "by area / by residents" switch.** It does not apply here.
- **A hexagon score and a parish score are not comparable.** Never show them in the same list or average one into the other.
- Compute the measures once after loading, in a Web Worker if it blocks the page. Moving a slider must only redo the weighting.

**Interface**

- A two-way switch above the map: Parishes / Hexagons. Keep the slider settings when switching.
- Do not list 2,900 hexagons. Join neighboring hexagons in the top 10% into areas, then list the best 10 areas by average score.
- Name an area by its nearest OpenStreetMap neighborhood and its parish, for example "near X, Iñaquito". Use the parish alone if there is no name nearby.
- Keep thin parish outlines over the hexagons. Clicking a hexagon shows the same breakdown as a parish, with real values and units.
- In a parish's detail panel, offer "See the best spots inside", which opens hexagon mode zoomed to it.
- State in the interface that distances are straight lines. Quito's slopes and ravines can make the real walk much longer.

**Tests:** no hexagon without a score appears in the list; a park just outside a parish still counts; a hexagon with no gems nearby scores 0; total population over all hexagons is close to the sum of the census sectors inside the grid.

## Decisions already made

- **Two modes, parishes and hexagons.** Parishes give names people recognize; hexagons show where inside them the gems are.
- **Use the city's parish boundaries, not OpenStreetMap's.** They agree on only 89% of the land, with big gaps in San Juan, La Libertad, Belisario Quevedo and La Concepción. Population comes in the same city layer.
- **Urban parishes only** for now. The 33 rural ones are in the same service, at `FeatureServer/1`.
- **A score compares parishes with each other. It is not a grade.** Keep that clear in the interface.

## Rules

- **No property records.** The city's *Catastro* and *predio* layers include owners' names. Do not query, store or show them.
- **License not confirmed.** The city layers checked state no license. Do not commit copies of city data to a public repository or launch publicly until the user confirms the terms with the *Secretaría de Hábitat y Ordenamiento Territorial*. Small invented fixtures are fine for tests.
- **Read politely.** Make only the requests needed, cache responses, and do not bulk-download the city server.
- **Treat outside data as text.** Escape names before putting them in HTML.
- **Fail gracefully.** If the city server is down, use the last cached copy and show its date. If one optional source fails, the rest must still work.
- **Credit sources on the map:** Municipio de Quito, OpenStreetMap contributors, OpenFreeMap.

## Interface

- Desktop: sliders on the left, map in the middle, ranking on the right. Phone: map, then sliders, then ranking, with no sideways scrolling at 360 px.
- Clicking a parish, on the map or in the list, opens the reasons for its score: points, real value and unit for each gem.
- Sliders work by keyboard and have labels. Do not rely on color alone.
- Interface text is in English for now. Keep it in one place so Spanish can be added.
- Keep Spanish names and accents as they are (Iñaquito, Puengasí, Guamaní).

## Roadmap

1. **Port the prototype.** Set up the project, split the prototype into the structure above, and test `geo.ts`, `measure.ts` and `score.ts`. Done when the app matches the reference result and the build and tests pass.
2. **Add hexagon mode** with the five city gems. Done when both modes work from the same sliders, the tests above pass, and the user has reviewed the starting values on the real map.
3. **Add OpenStreetMap places** and neighborhood names from a saved export. Until then, name areas by parish only.
4. **Add new gems:** heritage buildings and ravines are proposed. Confirm with the user first.
5. **Add QuitoBici and the geoportal layers** once the user supplies the files or coordinates.
6. **Spanish version and public launch**, after the license question is settled.

## Working agreements

- Work on one milestone at a time and propose a short plan before a large change.
- Before calling something done, run the tests and the build, then check the page in a browser at desktop and phone widths.
- Ask before adding a dependency, changing the scoring method or adding a backend.
- When you learn something new about a data source, update this file.
