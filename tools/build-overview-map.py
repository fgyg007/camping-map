"""Build the offline overview from Natural Earth 1:10m vectors (public domain).

Run by hand from the project root with pyshp 2.3.1 and shapely 2.0.7.
The frontend only needs the checked-in data. No SDK, tile API or user records.
"""
from hashlib import sha256
import json
from math import asinh, pi, radians, tan
from pathlib import Path
from urllib.request import urlopen

import shapefile
from shapely.geometry import shape
from shapely.ops import clip_by_rect

FILES = {
    "land": "e547d749445eaa0964aba76738090ec88f5e63c4585122170f98c67a7ea922dc",
    "lakes": "0803a06f9c3cb4671d89b68c48b142aad9366ba40f665245e12a913fbc61722a",
    "rivers_lake_centerlines": "ded71b01870855ccfe19b51f2ec14c9bb48fae23c0e9f3c11974d426433b5c38",
    "roads": "880b235383a1e1ccf33f4ea6f82b6755a2ffbce07e3974e412b43e88fe954ae9",
    "populated_places": "cd149186f03d2603e0410da399b980a4357d0ac32d3a2305a49ed3dffcc41d7b",
}
REGION = (70, 2, 140, 57)
WORK = Path('outputs/map-data')
WORK.mkdir(parents=True, exist_ok=True)


def features(layer):
    name = f'ne_10m_{layer}.zip'
    archive = WORK / name
    kind = 'cultural' if layer in ('roads', 'populated_places') else 'physical'
    if not archive.exists():
        with urlopen(f'https://naturalearth.s3.amazonaws.com/10m_{kind}/{name}', timeout=90) as response:
            archive.write_bytes(response.read())
    if sha256(archive.read_bytes()).hexdigest() != FILES[layer]:
        raise ValueError(f'Check the source version and license for {name}')
    with shapefile.Reader(str(archive)) as reader:
        yield from reader.iterShapeRecords(bbox=None if layer == 'land' else REGION)


def xy(lng, lat):
    # Leaflet Web Mercator fractions of the world, quantized to a millionth.
    lat = min(85.0511, max(-85.0511, lat))
    return round((lng + 180) / 360 * 1e6), round((1 - asinh(tan(radians(lat))) / pi) * 5e5)


def paths(geom):
    if geom.is_empty:
        return
    if geom.geom_type == 'Polygon':
        yield geom.exterior.coords
        for ring in geom.interiors:
            yield ring.coords
    elif geom.geom_type == 'LineString':
        yield geom.coords
    elif hasattr(geom, 'geoms'):
        for part in geom.geoms:
            yield from paths(part)


def drawlines(layer):
    for feature in features(layer):
        if layer == 'roads' and feature.record.type not in ('Major Highway', 'Road'):
            continue
        geom = shape(feature.shape.__geo_interface__)
        rank = feature.record.scalerank or 0
        # Keep coastlines elsewhere for context, with no political boundaries.
        areas = [(REGION, .009)]
        if layer == 'land':
            areas += [(box, .17) for box in [
                (-180, -86, 70, 86), (140, -86, 180, 86),
                (70, 57, 140, 86), (70, -86, 140, 2)]]
        for bbox, tolerance in areas:
            clipped = clip_by_rect(geom, *bbox).simplify(tolerance, preserve_topology=False)
            for coords in paths(clipped):
                points = [xy(x, y) for x, y in coords]
                if len(points) > 1:
                    yield [rank, *(v for point in points for v in point)]


def cities():
    for feature in features('populated_places'):
        lng, lat = feature.shape.points[0]
        if not (REGION[0] <= lng <= REGION[2] and REGION[1] <= lat <= REGION[3]):
            continue
        name = feature.record.NAME_ZH
        if name:
            yield [feature.record.SCALERANK, *xy(lng, lat), name]


data = {layer: list(drawlines(layer)) for layer in FILES if layer != 'populated_places'}
data['cities'] = sorted(cities())
for name, rows in data.items():
    print(name, len(rows), len(json.dumps(rows, separators=(',', ':'))))
out = Path('src/overview-map.json')
out.write_text(json.dumps(data, separators=(',', ':'), ensure_ascii=False) + '\n', encoding='utf-8')
