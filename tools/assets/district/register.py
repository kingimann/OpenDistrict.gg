# Registers the District kit's props (client/art/district/props: 536 px pictures, the object centred with a margin)
# in the object registry (client/art/objects/objects.json, ids "district.<name>").
# Each picture is about as wide whatever the object's size, so its scale comes from the footprint given here: the
# object's ground diamond (w along x, d along y, metres) spans the picture's opaque width on screen, which is
# (w + d) * TW/2, i.e. (w + d) * 0.893 vertical metres (ZH = 0.56 TW). The foot point is the diamond's front corner:
# the opaque box's lowest row, w * TW/2 right of its left edge.
# Usage: python3 tools/assets/district/register.py   (from the repository root; needs Pillow)
import json, os
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', '..')
PICS = os.path.join(ROOT, 'client/art/district/props')
REG = os.path.join(ROOT, 'client/art/objects/objects.json')
ISO = 0.5 / 0.56   # (TW/2 per metre along the floor) / (ZH per metre up)

# name: (w, d, solid, interact). Long things the art draws running up-right (along y) have the bigger d.
PROPS = {
    'ac': (0.5, 1.0, True, None), 'ammo-boxes': (1.4, 1.0, True, 'search'), 'apartment-rear': (7, 5, True, 'enter'),
    'army-tent': (4, 3, True, 'enter'), 'back-door': (0.3, 1.4, True, 'enter'), 'barn': (8, 6, True, 'enter'),
    'bricks': (1.4, 1.2, True, None), 'bridge': (2, 4, False, None), 'bush': (1.2, 1.2, True, None),
    'cabin': (5, 4, True, 'enter'), 'clothes-rail': (0.6, 1.4, True, 'search'), 'containers-double': (6, 2.45, True, 'search'),
    'crane': (6, 4, True, None), 'curtain': (0.3, 1.8, False, None), 'digger': (5, 2.5, True, None),
    'diner-rear': (6, 4, True, 'enter'), 'elbow': (1, 1, True, None), 'escalator': (1.4, 3, True, None),
    'fire-escape': (0.6, 2, True, None), 'fishing-boat': (3.5, 9, True, 'search'), 'food-court': (1.8, 1.8, True, 'sit'),
    'garage-rear': (5, 4, True, 'enter'), 'garage': (5, 5, True, 'enter'), 'garden-shed': (2.5, 2, True, 'enter'),
    'girders': (3, 1, True, None), 'grate': (1.2, 1.2, False, None), 'hay': (1.6, 1.6, True, None),
    'iv': (0.5, 0.5, True, None), 'jeep': (2, 4, True, 'search'), 'ladder': (0.3, 0.6, True, None),
    'logs': (2.2, 1, True, None), 'mannequin': (0.5, 0.5, True, None), 'medicine-cart': (0.9, 0.6, True, 'search'),
    'mixer': (2, 1.4, True, None), 'mooring-post': (0.6, 0.6, True, None), 'picket-fence': (0.2, 2.5, True, None),
    'pier': (2.5, 4, False, None), 'pipe': (2, 2, True, None), 'planter': (1.4, 0.8, True, None),
    'pool': (2.4, 2.4, True, None), 'portable-toilet': (1.2, 1.2, True, 'search'), 'radar': (2, 2, True, None),
    'reception': (2.4, 1.2, True, 'search'), 'rocks': (1.8, 1.4, True, None), 'rowboat': (1.4, 3.6, True, None),
    'scaffold': (2.5, 1.5, True, None), 'sewer-arch': (0.6, 3, True, None), 'sewer-wall': (0.6, 3, True, None),
    'shop-rear': (6, 4, True, 'enter'), 'shopfront': (0.4, 4, True, 'enter'), 'speedboat': (2, 5, True, None),
    'stump': (1, 1, True, None), 'supermarket-rear': (10, 6, True, 'enter'), 'swings': (3, 1.6, True, None),
    'tall-grass': (1.2, 1.2, False, None), 'tent': (2.5, 2, True, 'enter'), 'townhouse-rear': (4.5, 5, True, 'enter'),
    'tractor': (3.6, 2, True, None), 'waiting-seats': (0.6, 1.8, True, 'sit'), 'watchtower': (2.5, 2.5, True, None),
    'water-tower': (2.5, 2.5, True, None), 'wheelchair': (0.7, 1, True, None), 'wire': (0.6, 3, True, None),
    'wood-fence': (0.3, 2.5, True, None),
}

reg = json.load(open(REG))
add = {}
for name, (w, d, solid, act) in PROPS.items():
    im = Image.open(os.path.join(PICS, name + '.webp'))
    x0, y0, x1, y1 = im.getchannel('A').point(lambda a: 255 if a > 40 else 0).getbbox()
    ppm = (x1 - x0) / ((w + d) * ISO)   # picture pixels per vertical metre
    add['district.' + name] = {
        'file': '../district/props/' + name + '.webp', 'w': im.width, 'h': im.height,
        'anchor': [round(x0 + w * ISO * ppm), y1], 'fit': 'height', 'height': round(im.height / ppm, 3),
        'ground': [w, d], 'footprint': [w, d], 'solid': solid, 'interact': act, 'places': [],
        'faces': 'SE', 'views': ['SE'], 'flags': ['one view'], 'source': 'District',
    }
reg['objects'].update(add)
json.dump(reg, open(REG, 'w'), indent=1)
# (kept for registry.py, which merges each pack's objects.add.json when it rebuilds the registry)
json.dump({'objects': add}, open(os.path.join(os.path.dirname(__file__), 'objects.add.json'), 'w'), indent=1)
print(len(PROPS), 'district props')
