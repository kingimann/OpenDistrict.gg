# OpenDistrict · Walkable casino

Extract this folder and open **index.html** in a current browser. There is no build step. The separate single-file edition includes the same assets and works offline.

### Explore

- Walk with WASD or the arrow keys. Hold Shift to run. On touchscreens, drag to steer and drag farther to run.
- Click or tap the floor to walk around furniture. Selecting a destination starts the walk and the interaction. Press Esc to cancel an automatic walk.
- Press E or tap the nearby prompt to interact. Esc leaves the current table or closes a panel.
- Use M for the directory and Z for room, close and overview cameras. The person button changes the player outfit. The speaker enables music and effects.
- Try a complimentary drink at the bar, visit the cashier for directions, sit on the sofa, try the reels or listen to the piano.

Blackjack and roulette show sample rounds. The slots animate the reels. The preview has no wagers or account transactions. Other guests walk preset routes offline. An online session requires a connection to the host game's multiplayer service.

### Handoff for Claude

> Reuse this folder as a casino room in OpenDistrict. Keep the feet anchors, depth order, click targets and collision geometry together. Plug the existing character renderer into the rig and seated pose functions. Connect the casino:table event to the game's blackjack and roulette screens. Restore the player's floor position when they exit a table. Use the game's existing session for other players and leave all balance or reward logic in the host game.

### Files

| File or folder | Role |
| --- | --- |
| index.html | Controls, layout and scene entry |
| world.js | Authoritative room layout, actors, obstacles, destinations and patrols |
| map.json | Portable export of the same layout for tools and other engines |
| walk.js | Furniture clearance, sliding, visibility graph and path search |
| lobby.js | Main loop, camera, input, animation, ambient sound and integration hooks |
| tables.js | Self-contained table presentations using the table art |
| assets.js | Relative asset paths for offline loading |
| assets/hall | Floor, wall details, furniture, tables and signs |
| assets/people | Seven character sheets and four seated poses |
| assets/tables | Table close-ups, cards, chips, dealer and wheel layers |
| assets/audio | Original lounge loop and eight short sounds |

### Room coordinates

The 1600 × 1200 world uses a top-left origin. Characters spawn at (800, 598). Points represent feet. Unscaled room props are centered at the bottom. A prop's z value determines paint order against character foot height. Obstacles use center x, center y, half width and half height. Navigation adds 14 horizontal and 10 vertical units for foot clearance. Hits in areas use left, top, width and height. The tx and ty fields are walk-to positions.

Walking sheets have 12 columns and eight rows. Read the directions in the order S, SE, E, NE, N, NW, W, SW. A 136 × 208 cell has a foot pivot at (68, 192). Columns 0 through 3 are idle. Columns 4 through 11 follow distance traveled for one stride. The 168 × 216 seats use a hip pivot at (84, 144). Preserve these anchors when swapping player art.

### Host integration

The browser exposes window.CasinoLobby after the artwork loads. The sample table scene opens only if the host leaves the table event uncanceled.

```js
// Host example. openGameTable is supplied by the existing game.
window.addEventListener('casino:table', async event => {
  event.preventDefault()
  try {
    await openGameTable(event.detail.id)
  } finally {
    window.CasinoLobby.returnToFloor()
  }
})
```

The detail has id, x, y and skin. The table IDs are blackjack and roulette. Additional CustomEvents include casino:character, casino:reels, casino:sit, casino:leave and casino:drink. The preview's table artwork uses its own fixed cast.

```js
const room = window.CasinoLobby
room.walkTo('lounge')
const pose = room.state()
room.setGuest('visitor-7', {
  x: 840, y: 600, direction: 2, skin: 'lady', seat: false
})
// When the visitor leaves
room.removeGuest('visitor-7')
```

Send the x, y, direction, skin and seat fields from state() using the game's room session. For each other player, pass an updated snapshot to setGuest(id, pose). The renderer interpolates motion between updates. Remove a disconnected guest with removeGuest(id). No transport or remote account service is bundled. The room works locally without a connection.
