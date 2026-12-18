# UI v2, "Grand Hall": style note

A preview theme (`client/ui-theme.css`) drawn from the game's own art, not from a UI kit. To turn it on, open the game
with `?ui=v2`. To turn it off, use `?ui=v1`. The choice is kept on the device (localStorage `openwar.ui`). While it is
on, `<html data-ui="v2">` is set, and every rule in the theme is scoped to that attribute.

Status: the title screen and the city HUD are done, as a checkpoint for the owner to approve. The other screens come
after that.

## Where it comes from
- **The Grand Casino** (`client/art/casino/floor/hall`, `table.webp`): an Art Deco hall with burgundy carpet panels,
  mahogany counters, brass trim and sunburst fans, panels framed with double lines, a diamond lattice in the carpet,
  and green felt.
- **The characters** (`client/art/outfit8`): chibi proportions, soft rounded forms, warm skin, gentle top-lit shading.
- **The map** (`client/src/map.ts`): dark blue-grey land (`#1c2025`), warm yellow main roads (`#e2a33c`), teal water.
  The burgundy and brass sit on it the way the casino's carpet sits on its dark marble (`#1c212b`).

## Palette (sampled from the art with PIL)
| Token | Value | Source |
| --- | --- | --- |
| wine 900 to 500 | `#1c0e11` `#261216` `#34181d` `#4a2027` `#6a2832` | burgundy carpet `#722933`, runner `#832733`, darkened so panels stay quiet over the map |
| mahogany | `#53200f` | bar counter wood (hotbar tray) |
| brass / hi / lo / deep | `#eaa93a` `#fbd27a` `#b07624` `#6b4214` | CASINO sign and trim (`#efa522` to `#fbbc5a`) |
| felt / felt-hi | `#2f8a63` `#8ad8a8` | blackjack felt `#25825f` (good news, income) |
| well | `#132327` | teal carpet panels `#1b343a` (sunken slots) |
| lacquer | `#b8312f` | red sofa `#750a10`, lifted (danger, alerts) |
| ivory / taupe / dust | `#f7e9cd` `#c9ae8c` `#8f7864` | warm lamp light on cream (text, secondary, faint) |

The look has no teal accent and no cold greys. Every neutral colour is warm.

## Type
- **Limelight** (SIL OFL, 23 KB, `client/fonts`): the wordmark only. It is a 1920s Deco display face that matches the
  CASINO sign.
- **Josefin Sans** (SIL OFL, 28 KB, variable 400 to 700): headings, labels, buttons and numbers. It is a geometric
  vintage sans like the INSURANCE lettering on the table. Labels use spaced capitals.
- **Body text:** the system UI face, rounded where the device has one (`ui-rounded` on Apple devices). It is readable
  at small sizes on every phone.

## Shapes, borders, shadows
- **Panels:** solid wine with a faint brass diamond lattice (the carpet), never blurred glass. A brass hairline
  borders each panel, with a second inset hairline 3 to 4 px inside it, like the carpet's double-line frames. The
  corners are softly rounded (12 to 20 px), like the chibi forms.
- **Buttons:** chunky, with a solid "lip" shadow under them that they press down into. The main action is a brass
  bar with dark mahogany text. Secondary buttons are wine, with a brass hairline. There are no pills.
- **Round map buttons** (Locate, the map key, home, chat): brass medallions with a ring inset, like the brass rail
  posts and chip edges.
- **The hotbar:** a mahogany tray with dark teal "felt wells" sunk into it. The picked slot has a lit brass ring.
- **Shadows:** deep and warm-black, with a 2 to 4 px solid drop under raised things, so they read as objects in the
  game world.

## Icons
Line icons drawn on a 24 px grid at a 2 px stroke with round caps, in brass or ivory. They follow the game's existing
SVG symbol set. Emoji used as icons (such as the chat button) are replaced with drawn SVGs. The emoji stay in the
markup with class `ui1e` and show only in the old look, so the two looks can be compared.

## Motion
The game's existing motion stays: short ease-outs, and buttons that drop 2 to 3 px when pressed. A soft glow on the
picked slot and the active tab is the only shimmer. `prefers-reduced-motion` is respected.

## Ornament
A small Deco sunburst fan, an inline SVG taken from the casino's counter and sign, crowns the title card. A brass
diamond marks the active tab. Ornament is kept to those two places.
