# Quito Gems

A web map that ranks Quito's 32 urban parishes (*parroquias urbanas*) by how well they match what a person cares about. The user sets how much each "gem" matters (parks, bike lanes, Metro and so on). The app returns a ranked list and a colored map, and explains each score. A second mode shows the same match on a grid of small hexagons, because parishes are large and uneven inside.

Inspired by GoodNeighbors, a Philadelphia hackathon app: https://goodneighbors.hdblabs.com/map/ (its database is offline, so the map there is empty).

## Current state

- `prototype/quito-gems.html` is a working single-file version and the reference for behavior, formulas and look. Read it before changing scoring or data loading.
- Milestone 1 (port the prototype) is done. It matches the reference result.
- Milestone 3 (OpenStreetMap places) is done (2026-12-17): the prototype's four place gems (markets, libraries, museums and arts, playgrounds) and its "Culture" preset, from a saved export. Community gardens were left out by the user's choice: OSM's are unreliable. The user will add more gems as they find sources; see "Adding a gem".
- Milestone 2 (hexagon mode) is done (2026-12-17). The user settled its values on the real map: hexagon and barrio cutoffs 50 residents, Metro full distance 800 m, top share 10% with areas kept inside one parish. They are `TUNING` in `src/config.ts`; the temporary tuning panel is removed.
- Barrio mode (added 2026-12-17, between Milestones 2 and 3) is built from the city's 2016 barrio shapefile and reviewed by the user. See "Scoring: barrio mode".
- Residents in barrio and hexagon modes are spread over census buildings that may be homes (2026-12-17). See "INEC 2022 census cartography".

## Stack

- Vite + TypeScript, no UI framework unless the user asks for one
- MapLibre GL JS 5.x, at least 5.24.2 (the prototype uses 5.24.0, which has a critical XSS advisory, GHSA-jrc7-96c5-q579)
- Background map: OpenFreeMap, `https://tiles.openfreemap.org/styles/positron`, no API key
- `h3-js` 4.x for the hexagon grid
- Gem icons from Pinhead (https://pinhead.ink, v16.26.0, CC0, no credit required), copied as SVG paths into `src/icons.ts`: no package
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
src/barrio.ts               barrio names, measures and ranking (pure functions)
src/model.ts                builds hexagons and barrios together, in the worker (pure functions)
src/score.ts                numbers + weights -> ranking (pure functions)
src/icons.ts                one Pinhead icon path per gem
src/map.ts                  MapLibre setup and layers
src/ui/                     sliders, ranking, parish detail
src/ui/text.ts              all interface text in English, and the current language (TEXT)
src/ui/text.es.ts           the same text in Spanish
src/main.ts                 state, loading and events
scripts/                    one-off data preparation and the reference check
public/data/                prepared data files, committed (barrios, homes, OpenStreetMap places)
tests/
```

Keep `measure.ts`, `hex.ts`, `barrio.ts`, `model.ts` and `score.ts` free of DOM, map and network code so they can be tested alone.

## Commands

Keep this list accurate:

- `npm run dev`: local server
- `npm run build`: type check and production build
- `npm test`: unit tests (small invented fixtures, no network)
- `npm run check:reference`: ranks the real city data and compares it with the reference result below, then prints a hexagon summary (grid size, residents, build time, top areas) and, if `public/data/barrios.geojson` exists, a barrio summary. If `public/data/homes.json` exists, it spreads residents over homes, as the app does, and compares that with spreading evenly. It saves the five layers to `.cache/city/` (gitignored) and reuses them; `REFRESH=1 npm run check:reference` fetches them again. `scripts/` is not type checked by the build, because `@types/node` is not installed.
- **Deploy:** `.github/workflows/deploy.yml` runs `npm ci`, `npm test` and `npm run build` on every push to `main` (or by hand from the Actions tab) and publishes `dist/` to GitHub Pages, at https://fmvaldezg.github.io/quito-gems/. It needs Settings → Pages → Source: "GitHub Actions". It does not run the reference check, which needs the city server. CI uses Node 22.
- `node scripts/prepare-osm.mjs /path/to/ecuador-latest.osm.pbf`: writes `public/data/osm-places.geojson` (committed) and prints counts. Needs `osmium` (Homebrew `osmium-tool`). Get the extract with `curl -LO https://download.geofabrik.de/south-america/ecuador-latest.osm.pbf` (126 MB).
- `scripts/prepare-barrios.sh /path/to/Barrio_Sector.shp`: writes `public/data/barrios.geojson`. Needs GDAL (`ogr2ogr`, installed with Homebrew) and `.cache/city/parishes.json`, so run `npm run check:reference` once first.
- `node scripts/prepare-homes.mjs /path/to/BNCPV22.gpkg`: writes `public/data/homes.json` (committed) from INEC's 2022 census cartography and prints counts. Needs GDAL. The file is in the user's `pop-change-ec` project (see "INEC 2022 census cartography").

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
| Street greenery (Green View Index) | `Hosted/GVI/FeatureServer/0` | `greenview` | 17,064 |
| Protected ravines (*quebradas vivas*) | `web_reference_dmot/plan_de_uso_y_gestion_del_suelo_2024/MapServer/14` | `superf_ha` | 530 in the envelope below (685 in the district) |

Row counts were checked on 2026-12-16 (ravines 2026-12-17). Layer names contain dates, so the city may replace them.

**Street greenery (the "Leafy streets" gem, 2026-12-17).** Layer name `GVI_TREEPEDIA_MIT`, no description or license on the layer; Treepedia's own terms are under Rules (Licenses). Fields `fid`, `fid_1`, `pntnum`, `panoid`, `panodate` (14,038 from 2014, 3,026 from 2015), `greenview` (% of the photo that is green, 0.01 to 57.7, mean 12.4, no nulls). 9 pages, about 2.3 MB; 252 points lie outside the urban parishes. It is a `late` source: loaded with the census after parish mode is on screen, so its slider appears a few seconds later; barrio and hexagon modes wait for it. Coverage is partial: Guamaní, Turubamba and La Ecuatoriana have no points; Quitumbe 5, Chillogallo 24, El Condado 27, La Mena 126; the rest 180 to 1,164. Parish averages run from 9.6% (Jipijapa) to 18.6% (La Libertad).

**Protected ravines (the "Green ravines" gem, 2026-12-17).** 685 polygons, `superf_ha`; all `descripcio` "Protección de quebradas". 530 meet the envelope `-78.62,-0.37,-78.43,-0.04` (2.2 MB as GeoJSON; 759 KB, 189 KB gzipped, with `maxAllowableOffset=0.00005`, about 5 m). 2,749 ha inside the urban parishes (349 polygons), from 62% of Itchimbía and 28% of Puengasí to none in Kennedy. Only 88 ha overlap city parks. A land-use designation: it says nothing about access, and many are steep. The app asks only for ravines meeting the envelope, simplified with `maxAllowableOffset=0.00005`, with the other city layers. Parish mode estimates each parish's ravine area like Metro coverage, from the 60 x 60 sample grid (2,726 ha in all against 2,749 measured exactly with GDAL; Itchimbía 61.6% against 61.8%). Ravines have no parish field.

Population by census sector, used for hexagon mode: `web_reference_dmot/dimension_socioeconomica/MapServer/0`, field `pobT`. The layer has 7,221 sectors over the whole district. The app asks only for sectors intersecting the envelope `-78.62,-0.37,-78.43,-0.04` (the urban parishes plus a margin): 5,892 rows, 3 pages, about 2.5 MB. It is loaded after parish mode is on screen.

**Census year and finer population (checked 2026-12-17).** The sector layer is the 2022 census: it has the same 7,221 sectors and total (2,679,244 residents) as the city's 2022 census layers in `web_service/` (for example `d_dp_densidad_poblacional_2022/MapServer/16`). The city server has no population by block (*manzana*): searched every folder by service name, without opening the cadastre services. The 2022 services also offer `pobT` on H3 grids (layer 13 resolution 8, layer 14 resolution 9; 6,265 resolution 9 cells in the envelope above). Do not use that grid: it seems to put each sector's whole population in the one hexagon at its middle. 3,884 of its 3,890 empty cells, and 758 of the 2,375 others, match that exactly, and it agrees with our even spread only loosely (correlation 0.83). It places no fewer residents on park land than our spread does.

INEC publishes the 2022 census microdata at block level (CSV, SPSS, REDATAM): each record carries a block code (`I06`), so residents can be counted per block. It masks the block code (`888`) for 20,221 people nationally to prevent re-identification (INEC, *Guía de uso de base de datos CPV 2022*, https://www.ecuadorencifras.gob.ec/documentos/web-inec/bd-censo/5.GUIA_BASE_CPV_2022_v6.pdf). Block outlines are said to be on INEC's geoportal (download by WFS), but this is unconfirmed: censoecuador.gob.ec returns 403 to automated requests, so the data and geography pages could not be read. Using it would need the user to download the files by hand. INEC data may be reproduced with attribution (see Rules).

**INEC 2022 census cartography (the user has it, 2026-12-17).** `BNCPV22.gpkg` (*Marco Geoestadístico 2023*, 6 GB, EPSG:32717), kept in the user's `pop-change-ec` project under `data/MARCO_GEOESTADISTICO_2023/`, outside this repo. Read it with GDAL; extracting the envelope above takes seconds.
- `man_a`: block (*manzana*) outlines, field `man`; 22,794 in the envelope (mostly `anio` 2020). No population.
- `edif_p`: census building points; 583,731 in the envelope, 22,760 blocks. Field `man` is the block (its first 12 digits are the sector); 11,461 have no block (localities). `cod_otros`/`otros` mark non-homes: `LOTE VACIO` 37,376, `PARQUE` 3,699, `CAMPO DEPORTIVO` 3,635, `EDIFICIO IMPORTANTE` 2,541, `CASA COMUNAL` 2,271, `EDIFICIO EDUCACIONAL` 1,774, `TEMPLO RELIGIOSO` 1,470 and smaller groups; 529,787 have neither. A point is a building, not a dwelling: a tower counts once.
- **Used for homes (2026-12-17, user's choice).** `scripts/prepare-homes.mjs` counts the `edif_p` points that may be homes per resolution 11 cell, over the census sectors' extent (`-78.69,-0.38,-78.40,0.05`): 672,056 buildings, 609,459 homes in 127,402 cells. Left out: `otros` set (`LOTE VACIO` 44,621) or `cod_otros` in `NOT_HOME` (sports fields 4,139, parks 4,134, `EDIFICIO IMPORTANTE` 2,699, which are mostly shops, banks, police posts and offices, community halls 2,692, schools 1,980, churches 1,670, health 395, petrol stations 107, squares 96, cemeteries 64). `EDIFICIO DE REFERENCIA` has no name or use and stays. Output `public/data/homes.json`: 725 KB, 180 KB gzipped, cells grouped by resolution 9 parent as `[child position, homes, ...]`. Credit: "INEC, 2022 census cartography" in "How the score works".
- Population by block is not in it. INEC's block-level person table (*BDD CPV 2022 nivel manzana/localidad*) would give that; the `pop-change-ec` project has its dictionary (`DICCIONARIO_BDD_MANLOC.xlsx`) but not the data. `pop-change-ec/build/geo/manzanas_2010.parquet` holds 2010 block outlines only (201,546, no population).

Known quirks:

- **Bike lanes:** keep only `est_actual === 'EXISTENTE'` (231 rows, 173.5 km). The other 64 are marked as not existing, not viable or not accessible. The survey is from 2023.
- **Bike lanes outside the city:** about 113 km of the 173.5 km fall inside the 32 urban parishes. The rest is in the valleys.
- **Metro:** 2 of the 57 entrances have null geometry. Skip them.
- **Parks:** join to parishes by name, using the `parroquia` field. Names differ in case and accents, so compare them uppercase with accents removed. Parks in rural parishes are expected to have no match.
- **Tree cover:** use only parks where `estado_dato === 'Con dato'`, in both the numerator and the denominator.
- **Unnamed parks:** only about a third of parks have a `nombre`.
- **Row limit:** layers return at most 2,000 rows per request. Use `resultOffset` to page through bigger ones. The hosted layers support pagination and order by `objectid`; `src/data/fetch.ts` pages when the response has `exceededTransferLimit`. A source with `parallelPages` (street photos only) counts its rows after the first page (`returnCountOnly`), then fetches the rest three pages at a time, ordered by `orderByFields` so pages cannot overlap; it throws if the pages do not add up to the count. That cut the 9 street photo pages from about 11 s to about 3 s.
- **Errors:** the server can return HTTP 200 with an `error` object in the JSON. Check for it.

### Barrio boundaries (file from the user, not on the map server)

The user supplied `Barrio_Sector.shp` (2026-12-16). It came from the city geoportal: its metadata path is `\\Geoportal\Barrio_Sector`, created 2017, DBF last updated 2016-09-19. The map server has no barrio layer (searched `Hosted` and the `web_reference_*` folders), so the app serves a prepared copy, `public/data/barrios.geojson` (517 barrios, 1.1 MB, 260 KB gzipped). Keep the original shapefile outside the repo.

- **Coverage:** 1,269 barrios over the whole district. 517 lie mostly inside the 32 urban parishes. Together they cover 34,897 of the parishes' 34,908 ha, with no overlaps. 514 sit at least 90% inside one parish; 3 are split. The script keeps those over half inside, and tags each with the parish holding most of it (`parroquia`).
- **Projection:** a local transverse Mercator ("WGS84TMQ", central meridian -78.5, scale 1.0004584), in metres. The script converts to WGS84.
- **Fields:** `NOMBRE`, `BARRIO_ID` (8 digits; the first 2 are the administrative zone, 01 to 11), `Lat_y`, `Long_x`. No population.
- **Names:** uppercase ASCII without accents ("PUENGASI"), so accents cannot be restored. 292 names use abbreviations ("STA.ROSA", "S.JOSE"); they are left as they are because "S." can mean San, Santa or Santo. 101 are "SIN NOMBRE n" (28 in the urban parishes), shown as "Unnamed barrio". 21 names repeat. 11 of them are in different parishes, which the list shows next to each name. The other 10 are pairs inside one parish, and so inside one zone too, since the ID nests parish within zone. The zone cannot tell those pairs apart.
- **Encoding:** the DBF stores Ñ as byte 0xAD (one name, "IÑAQUITO ALTO"), which GDAL reads as a soft hyphen. The script puts the Ñ back.
- **Geometry:** barrio 01030012 has a self-intersecting ring; the script repairs it. Do not add `-lco RFC7946=YES` to the export: it turns that barrio into a GeometryCollection.
- **Size:** 1.6 ha to 3,962 ha, 67 ha on average (about 5 hexagons). 19 are over 200 ha, mostly the western slopes.
- **Age:** 2016. Some barrios may have changed. The interface says so.

### Tested layers not used yet

All under `web_reference_dmot/`:

| Data | Layer path | Notes |
|---|---|---|
| Heritage buildings | `patrimonio/MapServer/0` | 21,950 polygons. Declined as a gem by the user (2026-12-17) |
| Green corridors | `plan_de_uso_y_gestion_del_suelo_2024/MapServer/13` | 63 lines. From a land-use plan, so some may not be built |
| Metro stations | `plan_de_uso_y_gestion_del_suelo_2024/MapServer/46` | 15 points |
| Municipal schools | `establecimientos_educativos/MapServer/2` and `/3` | 20 schools, 14 early education centers |

### OpenStreetMap (markets, libraries, museums and arts, playgrounds)

- Do not query Overpass, neither from the page nor from scripts. The main server discourages use by apps and was at capacity on 2026-12-17; the prototype's community server (`overpass.private.coffee`) was failing on 2026-12-16, and `overpass.kumi.systems` failed too. `scripts/prepare-osm.mjs` reads a Geofabrik extract with `osmium` instead.
- Current export: OSM data of 2026-12-16, exported 2026-12-17. The file records both dates (`osm_data`, `exported`); the map credit shows the data date. Re-export when the data seems stale.
- Area (west, south, east, north): `-78.62,-0.40,-78.38,-0.04`.
- Rules, first match wins (`RULES` in the script): `market` = `amenity=marketplace`; `library` = `amenity=library|public_bookcase` (no bookcases exist yet); `culture` = `tourism=museum` or `amenity=theatre|arts_centre`; `play` = `leisure=playground`; `lookout` = `tourism=viewpoint`; `sport` = `leisure=pitch` except `sport=golf`.
- Cleaning: `access=private|no|customers` is dropped (50, nearly all sports fields; one playground for customers only), and so is anything tagged `construction` (2: a lookout, and a playground marked so since 2020). A sports field inside a school, university, college, kindergarten, military land or golf course (`GROUNDS`) is not open to the public and is dropped (215). Many schools are not mapped in OSM, so some school fields remain. A market point (not an area) is kept only without a `shop` tag and with a name matching *mercad* or *feria*, not *micro mercado*, *minimarket* or *supermercado* (15 shops dropped, such as "Tienda", "Viveres Angeles", a clothes shop). A point inside or within 150 m of an area of the same gem, or two places with the same name within 150 m, count once. Lookouts within 100 m of each other count once whatever their names (`MERGE_M`), keeping a named one: "Panecillo" and "Mirador Panecillo" are 35 m apart, and unnamed points cluster in Itchimbía and near the TelefériQo. Sports fields within 50 m count once, so the courts of one complex are one place (two full-size football pitches side by side, about 70 m apart, stay two). 362 duplicates dropped in all. Areas become a point at the middle of their outer ring.
- Export only points and areas (`--geometry-types=point,polygon`): otherwise `osmium export` writes each closed way twice, as a line and an area.
- Counts: 1,465 places in the box (file 214 KB, 26 KB gzipped); inside the urban parishes, markets 29, libraries 14, museums and arts 83, playgrounds 152, lookouts 37, sports fields 640. OSM has 1,781 pitches in the box: soccer 669, basketball 317, tennis 186, volleyball 107, no sport given 371.
- Lookouts are noisy: about half have no name, and a few are odd ("Edificio Ibis del Moral 2", a building in Jipijapa; "Logikard", outside the urban parishes). They are kept: OSM gives no reason to drop them.
- A place counts for the parish it is in (unlike parks, which use the city's `parroquia` field).
- Hide a category with fewer than 10 places inside the urban parishes (`MIN_PLACES`).
- Show "© OpenStreetMap contributors" (ODbL license). Done in the map credit and in "How the score works".
- `place=neighbourhood|suburb|quarter` points are not needed: barrios name the hexagon areas.

### Gem candidates checked on 2026-12-17 (from the Philadelphia GoodNeighbors list)

Counts are inside the 32 urban parishes unless marked. The OSM counts in this table count each closed way twice (as a line and as an area), so they are upper bounds; the four place gems' real counts are in the OpenStreetMap section above. OSM: Geofabrik Ecuador extract of 2026-12-16, counted with `osmium` (Overpass was at capacity). Overture: release 2026-12-16.0 places, 81,465 in the Quito box, almost all sourced from Meta (Facebook pages); categories are noisy, so use it only for checking.

| Philadelphia gem | Best Quito source | Count | Notes |
|---|---|---|---|
| Libraries | OSM `amenity=library` | 14 (in the app) | Overture has 35, including university libraries |
| Little free libraries | none | 0 | No OSM `public_bookcase`, no Overture category |
| Community fridges | none | 0 | |
| Fruit trees | none | 0 | 13,003 OSM tree nodes, only 6 with a species |
| Playgrounds | OSM `leisure=playground` | 153 (in the app) | City park `tipo` is a size class only (De cercanía 856, De bolsillo 447, Vecinal 265, De ciudad 225, Metropolitano 26) |
| Sports pitches | OSM `leisure=pitch` | 640 (in the app) | After dropping private fields and those in schools and similar grounds, and merging courts within 50 m |
| Rec centers | OSM `leisure=sports_centre` | 242 | Mixed with private gyms |
| Community centers | OSM `amenity=community_centre` | 63 | Only 9 are *Casa Somos*; the rest include gated housing complexes. No city list found |
| Bike share | none usable | | OSM has 20 "BiciQuito" points, probably the old system; QuitoBici (2026) has no public coordinates |
| Markets | OSM `amenity=marketplace` | 29 (in the app) | After removing duplicates and shops |
| Farmers markets / *bioferias* | none | | Overture `farmers_market` 36 (22 with confidence ≥ 0.7), unverified. Conquito runs the bioferias; no published list |
| Community gardens | none reliable | | OSM has 94 unnamed `garden:type=community` with odd tags. AGRUPAR (Conquito) reports about 1,500 gardens, no coordinates |
| Public pools | OSM, weak | 38 | Most OSM pools are private. Overture `swimming_pool` 69 includes private businesses |
| Murals | none | 5 | OSM `artwork_type=mural` |
| Museums, theaters, arts centers | OSM | 83 together (in the app) | Good coverage in the center |
| Historic markers | city `patrimonio` layer (21,950 buildings) or OSM `historic` | 171 OSM | |
| Public toilets | OSM, weak | 101 | Includes shops |
| Lookouts (*miradores*), Quito-specific | OSM `tourism=viewpoint` | 37 (in the app) | Panecillo, San Juan, Guápulo, Itchimbía. 42 before merging points within 100 m |
| Leafy streets, Quito-specific | city `Hosted/GVI/FeatureServer/0` | 17,064 points (in the app) | Green View Index (MIT Treepedia) from Street View photos of 2014-09 to 2015-08; field `greenview` 0–58, mean 12.4; covers lat -0.29 to -0.08 |

City server layers checked and not useful as gems: `Hosted/equipamientos_pugs2024` (2,359 zoning polygons, `tipo_des` "No aplica" for all), `Hosted/Cobertura_de_equipamientos` (coverage analysis by area), `web_reference_dmot/geositios` (24 tourist sites), PUGS 2024 layer 45 "Infraestructura comercial" (2 points), layer 61 (12 projected sports facilities).

**CIUQ geoportal (https://www.ciiu.ec/mapa), checked 2026-12-17.** Run by the Centro de Información Urbana de Quito of the Colegio de Arquitectos del Ecuador, Pichincha (CAE-P), through its Entidad Colaboradora de Proyectos. Contact: info@ciuq.ec, 02 243 3047, Núñez de Vela N35-204, Quito. The name is unrelated to CIIU business codes. It is a registration-gated layer viewer for the whole district, with views by zone, parish and barrio, and some layers are paid. Relevant layer names: "Mercados y Ferias Municipales", "Mercados, Abastos y Abarrotes", "Deportivo", "Espacios Culturales", "Culturales y Observación", "Teatro", "Museo", "Miradores", "Espacios de Coworking". No libraries, community centers, pools or urban agriculture seen. Sources are stated only generally ("fuentes públicas, investigaciones propias y aportes de nuestra red de colaboradores"), and layer dates are not shown. Its terms (`TerminosyCondiconesCIUQ.pdf`) allow use "sólo para su uso personal, no comercial" and "con fines estrictamente personales, privados y particulares", and require citing CIUQ. **Do not scrape it or put its data in the app.** Using it needs a written agreement with CIUQ; asking them which public sources their market and culture layers come from may lead to data we can use directly.

Business licenses (LUAE, coded by CIIU): not published as open data. The Instituto de Investigación's report "Informe Estrella 2023: Puntos de interés de equipamientos sociales y servicios" describes an internal `.GDB` of points of interest (212 business types, built by Bluearth S.A.S. from data mining and LUAE records). It could be requested from the city.

### Missing data

- **QuitoBici bike share:** 25 stations since 2026-07-30. Names are at https://quitoinforma.quito.gob.ec/2026/07/30/como-usar-quitobici-conozca-el-paso-a-paso-para-usar-la-bicicleta-publica/ but coordinates are not. No public feed was found.
- **Organic markets, school gardens, markets and fairs:** listed at http://geoportal.quito.gob.ec/smiq/Descargas.html, which returned 403 when tested. The user may be able to download them by hand.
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
| Green ravines | % of the parish that is protected ravine | m² of protected ravine per resident |
| Leafy streets | average % of the street view that is green, over the photo points inside the parish; no value under 50 points (`LEAFY_MIN_PARISH`) | same |
| Places from OpenStreetMap | count per km² | count per 10,000 residents |

2. Turn each measure into 0 to 100 points: the share of the other 31 parishes this one beats, with ties counting half. A value of 0 always gets 0 points. A missing value (`null`, so far only leafy streets where there are too few photos) gets no points and is left out of that gem's comparison. (User, 2026-12-17.)
3. Final score: average of the points, weighted by the sliders (0 Off, 1 A little, 2 Somewhat, 3 Important, 4 Essential), over the gems with a value (`weightedScore` in `src/score.ts`). A place whose weighted gems all lack a value gets no score and is left out of the list. If every slider is 0, show a message instead of a ranking. The breakdown says "Too few street photos here" for a missing value.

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

Built in `src/hex.ts`, run in a Web Worker (`src/hex.worker.ts`). The settled values (resident cutoffs, Metro distance, top share) are `TUNING` in `src/config.ts`.

Results on 2026-12-16 data: 2,917 hexagons, 1,700 with at least 50 residents (1,761 when spread evenly). 1,743,549 residents placed in hexagons, against 1,776,364 in the parish layer. Building the model takes about 5.1 s in Node (3 s before ravines and street photos); moving a slider about 10 ms. With equal weights (the five city gems) the top 10% forms 10 or more areas once areas stay inside one parish (it formed only 6 before). Raising the share does not help: at 20% the top hexagons merged into one area of 345 hexagons, and there were only 5 areas.

**Grid:** H3 resolution 9. That gives about 2,900 hexagons over the 32 urban parishes, each about 0.12 km² and 400 m across. For comparison, resolution 8 gives about 420 (0.84 km² each, too coarse) and resolution 10 about 20,400 (too fine for this data). Keep the resolution in one constant.

**Do not count gems inside each hexagon.** Cells are so small that most would contain nothing, and a park across the street would not count. Measure what is within 800 m of the hexagon's center instead:

| Gem | Measure |
|---|---|
| Park space | hectares of park within 800 m |
| Number of parks | parks with any part within 800 m |
| Leafy parks | % of that park land under trees |
| Bike lanes | km of existing lane within 800 m |
| Metro on foot | distance to the nearest entrance, scored as `max(0, 800 - meters)` (800 set by the user on 2026-12-17; the starting value was 1600) |
| Green ravines | hectares of protected ravine within 800 m, from resolution 11 cells sharing each ravine's `superf_ha`, as for parks |
| Leafy streets | average greenness of the photo points within 800 m; no value under 10 points (`LEAFY_MIN_NEAR`). Barrios pool the resident-weighted sums and counts. 1,074 of 1,700 scored hexagons and 363 of 494 scored barrios have a value |
| Places from OpenStreetMap | count within 800 m |

Then use the same points and weighting as parish mode, comparing hexagons with each other.

- **Use park shapes, not the `parroquia` name.** Cover each park with resolution 11 cells, share its `area_ha` equally among them, and add up the cells within 800 m. A park too small to contain a cell center gets one cell at its center.
- **Do not stop at the parish border or the urban limit.** A gem just across the line is still walkable, so include parks and lanes from rural parishes.
- **Leave out hexagons where almost nobody lives.** Otherwise forest and mountain slopes to the west will rank near the top for parks. Spread each census sector's `pobT` over the resolution 11 cells inside it, in proportion to the homes in each (`public/data/homes.json`; a sector with no homes in its cells, or every sector if the file is missing, is spread evenly), add up per hexagon, and draw those under 50 residents (confirmed by the user, 2026-12-17) in gray with no score. Exclude them from the comparison too.
- **Hide the "by area / by residents" switch.** It does not apply here.
- **A hexagon score and a parish score are not comparable.** Never show them in the same list or average one into the other.
- Compute the measures once after loading, in a Web Worker if it blocks the page. Moving a slider must only redo the weighting.

**Interface**

- A two-way switch above the map: Parishes / Hexagons. Keep the slider settings when switching.
- Do not list 2,900 hexagons. Join neighboring hexagons in the top 10% into areas, then list the best 10 areas by average score. Join only hexagons in the same parish, so neighboring groups do not merge into one huge area and the area's best hexagon (which names it) lies in the parish it is listed under. (User, 2026-12-17.) Single-hexagon areas can rank high, since areas are sorted by average score.
- Name an area by its parish and the barrio of its best hexagon, for example "Iñaquito · near Estadio Atahualpa". Use the parish alone if that barrio is unnamed or has the parish's name. (This replaced the OpenStreetMap neighborhood points.)
- Keep thin parish outlines over the hexagons. Clicking a hexagon shows the same breakdown as a parish, with real values and units.
- In a parish's detail panel, offer "See the best spots inside", which opens hexagon mode zoomed to it.
- State in the interface that distances are straight lines. Quito's slopes and ravines can make the real walk much longer.

**Tests:** no hexagon without a score appears in the list; a park just outside a parish still counts; a hexagon with no gems nearby scores 0; total population over all hexagons is close to the sum of the census sectors inside the grid.

## Scoring: barrio mode

Built in `src/barrio.ts`, measured with the hexagons in `src/model.ts` (in the same Web Worker, sharing one census spread and one gem index). Results on 2026-12-16 data: 517 barrios, 494 with at least 50 residents (500 when residents were spread evenly); 1,747,618 residents placed in barrios. Spreading over homes empties places where nobody lives: "Area Proteccion" (Itchimbía) 1,194 to 39 residents, Cdla Universitaria 565 to 83, Mayorista 363 to 68, Recreo C.C 86 to 14. Building hexagons and barrios together takes about 7 s in Node (5.1 s for hexagons alone). Ravine cells add about 1.5 s: the envelope's ravines cover 16,959 ha, much of it the western slopes.

- **Measure from where residents live.** Cover each barrio with resolution 11 cells (`CELL_RES`), give each its census residents (as in hexagon mode), group them into resolution 10 cells (`BARRIO_SAMPLE_RES`, about 150 m), and measure the same "within 800 m" values as a hexagon at each resolution 10 center. A barrio's value is the average of those, weighted by residents. So big barrios with empty slopes are not penalized, and small barrios are not stuck at 0 for a park across the street.
- **Metro:** the resident-weighted average distance to the nearest entrance, scored as `max(0, 800 - meters)` like hexagons.
- **Barrios under 50 residents** (`barrioMinResidents`; the user tried 200, then settled on 50 once residents were spread over homes, 2026-12-17) are gray, unscored and not compared. A barrio where nobody lives is averaged evenly over its area, only so its details can be shown.
- **Same points and weighting** as the other modes, comparing barrios only with barrios. A barrio score is not comparable with a parish or hexagon score.
- **The by area / by residents switch is hidden,** as in hexagon mode.

**Interface**

- The mode switch is Parishes / Barrios / Hexagons. Barrios and hexagons are prepared together after parish mode is on screen.
- The list shows the top 25 barrios, with a search box over every barrio by barrio or parish name (case and accents ignored). Unscored barrios appear in search results as "no score".
- A barrio's detail shows its parish, residents, area, score, and each gem's resident-average value, plus "See the best spots inside".
- Hexagon areas are listed by parish, "near" the barrio of their best hexagon (dropped when it is unnamed or repeats the parish name). Hexagon details say "Hexagon in Barrio, Parish".
- **Same-named barrios in one parish** (10 pairs) get a side after the name, from where their box centers lie: "Calzado 1 Mayo (west)" and "(east)". The split is north/south or east/west, whichever is further apart. Three or more with one name would be numbered in ID order (none exist). (User, 2026-12-17.)
- Barrio scores reach the map as feature state, so a slider move does not resend the 1.1 MB of shapes.

**Settled:** "Recreo C.C" (La Magdalena, a shopping mall) had about 86 residents when sectors were spread evenly, and ranked 4th. Spread over homes it has 14, so it is unscored at the cutoff of 50. It can still name a hexagon area ("near Recreo C.C") when it holds the area's best hexagon.

## Adding a gem

The user is collecting sources for more gems. To add one:

1. **A place gem from OpenStreetMap** (counted, like markets): add a rule to `RULES` and its tags to `FILTERS` in `scripts/prepare-osm.mjs`, re-run it, then add the id to `PlaceGemId` and `GEMS` in `src/config.ts` (with a color and a slider group), an icon to `ICONS` in `src/icons.ts` (the type check asks for it), and its words to `gems` in both `src/ui/text.ts` and `src/ui/text.es.ts`. Scoring, the 800 m counts, barrio averages, the map dots and hiding under 10 places all follow from `source: 'places'`. Add it to a preset if it fits.
2. **A gem from another source** (a city layer, a file the user supplies): it needs its own loading, a measure in `measure.ts` (parishes) and `measureAt` in `hex.ts` (hexagons and barrios), a `value`/`hexValue` case, and a map layer. Check the license first, and record the source under "Data sources". Return `null` from `value`/`hexValue` where the gem has no data, so the place is left out of that gem rather than scored 0. A slow source can be `late` (loaded after parish mode is on screen) and `parallelPages`.
3. Confirm each new gem with the user (Roadmap item 4), update the counts here, and add tests.

## Decisions already made

- **Milestone 3 gems:** markets, libraries, museums and arts, and playgrounds, from OpenStreetMap, plus the "Culture" preset. Community gardens left out: OSM's 94 are unnamed and look unreliable. (User, 2026-12-17.)
- **Lookouts** (*miradores*, OSM `tourism=viewpoint`) are the first Roadmap 4 gem. They lead a new "Outdoors" preset: lookouts 4, park space 3, green ravines 2, sports fields 2, playgrounds 2. (User, 2026-12-17.)
- **Sports fields** (OSM `leisure=pitch`) are the second Roadmap 4 gem, in the "Outdoors" preset. (User, 2026-12-17.)
- **Green ravines** (protected *quebradas vivas*, city land-use plan 2024) are the third Roadmap 4 gem, in the "Outdoors" preset. The interface says many are steep or closed to walkers. **Heritage buildings** were declined. (User, 2026-12-17.)
- **Leafy streets** (city Green View Index) are the fourth Roadmap 4 gem, in the "Green" preset (park space 4, number of parks 3, leafy parks 3, leafy streets 3). Places with too few street photos have no value for it and are left out of its comparison, rather than scoring 0. (User, 2026-12-17.)
- **CIUQ geoportal:** saved for later; do nothing with it until the user brings it up. (User, 2026-12-17.)
- **Three modes: parishes, barrios and hexagons.** Barrios are scored by what residents can reach on foot (resident-weighted), not by what lies inside their borders. (User, 2026-12-17.)
- **Barrio list:** top 25 plus a search box. **Hexagon areas** are named by barrio, replacing the OpenStreetMap neighborhood points planned for Milestone 3. (User, 2026-12-17.)

- **Two modes, parishes and hexagons.** Parishes give names people recognize; hexagons show where inside them the gems are.
- **Use the city's parish boundaries, not OpenStreetMap's.** They agree on only 89% of the land, with big gaps in San Juan, La Libertad, Belisario Quevedo and La Concepción. Population comes in the same city layer.
- **Urban parishes only** for now. The 33 rural ones are in the same service, at `FeatureServer/1`.
- **A score compares parishes with each other. It is not a grade.** Keep that clear in the interface.

## Rules

- **No property records.** The city's *Catastro* and *predio* layers include owners' names. Do not query, store or show them.
- **Licenses (user, 2026-12-18).** The Municipio de Quito's data and INEC's data are public, and their terms allow any reproduction with attribution. So prepared copies (`public/data/barrios.geojson`, `public/data/homes.json`) are committed and may be published. Always credit both: "Municipio de Quito" and "INEC, 2022 census" are in the map credit, and each source is named in "How the score works". The street greenery values come from Treepedia, served by the city. Treepedia's terms (user, 2026-12-18): free use in any publication if it is credited as a project by the MIT Senseable City Lab and a PDF copy of the publication is sent to senseable-press@mit.edu. The credit is in the map credit ("Treepedia, MIT Senseable City Lab") and in "How the score works". The PDF copy is the user's to send at launch. The app still works without the barrio file (barrio mode off) or the homes file (residents spread evenly over each sector).
- **Read politely.** Make only the requests needed, cache responses, and do not bulk-download the city server.
- **Treat outside data as text.** Escape names before putting them in HTML.
- **Fail gracefully.** If the city server is down, use the last cached copy and show its date. If one optional source fails, the rest must still work.
- **Credit sources on the map:** Municipio de Quito, INEC, Treepedia (MIT Senseable City Lab), OpenStreetMap contributors, OpenFreeMap.

## Interface

- Desktop: sliders on the left, map in the middle, ranking on the right. Phone: map, then sliders, then ranking, with no sideways scrolling at 360 px.
- Clicking a parish, on the map or in the list, opens the reasons for its score: points, real value and unit for each gem.
- **Gem icons** (2026-12-18, user's request to try Pinhead): each slider shows its gem's icon in the gem's color. On the map, Metro entrances and places are colored dots up to zoom 13.5 (`ICON_ZOOM` in `src/map.ts`) and round badges with the white icon from there, all shown even where they touch. The "Map symbols" list shows the badges. Parks, ravines, bike lanes and street photos keep their fills, lines and dots on the map. Icons: Park space `tree_beside_bench_with_backrest`, Number of parks `conifer_tree_beside_oval_broadleaved_tree`, Leafy parks `oval_broadleaved_tree`, Leafy streets `leaf`, Green ravines `snowcapped_mountain_valley`, Bike lanes `bicycle`, Metro `transit_vehicle_with_destination_display_on_railway_track_in_tunnel`, Markets `market_stall`, Libraries `open_book`, Museums and arts `classical_building`, Playgrounds `play_structure_with_slide`, Sports fields `soccer_ball`, Lookouts `binoculars`.
- Sliders work by keyboard and have labels. Do not rely on color alone.
- Sliders are grouped under headings (`group` on each gem in `GEMS`, order in `GEM_GROUPS`, words in `TEXT.groups`): Green, Getting around, Markets and culture, Play and outdoors. A heading with no gem to show is skipped. Breakdowns list gems in the same order. A new gem needs a group. (User, 2026-12-17.)
- The "Show gems on the map" checkbox sits on the map, above the color key (bottom left). Under it, a collapsible "Map symbols" list (closed at start) shows the symbol of each gem drawn on the map right now, and the numbered top-3 pins (`drawSymbols` in `src/ui/overlay.ts`, called from `update()`). It keeps its open state across redraws and language switches. The key is raised to clear the map credit, and the credit is kept narrower than the map so it never covers the key. (User, 2026-12-18.)
- **Spanish and English** (2026-12-18). The page opens in Spanish, title "Vivir en Quito" (English keeps "Quito Gems"); an Español / English switch at the top of the left panel changes it in place, without reloading, and the choice is saved. Spanish uses "tú", "habitantes", "puntaje", and avoids the word "joyas" (the name has no "gems"). Numbers and dates follow the language: es-EC writes 1.234,5. (User, 2026-12-18.)
- All interface text is in `src/ui/text.ts` (English) and `src/ui/text.es.ts` (Spanish), with the same keys: the type check fails if one is missing, and `tests/text.test.ts` fails if a Spanish string is left equal to the English. Read `TEXT` when drawing, never store its strings at module level, so a switch rewords everything. Use `fmt`, `fmtDate` and `fmtDay` from `src/ui/format.ts` for numbers and dates. Notices are kept as functions (`note` in `main.ts`) for the same reason. MapLibre's own labels (zoom buttons, credits) are `mapUi`; `map.setLanguage()` re-adds those controls.
- Keep Spanish names and accents as they are (Iñaquito, Puengasí, Guamaní).

## Roadmap

1. **Port the prototype.** Set up the project, split the prototype into the structure above, and test `geo.ts`, `measure.ts` and `score.ts`. Done when the app matches the reference result and the build and tests pass.
2. **Add hexagon mode** with the five city gems. Done (2026-12-17), with barrio mode added alongside.
3. **Add OpenStreetMap places** from a saved export. Done (2026-12-17).
4. **Add new gems:** lookouts, sports fields, green ravines and leafy streets added (2026-12-17). Heritage buildings were declined by the user. Confirm each new one with the user first.
5. **Add QuitoBici and the geoportal layers** once the user supplies the files or coordinates.
6. **Spanish version and public launch.** Spanish done (2026-12-18). Licenses settled (2026-12-18): city and INEC data may be reproduced with attribution. Next: choose the host (GitHub Pages or Cloudflare Pages) and launch. At launch, the user sends a PDF copy to senseable-press@mit.edu (Treepedia's terms).

## Working agreements

- Work on one milestone at a time and propose a short plan before a large change.
- Before calling something done, run the tests and the build, then check the page in a browser at desktop and phone widths.
- Ask before adding a dependency, changing the scoring method or adding a backend.
- When you learn something new about a data source, update this file.
