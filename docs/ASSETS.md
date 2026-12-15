# Object art (asset library) and how it gets into the game

The owner supplied two asset packs ("OpenDistrict asset pack", "Expanded Directional Library": draft sprites and
concept sheets). The tools in `tools/assets/` turn them into game sprites; `client/art/objects/` holds the result and
its registry `objects.json`; `client/src/objects.ts` places them in any 2.5D scene.

## Pipeline (tools/assets)

1. `clean.py PACK OUT`: the packs' draft crops and new cuts (`cuts.json`, `cuts_pack.json` from `locate.py`) from the
   source sheets: plain backgrounds flooded out from the edges, sheet 1's painted checkerboard removed (also under
   shadows and behind glass where its 8 px grid can be told apart), only the object kept (neighbours cut into the crop
   go), trimmed. Not yet good enough for production on sheet 1 (see docs/ASSET_REQUEST.md).
2. `extract_dir.py LIB cuts_dir.json OUT`: cuts from the directional library's sheets (plain backgrounds: cleaner).
   Vehicles: only the views facing the camera exist (no rear views), so the walk's street is one-way.
3. `registry.py CLEAN GAMEDIR`: copies the chosen sprites into `client/art/objects/<category>/` and writes
   `objects.json`: size, foot anchor (the sprite's lowest point = the front corner of its footprint), scale ("width":
   spans its footprint on screen; "height": so many character heights), footprint (floor tiles; collision and depth
   order), solid, interaction, places, facing.
4. `contact2.py DIR OUT.png`: a contact sheet on dark and magenta, to check every sprite by eye.

## In the game

`objects.ts`: `loadObjects()`, `drawObject(ctx, id, x, y, view)` (false until loaded: scenes draw their own stand-in
meanwhile), `footprintOf(id, x, y)` for depth order. Used by the walk mini-game (walkgame.ts) for buildings,
vehicles and street props.
