# Builds the game's object registry (client/art/objects/objects.json) from the cleaned sprites, and copies the sprites in.
# For each object: its file and size; its foot anchor (the sprite's lowest point, where it meets the ground: the front
# corner of its footprint); how it is scaled (to its footprint's width on screen, or to a height measured in character
# heights, matching the player's character); its footprint in floor tiles (what it covers: collision and depth order);
# whether it blocks walking; what can be done with it; where it belongs; which way it faces.
# Usage: registry.py CLEANDIR GAMEDIR
import json, os, shutil, sys
import numpy as np
from PIL import Image
SRC, GAME = sys.argv[1], sys.argv[2]
OUT = os.path.join(GAME, 'client/art/objects')
# World units are metres (the player is 1.75 m tall). id: (fit, value, solid, interact, places, faces, flags)
#   fit "front": the object is `value` metres wide along its front (x); its depth comes from the picture's own geometry
#                (the foot point splits the picture's width between its two ground edges, 2:1 isometric), so the
#                picture is never stretched; fit "height": it stands `value` metres tall (its picture's full height).
# flags: what the art cannot do (e.g. no rear view), so the scenes do not force it.
FRONT_ONLY = ['front views only: no rear or side views']
# buildings: their lowest pixel is often a bush or the edge of their base plate, so their depth is set here (metres) and
# their foot point follows from it (checked by eye in client/assets.html, which draws the ground diamond over them)
DEPTH = {'buildings.bank': 13, 'buildings.apartment': 10, 'buildings.storefront': 9, 'buildings.restaurant': 10,
         'buildings.garage': 11, 'buildings.warehouse': 15, 'buildings.office': 11, 'buildings.clinic': 11, 'buildings.factory': 14}
T = {
 'vehicles.sedan': ('front', 4.6, True, None, ['street'], 'SE', FRONT_ONLY),
 'vehicles.suv': ('front', 4.8, True, None, ['street'], 'SE', FRONT_ONLY),
 'vehicles.taxi': ('front', 4.6, True, None, ['street'], 'SE', FRONT_ONLY),
 'vehicles.van': ('front', 5.2, True, None, ['street'], 'SE', FRONT_ONLY),
 'vehicles.box_truck': ('front', 7.0, True, None, ['street'], 'SE', FRONT_ONLY),
 'vehicles.pickup': ('front', 5.2, True, None, ['street'], 'SE', FRONT_ONLY),
 'vehicles.ambulance': ('front', 5.6, True, None, ['street'], 'SE', FRONT_ONLY),
 'buildings.bank': ('front', 15, True, 'enter', ['street'], 'SW', FRONT_ONLY + ['comes with its own plaza and grass']),
 'buildings.apartment': ('front', 12, True, 'enter', ['street'], 'SW', FRONT_ONLY + ['comes with its own grass']),
 'buildings.storefront': ('front', 11, True, 'enter', ['street'], 'SW', FRONT_ONLY),
 'buildings.restaurant': ('front', 12, True, 'enter', ['street'], 'SW', FRONT_ONLY),
 'buildings.garage': ('front', 13, True, 'enter', ['street'], 'SW', FRONT_ONLY),
 'buildings.warehouse': ('front', 18, True, 'enter', ['street'], 'SW', FRONT_ONLY),
 'buildings.office': ('front', 13, True, 'enter', ['street'], 'SW', FRONT_ONLY),
 'buildings.clinic': ('front', 14, True, 'enter', ['street'], 'SW', FRONT_ONLY),
 'buildings.factory': ('front', 17, True, 'enter', ['street'], 'SW', FRONT_ONLY),
 'props.streetlight': ('height', 4.6, True, None, ['street'], 'SW', []),
 'props.double_lamp': ('height', 4.0, True, None, ['street'], 'SW', []),
 'props.traffic_light': ('height', 3.6, True, None, ['street'], 'SW', ['all three lamps painted lit: the game shows the state']),
 'props.stop_sign': ('height', 2.5, True, None, ['street'], 'SW', []),
 'props.no_entry': ('height', 2.5, True, None, ['street'], 'SW', []),
 'props.parking_sign': ('height', 2.5, True, None, ['street'], 'SW', []),
 'props.bus_sign': ('height', 2.7, True, None, ['street'], 'SW', []),
 'props.bus_shelter': ('height', 2.7, True, 'sit', ['street'], 'SW', ['one view']),
 'props.bench': ('height', 1.0, True, 'sit', ['street', 'bank', 'apartment'], 'SW', ['one view']),
 'props.trash_can': ('height', 1.0, True, 'search', ['street', 'store', 'workplace'], 'SW', []),
 'props.recycling_bin': ('height', 1.1, True, 'search', ['street', 'workplace'], 'SW', []),
 'props.dumpster': ('height', 1.5, True, 'search', ['street', 'workplace'], 'SW', ['one view']),
 'props.barrel': ('height', 0.95, True, None, ['street', 'workplace'], 'SW', []),
 'props.cone': ('height', 0.75, False, None, ['street', 'workplace'], 'SW', []),
 'props.barrier': ('height', 0.95, True, None, ['street', 'workplace'], 'SW', ['one view']),
 'props.bollards': ('height', 1.0, True, None, ['street'], 'SW', []),
 'props.fence': ('height', 1.1, True, None, ['street'], 'SW', ['one view']),
 'props.hydrant': ('height', 0.85, True, None, ['street'], 'SW', []),
 'props.mailbox': ('height', 1.35, True, 'use', ['street'], 'SW', []),
 'props.newspaper_box': ('height', 1.45, True, 'buy', ['street', 'store'], 'SW', []),
 'props.planter': ('height', 0.8, True, None, ['street', 'bank', 'store', 'apartment', 'workplace'], 'SW', []),
 'props.flower_planter': ('height', 0.85, True, None, ['street', 'bank', 'store'], 'SW', []),
 'props.hedge': ('height', 0.9, True, None, ['street'], 'SW', []),
 'props.tree_small': ('height', 3.8, True, None, ['street'], 'SW', []),
 'props.tree': ('height', 6.5, True, None, ['street'], 'SW', []),
 'props.pine': ('height', 7.0, True, None, ['street'], 'SW', []),
}
# the physical footprint (collision) of things whose picture is mostly not their base: metres, along x by across y
SOLID = {'props.streetlight': [0.35, 0.35], 'props.double_lamp': [0.4, 0.4], 'props.traffic_light': [0.35, 0.35],
         'props.stop_sign': [0.2, 0.2], 'props.no_entry': [0.2, 0.2], 'props.parking_sign': [0.2, 0.2], 'props.bus_sign': [0.2, 0.2],
         'props.tree': [0.8, 0.8], 'props.tree_small': [0.6, 0.6], 'props.pine': [0.8, 0.8], 'props.hydrant': [0.4, 0.4],
         'props.cone': [0.4, 0.4], 'props.bollards': [0.9, 0.3]}
meta = json.load(open(os.path.join(SRC, 'clean.json')))
reg = {'version': 2, 'units': 'metres; the player is 1.75 m tall',
       'note': 'Generated by tools/assets/registry.py (docs/ASSETS.md). w, h, anchor: picture pixels (anchor: the foot point, the '
               'front corner of the ground diamond). ground: the picture\'s ground diamond in metres (x along the front, y across); '
               'footprint: the physical (collision) footprint in metres, centred like the ground; fit "ground": scaled so its ground '
               'diamond is that size; "height": scaled to `height` metres. flags: what the art cannot do.', 'objects': {}}
ISO = 0.8660254   # true isometric (30°, as the art is drawn): a metre along the floor is cos 30° of a metre up, across
for oid, (fit, val, solid, act, places, faces, flags) in T.items():
    cat, name = oid.split('.', 1)
    src = os.path.join(SRC, cat, name + '.png')
    a = np.array(Image.open(src).convert('RGBA'))
    al = a[..., 3] > 40
    ys, xs = np.nonzero(al)
    bottom = ys.max()
    low = xs[ys >= bottom - 2]
    ax, ay = float(np.median(low)), float(bottom)
    w, h = int(a.shape[1]), int(a.shape[0])
    # the picture's ground diamond: from the foot point (its front corner) the edge along x runs up to the left and the
    # edge across y up to the right, both 2:1 on screen, so the foot point splits the picture's width in their ratio
    left, right = max(1.0, ax), max(1.0, w - ax)
    if fit == 'front' and oid in DEPTH:
        fw, fd = float(val), float(DEPTH[oid])
        ax = w * fw / (fw + fd)            # the foot point that makes the picture's width fit that ground diamond
        heightM = None
    elif fit == 'front':
        fw = float(val)
        fd = round(fw * right / left, 2)
        heightM = None
    else:
        heightM = float(val)
        ppm = h / heightM                     # picture pixels per vertical metre
        fw = round(left / (ppm * ISO), 2)
        fd = round(right / (ppm * ISO), 2)
    visual = [round(fw, 2), round(fd, 2)]
    if cat == 'props' and oid not in SOLID and fd > fw * 1.6:
        faces = 'SE'
        flags = list(flags) + ['set across the street: its long side runs across (y), so it cannot stand along a kerb']
    fp = SOLID.get(oid, visual)
    problems = list(flags)
    if fit == 'front' and cat == 'vehicles' and not (1.6 <= fd <= 2.8):
        problems.append(f'the picture is not a plain side-on view: its depth works out at {fd} m')
    os.makedirs(os.path.join(OUT, cat), exist_ok=True)
    shutil.copyfile(src, os.path.join(OUT, cat, name + '.png'))
    reg['objects'][oid] = {'file': f'{cat}/{name}.png', 'w': w, 'h': h, 'anchor': [round(ax), round(ay)],
                           'fit': 'ground' if fit == 'front' else 'height', 'height': heightM,
                           'ground': visual, 'footprint': fp, 'solid': solid, 'interact': act, 'places': places,
                           'faces': faces, 'views': [faces], 'flags': problems,
                           'source': meta[oid]['cut'][0].split('/')[-1]}
# packs drawn by their own generators (tools/assets/roadside, tools/assets/city: the Roadside props and the City Kit; their pictures are already in OUT)
for pack in ['roadside', 'city', 'district']:
    reg['objects'].update(json.load(open(os.path.join(os.path.dirname(__file__), pack, 'objects.add.json')))['objects'])
json.dump(reg, open(os.path.join(OUT, 'objects.json'), 'w'), indent=1)
print(len(reg['objects']), 'objects')
