#!/usr/bin/env python3
"""A made-up city for the economy simulation (tools/economy_sim.sh), as Overpass JSON for openwar-import.

The test fixture (tests/fixtures/overpass_small.json) has three buildings that can be owned, too few for a
population of players who rent homes, buy buildings and open businesses. This writes a deterministic grid of named
streets with a few hundred buildings whose OSM tags give the game's categories (server/game/osm.okay) in roughly
city-like shares, inside the test region's box (-79.40 43.64 .. -79.37 43.66). Standard library only.

usage: economy_sim_city.py OUT.json [BUILDINGS_PER_BLOCK]
"""
import json
import random
import sys

rng = random.Random(7)
W, S, E, N = -79.398, 43.6455, -79.372, 43.659          # north of the fixture's lake
STREET_NAMES = ["Alder", "Birch", "Cedar", "Dundas", "Elm", "Front", "Grange", "Huron", "Isabella", "Jarvis", "King",
                "Laurel", "Maple", "Nassau", "Oxford", "Peter", "Queen", "Russell", "Spadina", "Tecumseth"]
# (share, tags, footprint m x m, levels)
KINDS = [
    (40, {"building": "house"}, (9, 12), 2),
    (14, {"building": "apartments"}, (20, 25), 4),
    (14, {"building": "retail", "shop": "convenience"}, (14, 18), 1),
    (8, {"building": "yes", "amenity": "restaurant"}, (14, 20), 1),
    (3, {"building": "yes", "amenity": "cafe"}, (10, 12), 1),
    (6, {"building": "office"}, (25, 30), 6),
    (6, {"building": "warehouse"}, (35, 45), 1),
    (3, {"building": "industrial"}, (60, 70), 2),
    (2, {"building": "hotel"}, (30, 35), 7),
    (1, {"building": "yes", "amenity": "nightclub"}, (20, 25), 2),
    (2, {"landuse": "brownfield"}, (30, 30), 0),
]
M_LAT, M_LON = 1 / 111_000, 1 / 80_500


def pick():
    r = rng.uniform(0, sum(k[0] for k in KINDS))
    for k in KINDS:
        r -= k[0]
        if r <= 0:
            return k
    return KINDS[0]


def main():
    out, per_block = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 6
    els, nid = [], 950000
    xs = [W + i * (E - W) / 9 for i in range(10)]          # north-south streets
    ys = [S + j * (N - S) / 7 for j in range(8)]           # east-west streets
    for i, x in enumerate(xs):
        nid += 1
        els.append({"type": "way", "id": nid, "tags": {"highway": "residential", "name": STREET_NAMES[i] + " Street"},
                    "geometry": [{"lat": S, "lon": x}, {"lat": N, "lon": x}]})
    for j, y in enumerate(ys):
        nid += 1
        els.append({"type": "way", "id": nid, "tags": {"highway": "tertiary", "name": STREET_NAMES[10 + j] + " Avenue"},
                    "geometry": [{"lat": y, "lon": W}, {"lat": y, "lon": E}]})
    for i in range(len(xs) - 1):
        for j in range(len(ys) - 1):
            x0, x1, y0, y1 = xs[i], xs[i + 1], ys[j], ys[j + 1]
            for k in range(per_block):
                share, tags, (w, h), lv = pick()
                # along the block's south side, then its north side, a few metres off the avenue
                cx = x0 + (x1 - x0) * ((k % (per_block // 2 or 1)) + 0.5) / (per_block // 2 or 1)
                cy = y0 + 25 * M_LAT if k < per_block // 2 else y1 - 25 * M_LAT
                dx, dy = w / 2 * M_LON, h / 2 * M_LAT
                ring = [(cy - dy, cx - dx), (cy - dy, cx + dx), (cy + dy, cx + dx), (cy + dy, cx - dx), (cy - dy, cx - dx)]
                t = dict(tags)
                if lv:
                    t["building:levels"] = str(lv)
                t["addr:street"] = STREET_NAMES[10 + j] + " Avenue"
                t["addr:housenumber"] = str(10 + 2 * (i * per_block + k))
                nid += 1
                els.append({"type": "way", "id": nid, "tags": t, "geometry": [{"lat": a, "lon": b} for a, b in ring]})
    for n, (x, y) in enumerate([(W + 0.006, S + 0.004), (E - 0.006, N - 0.004)]):
        nid += 1
        els.append({"type": "node", "id": nid, "lat": y, "lon": x, "tags": {"place": "neighbourhood", "name": ["Millbrook", "Ashgrove"][n]}})
    json.dump({"version": 0.6, "generator": "tools/economy_sim_city.py", "elements": els}, open(out, "w"))
    print(f"{out}: {sum(1 for e in els if 'building' in e.get('tags', {}) or 'landuse' in e.get('tags', {}))} buildings and plots")


if __name__ == "__main__":
    main()
