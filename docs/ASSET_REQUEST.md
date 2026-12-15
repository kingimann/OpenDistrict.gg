# Art request for OpenDistrict (for the artist / image generator)

Everything below is what the game needs from the art so it can be used as it is, without cleaning. It comes from
going through the "OpenDistrict asset pack" and the "Expanded Directional Library" sprite by sprite.

## 1. How every file must be delivered

1. **One object per PNG, real transparency.** A true alpha channel. No checkerboard drawn into the picture (the current
   sheets have a grey and white checkerboard painted in, which shows through glass, under shadows and in gaps), no
   coloured backdrop, no labels, no borders, no frames, no text captions.
2. **Nothing else in the picture.** No slice of the next object at the edges, no grass, pavement or base plate under
   the object (the game draws its own ground). Keep 4 px of empty space round the object.
3. **No drop shadow on the ground.** The game draws a soft contact shadow itself. Shading on the object is fine.
4. **Glass is see-through.** Windows, shelter panels, display cases: partly transparent pixels (alpha around 40-60 %),
   not glass painted over a checkerboard.
5. **Large enough.** Draw everything at the same pixel density: **100 pixels per metre** (a 1.75 m person is 175 px
   tall). So a car (4.5 m long) is about 450 px across, a bench about 160 px, a lamp post (4 m) about 400 px tall, an
   item icon about 128 px. The vehicles in the current library are only about 55 px wide and blur when shown.
6. **Same camera for all.** True isometric, 2:1 (the floor's grid lines go 2 px across for 1 px up, about 26.6°),
   seen from above at the same height as the existing character art. Light from the upper left, soft.
7. **Same style as the character.** The rounded, soft, toy-like 3D look of the player character (the man and the woman
   in the orange shirt and teal top): rounded edges, smooth shading, warm colours. Not flat or blocky.

## 2. Directions (the game's camera)

The game's streets run **from the upper left to the lower right** of the screen; building fronts face **the lower
left** (toward the viewer).

* **Vehicles: 4 views each**, as separate files. Nose to the lower right (driving down the street, front and right
  side visible), nose to the upper left (driving up the street: **rear** and left side visible), nose to the lower left,
  nose to the upper right (rear visible). The current library has only front views, so cars driving away cannot be
  shown (the game's street is one-way for now because of this). Do not mirror: the lettering, lights and liveries must
  read correctly.
* **Furniture and street objects that are not round** (benches, shelters, counters, desks, beds, sofas, ATMs, shelves,
  fridges, vending machines): 2 views, front to the lower left and front to the lower right.
* **Round or symmetric things** (bins, hydrants, cones, lamp posts, trees, plants): 1 view is enough.

## 3. What the game needs (by place)

### Street
* Cars: sedan, SUV, pickup, taxi (with "TAXI" roof sign), police car, ambulance, van, box truck, city bus (12 m,
  with windows, doors and a route number display). 4 views each (above).
* Bicycle **with a rider pedalling**: 8 frames of animation, 4 directions; motorbike with rider (2 frames, 4 directions).
* A person holding an umbrella: the umbrella as a separate overlay the game can put in a character's hand (open, seen
  from the game's camera), in 4 colours.
* Building fronts that can be lined up along a street: facade pieces 3 m, 6 m and 9 m wide, 1 to 5 storeys, each with
  ground-floor variants (shop front with a blank sign board for the game to write the shop's name on, door, garage
  door, bank entrance with columns, café with awning), plus corner pieces and roof edges. In brick, painted render,
  glass office, warehouse metal, old town stone. The complete buildings in the library (bank, apartment, storefront,
  restaurant, garage, warehouse, office, clinic, factory) are good for the style but come with their own base and
  grass and only one size.
* Road and pavement tiles exactly 2:1 diamonds (e.g. 200 x 100 px for a 2 m tile): asphalt, lane line, zebra crossing,
  pavement slabs, kerb edge, grass, manhole, drain.
* Street furniture (1 view unless not round): street lamp (modern and cast iron), traffic light (3 versions: red,
  amber, green lit), pedestrian signal (walk / don't walk lit), stop sign, no entry, parking sign, bus stop sign, one
  way sign (arrow both ways), street name sign with a **blank** plate (the game writes the real street name), bus
  shelter (glass see-through), bench, litter bin, recycling bin, dumpster (lid closed and lid open), mailbox, fire
  hydrant, traffic cone, road barrier, bollard, bike rack, parking meter, newspaper box, phone box, planter, hedge,
  three trees (round, pine, blossom), puddle (flat, semi-transparent).
* Animals: dog walking (8 frames, 2 directions) and sitting wagging (4 frames); cat sitting (tail flick, 4 frames);
  pigeons pecking (4 frames) and flying off (4 frames).

### Bank interior
Teller counter (3 windows, each with glass partition and window number), ATM, vault door (round, on a wall), loans desk
with computer, office chair, visitor chair, waiting bench, queue posts with rope, water cooler, leaflet stand, rates
board (blank, the game writes on it), wall clock, potted plants, security camera.

### Store interior
Checkout counter with till, shelves (empty, and stocked: groceries, drinks, snacks), drinks fridge, freezer chest,
bakery display case, coffee machine, shopping basket, shopping cart, price tags.

### Gym interior
Bench press with bar, treadmill, rowing machine, dumbbell rack, squat rack, punching bag, exercise mat, water fountain,
mirror wall, lockers. (The player trains here: the equipment is where they stand to train.)

### Apartment and workplace
Bed, bunk bed, sofa, armchair, coffee table, TV on a stand, dining table and chairs, kitchen counter, fridge, stove,
microwave, wardrobe, dresser, bookcase, desk with computer, office chair, filing cabinet, plant, rug.

### Walls and floors for interiors
Wall segments for the **left** wall and the **back** wall of a room (they face different ways), 1 m and 2 m wide,
3 m tall: plain, with window, with door, with shop window; skirting and cornice. Floor tiles as 2:1 diamonds: wood,
marble, tiles, carpet, concrete.

### Items (inventory icons)
128 x 128 px, centred, the item's own shadow only: cash, coins, money bag, wallet, debit card, credit card, ID card,
keys, phone (4 models), food and drinks (burger, pizza, fries, donut, coffee, soda, water, chips, sandwich), bandage,
first aid kit, tools (screwdriver, flashlight, lock picks), clothes (cap, hoodie, jeans, sneakers, jacket,
backpacks, duffel bag), watch, necklace, laptop, headphones, study books, dumbbells.

## 4. Fixes to the current pictures (if they are kept)

* **Checkerboard still showing:** street bench, bus shelter (through the glass and under it), dumpster, blue mailbox,
  bunk bed (between the rails), office desk (under the desk), headphones (inside the band), street name sign,
  streetlight, tree, planter, billboard.
* **Pieces of neighbouring objects in the crop:** armchair (corner of a table), dining set, red mailbox (mostly the
  hydrant beside it), hydrant (the mailbox), cone, fries (donut), envelope (folder), folder (notebook), water (chips),
  police car (side of the next car), freezer (edge of the vending machine), microwave.
* **Cut off:** streetlight (only the pole), street name sign (top cut), small tree (a label above it).
* **Dark background left:** double drinks fridge.
* **Grouped, need separating:** sofa with coffee table, bed with nightstand, office desk with chair and plant.

## 5. With each file, a line of data

`id, file, width px, height px, foot point px (where the object touches the ground: the front corner of its
footprint), footprint in metres (width x depth), height in metres, facing (lower left / lower right / ...), animation
frames if any.`
