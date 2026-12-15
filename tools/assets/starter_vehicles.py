# The Starter Batch's vehicles (OpenDistrict_2D_Starter_Batch.zip, the owner's): already cut out on transparency.
# Trimmed to what is drawn and written to client/art/vehicles/ with vehicles.json: each picture's model, which way its
# nose points on the screen (lr: lower right = +x in the scenes; ul: upper left = -x; ll: lower left = +y; ur: -y)
# and its size. Usage: python3 -I tools/assets/starter_vehicles.py <unzipped batch> <game root>
import json, os, sys
from PIL import Image
SRC, GAME = sys.argv[1], sys.argv[2]
OUT = os.path.join(GAME, 'client/art/vehicles')
os.makedirs(OUT, exist_ok=True)
CARS = {   # file: (model, face)
    'sedan_white_lr.png': ('sedan', 'lr'), 'sedan_blue_ul.png': ('sedan', 'ul'), 'sedan_blue_ur.png': ('sedan', 'ur'),
    'sedan_white_ll.png': ('sedan', 'll'), 'pickup_ll.png': ('pickup', 'll'), 'suv_ul.png': ('suv', 'ul'), 'taxi_ur.png': ('taxi', 'ur'),
}
reg = []
for f, (model, face) in CARS.items():
    im = Image.open(os.path.join(SRC, f)).convert('RGBA')
    im = im.crop(im.split()[3].getbbox())
    name = f.replace('.png', '')
    im.save(os.path.join(OUT, name + '.png'), optimize=True)
    reg.append({'id': name, 'file': name + '.png', 'model': model, 'face': face, 'colour': name.split('_')[1] if model == 'sedan' else model, 'w': im.width, 'h': im.height})
json.dump({'note': 'From the owner\'s Starter Batch (tools/assets/starter_vehicles.py). face: where the nose points on the screen.', 'vehicles': reg},
          open(os.path.join(OUT, 'vehicles.json'), 'w'), indent=1)
print(len(reg), 'vehicles')
