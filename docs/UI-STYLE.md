# UI v2, "Night Shift": style note

A preview theme (`client/ui-theme.css`). It keeps the game's current colours and gives them new shapes taken from the
game's own art. To turn it on, open the game with `?ui=v2`. To turn it off, use `?ui=v1`. The choice is kept on the
device (localStorage `openwar.ui`). While it is on, `<html data-ui="v2">` is set, and every rule in the theme is
scoped to that attribute.

The owner chose "new style, in blue": the shapes, type and details of the first draft, in the game's current navy and
teal (not burgundy and brass).

Done: the title screen, the city HUD (top bar, vitals, hotbar, Locate and map buttons, chat button, the phone tab
bar), sign-in, the property card, the game menu with the inventory, the settings panel, toasts, the confirm dialog,
and the open chat.

## Where it comes from
- **Colours:** the current UI (`client/style.css`, the "Glass" tokens): dark navy panels (rgba(24, 30, 40)), the teal
  accent `#4fd1c5`, cool light text, and gold for the DISTRICT word. The map's dark land (`#1c2025`) and teal water
  sit well with them.
- **Shapes:** the Grand Casino (`client/art/casino`). Its carpet panels are framed with double lines and carry a
  diamond lattice. Its counter and sign carry a sunburst fan.
- **Feel:** the chibi characters (`client/art/outfit8`): soft, rounded and toy-like. Buttons are chunky and press
  down, corners are soft, and the map buttons are round medallions.

## Palette
| Token | Value | Use |
| --- | --- | --- |
| navy 900 to 500 | `#0f141b` `#151c26` `#1d2734` `#263344` `#2f4256` | panels (solid, no blur), secondary buttons |
| accent / hi / lo / deep | `#4fd1c5` `#8ff0e6` `#2fa89d` `#17635c` | main buttons (Play, Save, OK), the picked slot, active tabs, frame lines, labels |
| ice / mist / slate | `#f2f6fa` `#b5c0cc` `#8592a0` | text, secondary text, faint text |
| logo gold | `#e2b54f` | the DISTRICT word and the guest badge only (as in the current UI) |
| green | `#2f8a63` / `#8ad8a8` | money in, good news |
| red | `#b8312f` / `#ff9483` | danger, sign out, problems |
| wells | `#0c131a` to `#18242f` | the sunken slots of the hotbar and the inventory |

## Type
- **Limelight** (SIL OFL, 23 KB, `client/fonts`): the wordmark only. It is an Art Deco display face that matches the
  casino sign.
- **Josefin Sans** (SIL OFL, 28 KB, variable 400 to 700): headings, labels, buttons and numbers. It is a geometric
  1920s sans like the lettering on the casino tables. Labels use spaced capitals.
- **Body text:** the system UI face, rounded where the device has one (`ui-rounded` on Apple devices).

## Shapes, borders, shadows
- **Panels:** solid navy with a very faint teal diamond lattice. A teal hairline borders each panel, with a second
  inset hairline 3 to 4 px inside it, like the casino's double-line frames. Corners are soft (12 to 20 px).
  There is no glass blur, which also saves frame rate over the moving map.
- **Buttons:** chunky, with a solid lip under them that they press down into. The main action is teal with dark text.
  Secondary buttons are navy, with a teal hairline. There are no pills.
- **Round map buttons** (Locate, the map key, home, chat): medallions with an inset teal ring.
- **The hotbar:** a navy tray with dark wells sunk into it. The picked slot has a lit teal ring. On a phone it is two
  trays (the slots, and the hands above them).
- **Inventory items:** light cards, like playing cards, in dark wells. A thin colour bar along the bottom of each card
  shows its rarity.
- **Close buttons:** a dark round coin with a drawn cross.
- **Toasts:** a framed plaque with a round coin icon (teal for information, green for good news, red for problems).
  On a big screen they sit centred above the hotbar. On a phone they run along the top, under the level, clear of the
  vitals and the chat button.
- **Shadows:** deep, with a 2 to 4 px solid drop under raised things.

## Icons
Line icons drawn on a 24 px grid at a 2 px stroke with round caps, in teal or light ice. They follow the game's
existing SVG symbol set. Emoji used as icons are replaced with drawn SVGs: the chat button, and the chat's settings,
close, emoji and send buttons. The emoji stay in the markup with class `ui1e` and show only in the old look, so the
two looks can be compared. The chat's emoji picker and quick emotes are content, so they stay as emoji.

## Motion
The game's existing motion stays: short ease-outs, and buttons that drop 2 to 3 px when pressed. A soft glow on the
picked slot and the active tab is the only shimmer. `prefers-reduced-motion` is respected.

## Ornament
A small Deco sunburst fan, from the casino's counter and sign, crowns the title card, the sign-in and the confirm
dialog. A small diamond marks the active section and tab.

## Not covered yet
- The place card, the person card and the map key.
- The daily rewards and the other empire screens. They pick up the tokens, but nobody has reviewed them.
- The raid and zombie HUDs (`client/src/extract/game.ts`).
- The casino scenes.
- The deploy: `.github/workflows/pages.yml` and `tools/package.sh` do not copy `ui-theme.css` and `client/fonts` yet.
