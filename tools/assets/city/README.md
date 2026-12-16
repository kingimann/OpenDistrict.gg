# OpenDistrict • City Kit
Use this pack to populate the existing world. From the extracted CityKit folder run node install.cjs /path/to/OpenDistrict.gg on a clean branch. Review the diff. The script adds a city folder in client/art/objects and merges objects.add.json into the existing objects.json. Keep this addendum in the registry build process if re-generating it. The Roadside pack is optional.

## Scene format
Read maps/Junction.json and maps/Safehouse.json. All coordinates are metres, x and y follow the game axes. These are example visual layouts. Load the object registry through client/src/objects.ts. Draw ground in JSON order, followed by objects and actors sorted by depth. Every object is placed by centre. Draw with drawObject(ctx,id,x,y,view,{shadow:false}). The shared camera uses TW, TH=TW/2, ZH=.56*TW. Use footprintOf for solid props and fade occluding roofs. The PNG margins are transparent. Do not trim or recenter. Buildings are exterior facades with a separate interior scene to load on entry. There is one view per sprite. Don't rotate upright objects as if they were floor decals.

## Floor
Ground art is straight overhead. Load art/objects/city/ground.json. Resolve each file relative to art/objects/city/. See floor.ts for the projection. Ground x and y are the minimum corner. Size overrides the catalogue's default side length. Turn is clockwise in quarter turns. Rotate decals before projection. Use a surface as the base and draw markings and decals on top. For modular 8 m roads the suffix lists connecting edges in n,e,s,w order. North is negative y and east is positive x. Match opposite edges. road_court is the enclosed pad. The curb on the default sidewalk tile faces positive y. Terrain surfaces repeat. Do not repeat individual damage decals as textures.

## Gameplay
Interaction tags are suggestions, not handlers. Use stable placement IDs for saved loot. Change _closed to _open when searched and _whole to _damaged or _broken with durability. These variants keep the same anchor. Use the broken definition's collision flag. Ground decals and the rug render behind actors. Split doorway collisions into the two end posts, 0.74 m wide each. Add pump colliders at the gas station canopy if traversable. Support sitting, entering, trading and searching with the project's existing systems. Check pathfinding and exits before shipping a generated map.

The contact sheets and scene previews have labels for browsing only. All gameplay sprites are unlabelled.
