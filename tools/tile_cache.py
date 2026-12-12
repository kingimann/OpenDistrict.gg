#!/usr/bin/env python3
"""Builds the map-tile cache from a city extract: one file per zoom-16 tile (about 600 m), in the shape of the
Overpass answer the map loader asks for (server/mapper.okay TileQuery), zlib-compressed, so the loader reads a piece in
well under a second instead of waiting a minute on Overpass. Large shapes (multipolygon relations of water, parks and
land use) go in files of their own, rel/<id>.json.z, as Overpass's "out tags geom" would give them, and tiles list only
their ids, as Overpass's "out ids" does.

  python3 tools/tile_cache.py build EXTRACT.osm.pbf OUTDIR [--radius-km 18] [--centre lon,lat]
  python3 tools/tile_cache.py upload OUTDIR            # to the private Storage bucket (Supabase), see docs/MAP_DATA.md

Only tiles wholly inside the extract (and the radius) are written: a tile cut by the extract's edge would be missing
things, so the loader asks Overpass for those. Map data (c) OpenStreetMap contributors, ODbL 1.0; the extract's source
and date go in OUTDIR/source.json and in docs/MAP_DATA.md.
"""
import json
import math
import os
import sys
import zlib

Z = 16
N = 2 ** Z
WAY_KEYS = ("building", "highway", "landuse", "leisure", "natural")
REL_KEYS = (("natural", "water"), ("leisure", None), ("landuse", None))
KEEP = {"addr:housenumber", "addr:street", "amenity", "building", "building:levels", "highway", "junction", "landuse",
        "leisure", "name", "natural", "office", "oneway", "place", "shop", "tourism", "type", "waterway", "population"}


def tile_of(lon, lat):
    x = int((lon + 180) / 360 * N)
    s = math.sin(math.radians(max(-85.0, min(85.0, lat))))
    y = int((0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * N)
    return x, y


def tile_box(x, y):
    lon0 = x / N * 360 - 180
    lon1 = (x + 1) / N * 360 - 180
    lat0 = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 1) / N))))
    lat1 = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / N))))
    return lon0, lat0, lon1, lat1


def tags_of(t):
    return {k: v for k, v in t.items() if k in KEEP}


def build(pbf, out, radius_km, centre):
    import osmium

    header = osmium.io.Reader(pbf, osmium.osm.osm_entity_bits.NOTHING).header()
    box = header.box()
    bx = (box.bottom_left.lon, box.bottom_left.lat, box.top_right.lon, box.top_right.lat) if box.valid() else (-180, -85, 180, 85)
    if centre is None:
        centre = ((bx[0] + bx[2]) / 2, (bx[1] + bx[3]) / 2)
    stamp = header.get("osmosis_replication_timestamp") or header.get("timestamp") or ""

    def inside(x, y):
        lon0, lat0, lon1, lat1 = tile_box(x, y)
        if lon0 < bx[0] or lon1 > bx[2] or lat0 < bx[1] or lat1 > bx[3]:
            return False
        cx, cy = (lon0 + lon1) / 2, (lat0 + lat1) / 2
        dx = (cx - centre[0]) * 111.32 * math.cos(math.radians(centre[1]))
        dy = (cy - centre[1]) * 110.57
        return math.hypot(dx, dy) <= radius_km

    tiles = {}
    # the area kept: the radius's box (anything outside it is skipped as it is read, so a whole state's extract fits)
    kx = radius_km / (111.32 * math.cos(math.radians(centre[1]))) * 1.05
    ky = radius_km / 110.57 * 1.05
    keep = (centre[0] - kx, centre[1] - ky, centre[0] + kx, centre[1] + ky)

    def kept(lon, lat):
        return keep[0] <= lon <= keep[2] and keep[1] <= lat <= keep[3]

    def add(key, el):
        tiles.setdefault(key, []).append(el)

    # pass 1: the relations we keep, and the ways they are made of
    rels = {}
    members = set()

    class Rels(osmium.SimpleHandler):
        def relation(self, r):
            t = r.tags
            if t.get("type") != "multipolygon":
                return
            if not any(t.get(k) is not None and (v is None or t.get(k) == v) for k, v in REL_KEYS):
                return
            ms = [(m.ref, m.role) for m in r.members if m.type == "w"]
            rels[r.id] = {"tags": tags_of({k.k: k.v for k in t}), "members": ms}
            members.update(ref for ref, _ in ms)

    Rels().apply_file(pbf)
    geoms = {}

    # pass 2: ways and places, with node places
    class Ways(osmium.SimpleHandler):
        def node(self, n):
            if "place" in n.tags and "name" in n.tags and n.location.valid() and kept(n.location.lon, n.location.lat):
                k = tile_of(n.location.lon, n.location.lat)
                add(k, {"type": "node", "id": n.id, "lat": round(n.location.lat, 7), "lon": round(n.location.lon, 7),
                        "tags": tags_of({t.k: t.v for t in n.tags})})

        def way(self, w):
            want = any(k in w.tags for k in WAY_KEYS)
            if not want and w.id not in members:
                return
            pts = [(round(p.lon, 7), round(p.lat, 7)) for p in w.nodes if p.location.valid()]
            if len(pts) < 2 or not any(kept(lo, la) for lo, la in pts):
                return
            if w.id in members:
                geoms[w.id] = pts
            if not want:
                return
            el = {"type": "way", "id": w.id, "geometry": [{"lat": la, "lon": lo} for lo, la in pts],
                  "tags": tags_of({t.k: t.v for t in w.tags})}
            seen = set()
            for (a, b) in zip(pts, pts[1:]):
                x0, y0 = tile_of(min(a[0], b[0]), max(a[1], b[1]))
                x1, y1 = tile_of(max(a[0], b[0]), min(a[1], b[1]))
                for x in range(x0, x1 + 1):
                    for y in range(y0, y1 + 1):
                        if (x, y) not in seen:
                            seen.add((x, y))
                            add((x, y), el)

    # node places: in memory for a city's extract, in a file beside the output for a bigger one
    idx = f"sparse_file_array,{os.path.join(out, 'nodes.idx')}" if os.path.getsize(pbf) > 150e6 else "flex_mem"
    os.makedirs(out, exist_ok=True)
    Ways().apply_file(pbf, locations=True, idx=idx)
    if idx != "flex_mem":
        os.remove(os.path.join(out, "nodes.idx"))

    os.makedirs(os.path.join(out, "z16"), exist_ok=True)
    os.makedirs(os.path.join(out, "rel"), exist_ok=True)
    # relations: their own files; tiles their box touches list their ids
    rel_bytes = 0
    for rid, r in rels.items():
        ms = [{"type": "way", "ref": ref, "role": role, "geometry": [{"lat": la, "lon": lo} for lo, la in geoms[ref]]}
              for ref, role in r["members"] if ref in geoms]
        if not ms:
            continue
        lons = [p["lon"] for m in ms for p in m["geometry"]]
        lats = [p["lat"] for m in ms for p in m["geometry"]]
        x0, y0 = tile_of(min(lons), max(lats))
        x1, y1 = tile_of(max(lons), min(lats))
        if (x1 - x0 + 1) * (y1 - y0 + 1) > 40000:
            continue   # a huge shape (a lake's whole shore): left to Overpass
        doc = {"version": 0.6, "generator": "openwar tile cache", "elements": [
            {"type": "relation", "id": rid, "members": ms, "tags": r["tags"]}]}
        data = zlib.compress(json.dumps(doc, separators=(",", ":")).encode(), 9)
        with open(os.path.join(out, "rel", f"{rid}.json.z"), "wb") as f:
            f.write(data)
        rel_bytes += len(data)
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                add((x, y), {"type": "relation", "id": rid})
    # every tile inside, empty ones too (so the loader knows there is nothing there)
    cx, cy = tile_of(*centre)
    span = int(radius_km / (40075 * math.cos(math.radians(centre[1])) / N)) + 2
    count = 0
    tile_bytes = 0
    for x in range(cx - span, cx + span + 1):
        for y in range(cy - span, cy + span + 1):
            if not inside(x, y):
                continue
            els = tiles.get((x, y), [])
            # Overpass gives ways and nodes first ("out tags geom"), then the relation ids ("out ids")
            els.sort(key=lambda e: e["type"] == "relation")
            doc = {"version": 0.6, "generator": "openwar tile cache", "elements": els}
            data = zlib.compress(json.dumps(doc, separators=(",", ":")).encode(), 9)
            os.makedirs(os.path.join(out, "z16", str(x)), exist_ok=True)
            with open(os.path.join(out, "z16", str(x), f"{y}.json.z"), "wb") as f:
                f.write(data)
            count += 1
            tile_bytes += len(data)
    src = {"extract": os.path.basename(pbf), "box": bx, "centre": centre, "radius_km": radius_km, "osm_timestamp": stamp,
           "tiles": count, "tile_bytes": tile_bytes, "relations": len(os.listdir(os.path.join(out, "rel"))),
           "relation_bytes": rel_bytes, "licence": "Map data (c) OpenStreetMap contributors, ODbL 1.0"}
    with open(os.path.join(out, "source.json"), "w") as f:
        json.dump(src, f, indent=1)
    print(json.dumps(src))


def upload(out):
    """To the private bucket `openwar-osm`, with the project's service key (read from the Management API through
    this environment's proxy; never printed or written anywhere)."""
    import concurrent.futures
    import urllib.request

    ref = os.environ.get("SUPABASE_REF", "tgthoueacrlanpojxoen")
    keys = json.load(urllib.request.urlopen(urllib.request.Request(
        f"https://api.supabase.com/v1/projects/{ref}/api-keys?reveal=true", headers={"Authorization": "Bearer x"})))
    key = next(k["api_key"] for k in keys if k.get("name") == "service_role")
    base = f"https://{ref}.supabase.co/storage/v1"
    hdr = {"Authorization": f"Bearer {key}", "apikey": key}

    def call(method, url, body=None, ctype="application/json", extra=None):
        req = urllib.request.Request(url, data=body, method=method, headers={**hdr, "Content-Type": ctype, **(extra or {})})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    st, body = call("POST", f"{base}/bucket", json.dumps({"id": "openwar-osm", "name": "openwar-osm", "public": False,
                                                           "file_size_limit": 8 * 1024 * 1024}).encode())
    if st not in (200, 201) and b"already exists" not in body and b"Duplicate" not in body:
        sys.exit(f"bucket: {st} {body[:200]!r}")
    files = []
    for root, _, names in os.walk(out):
        for n in names:
            if n.endswith(".json.z"):
                p = os.path.join(root, n)
                files.append((p, os.path.relpath(p, out)))
    # the coordinator's cap: about 1 GB in the bucket (OPENWAR_CACHE_CAP_MB); counted before anything is sent
    used = json.load(urllib.request.urlopen(urllib.request.Request(
        f"https://api.supabase.com/v1/projects/{ref}/database/query", method="POST",
        data=json.dumps({"query": "SELECT coalesce(sum((metadata->>'size')::bigint), 0) AS b FROM storage.objects "
                                  "WHERE bucket_id = 'openwar-osm'"}).encode(),
        headers={"Authorization": "Bearer x", "Content-Type": "application/json"})))[0]["b"]
    adding = sum(os.path.getsize(p) for p, _ in files)
    cap = float(os.environ.get("OPENWAR_CACHE_CAP_MB", "1000")) * 1e6
    if int(used) + adding > cap:
        sys.exit(f"over the cap: {int(used) / 1e6:.1f} MB in the bucket + {adding / 1e6:.1f} MB > {cap / 1e6:.0f} MB")
    files = []
    for root, _, names in os.walk(out):
        for n in names:
            if n.endswith(".json.z"):
                p = os.path.join(root, n)
                files.append((p, os.path.relpath(p, out)))

    def put(item):
        p, name = item
        with open(p, "rb") as f:
            data = f.read()
        for _ in range(4):
            st, body = call("POST", f"{base}/object/openwar-osm/{name}", data, "application/octet-stream", {"x-upsert": "true"})
            if st in (200, 201):
                return len(data)
        raise RuntimeError(f"{name}: {st} {body[:120]!r}")

    total = 0
    with concurrent.futures.ThreadPoolExecutor(16) as pool:
        for i, n in enumerate(pool.map(put, files)):
            total += n
            if (i + 1) % 1000 == 0:
                print(f"  {i + 1}/{len(files)} uploaded", flush=True)
    print(f"uploaded {len(files)} files, {total / 1e6:.1f} MB")


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 3 and a[0] == "build":
        r = float(a[a.index("--radius-km") + 1]) if "--radius-km" in a else 18.0
        c = tuple(map(float, a[a.index("--centre") + 1].split(","))) if "--centre" in a else None
        build(a[1], a[2], r, c)
    elif len(a) == 2 and a[0] == "upload":
        upload(a[1])
    else:
        sys.exit(__doc__)
