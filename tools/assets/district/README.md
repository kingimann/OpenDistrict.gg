# OpenDistrict kit for Claude

## Map art
Copy props, tiles and edges into a new client/art/district folder. Register assets using the project's current loader. Props are individual 536 px transparent PNGs exported from smaller atlas cells. Scale each to its footprint. The rear buildings are alternate designs. Check alignment before pairing with existing fronts. The seven square ground textures are 512 px. Use them as repeating fills, projected onto your ground plane.

Edge sprites are 512 × 640. Place their pixel (256,256) on the tile centre. Adjacent centres are offset by (256,128) and (-256,128). Sort by x+y. Add the flags below for every exposed side, then load edges/KIND-SUM.png.

| Screen edge | Neighbour | Flag |
|---|---|---|
| upper right | y-1 | 1 |
| lower right | x+1 | 2 |
| lower left | y+1 | 4 |
| upper left | x-1 | 8 |

For example wall-3.png joins the two right edges. Cliff faces drop on the camera-facing sides and the far edges show a grass lip. Use cliff and wall masks on land. Use water masks on water cells bordering land. Use water-0 for open sea. Extend the background across the visible viewport plus a tile on each side. Keep the existing collision limits, extraction gaps, spawn points and separate room floors. Draw the scenery behind gameplay and fade foreground walls when they obscure a player. Edges.png shows three sample layouts. Map placement is left to the level designer.

## Optional zombie changes
Based on kingimann/OpenDistrict.gg revision d02c5c1. From the repository root run git apply --check with the path to zombie.patch. If clean, run git apply with the same path. Otherwise merge the hunks into the newer game.ts. Copy zombie/client into client, preserving its subfolders. Rebuild with npx tsc -p tsconfig.json. Serve the new PNG alongside the existing zombie sprites.

The canvas rig uses the eight original head views and a simpler procedural body. A direct mouse hit removes a limb for 10 HP or ends the zombie on a head hit. Ordinary hits retain the game damage. One missing leg gives 57 percent speed and two give 29 percent. Each missing arm adds 35 percent to attack cooldown. Touch keeps directional assistance. Snapshot field 7 stores the missing-part mask. Use matching client versions. Guest hits rely on the existing trusted peer model. Validate guest claims independently before competitive use.

Test in a local match and with two clients. Check near walls, overlapping targets, all directions, a late join, body searching and wave rewards.

## In this repository
The pictures are in client/art/district (props, tiles, edges), converted to WebP (quality 88) to cut them from 18 MB to 2.7 MB: read edges/KIND-SUM.webp for edges/KIND-SUM.png. tools/assets/district/register.py registers the props as "district.<name>" in client/art/objects/objects.json with footprints chosen there (the pictures carry none), and writes objects.add.json for registry.py. The zombie patch is applied (client/src/extract/zedRig.ts, client/art/people/zed-heads.png).
