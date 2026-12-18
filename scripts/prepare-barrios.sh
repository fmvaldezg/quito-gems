#!/bin/sh
# Prepares public/data/barrios.geojson from the city's barrio shapefile (Barrio_Sector, 2016).
#
#   scripts/prepare-barrios.sh /path/to/Barrio_Sector.shp
#
# Needs GDAL (ogr2ogr) and the cached city parish layer, .cache/city/parishes.json
# (run `npm run check:reference` once to create it).
#
# Keeps the barrios lying mostly (over half their area) inside the 32 urban parishes and tags
# each with the parish holding most of it. Output fields: id, nombre, parroquia, area_ha.
#
# The output is city data with no confirmed license: it is gitignored. Do not commit it.

set -eu

SHP=${1:?usage: scripts/prepare-barrios.sh /path/to/Barrio_Sector.shp}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PARISHES="$ROOT/.cache/city/parishes.json"
OUT="$ROOT/public/data/barrios.geojson"
PRJ="${SHP%.shp}.prj"

[ -f "$PARISHES" ] || { echo "Missing $PARISHES. Run: npm run check:reference" >&2; exit 1; }
[ -f "$PRJ" ] || { echo "Missing $PRJ (the shapefile's projection)" >&2; exit 1; }

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# Both layers in the shapefile's own projection (TM Quito, metres), so areas are in m².
ogr2ogr -f GPKG -t_srs "$PRJ" "$TMP/work.gpkg" "$PARISHES" -nln parish
# One barrio (01030012) has a self-intersecting ring: -makevalid repairs it.
ogr2ogr -update -f GPKG -dim XY -nlt MULTIPOLYGON -makevalid "$TMP/work.gpkg" "$SHP" -nln barrio

# The DBF stores Ñ as byte 0xAD, read as a soft hyphen (U+00AD): put the Ñ back.
# Do not add -lco RFC7946=YES: it turns the repaired barrio into a GeometryCollection.
mkdir -p "$(dirname "$OUT")"
rm -f "$OUT"
ogr2ogr -f GeoJSON -t_srs EPSG:4326 -lco COORDINATE_PRECISION=5 "$OUT" "$TMP/work.gpkg" \
  -nln barrios -dialect sqlite -sql "
  WITH x AS (
    SELECT b.fid AS bid, p.dpa_despar AS parroquia, ST_Area(ST_Intersection(b.geom, p.geom)) AS ia
    FROM barrio b JOIN parish p ON ST_Intersects(b.geom, p.geom)
  ),
  best AS (
    SELECT bid, SUM(ia) AS urban FROM x GROUP BY bid
  )
  SELECT b.geom,
         b.BARRIO_ID AS id,
         REPLACE(b.NOMBRE, char(173), 'Ñ') AS nombre,
         (SELECT x.parroquia FROM x WHERE x.bid = b.fid ORDER BY x.ia DESC LIMIT 1) AS parroquia,
         ROUND(ST_Area(b.geom) / 10000, 2) AS area_ha
  FROM barrio b JOIN best ON best.bid = b.fid
  WHERE best.urban > ST_Area(b.geom) * 0.5
  ORDER BY b.BARRIO_ID"

COUNT=$(ogrinfo -ro -so "$OUT" barrios | sed -n 's/^Feature Count: //p')
echo "Wrote $OUT: $COUNT barrios, $(wc -c < "$OUT" | tr -d ' ') bytes"
