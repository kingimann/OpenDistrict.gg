# The phone layout: a tab bar (2026-12-15)

The owner: "For mobile version we need to make the navigation more app like".

On a narrow screen (640 px or less), once signed in, the game is laid out like an app (`client/src/tabbar.ts`):

* **A tab bar along the bottom** with five tabs: **Map**, **Bag** (the inventory), **Empire** (the overview; a red dot
  when the daily reward is waiting), **Phone** (with its unread count) and **More**. The tab for what is on screen is
  lit. Tapping a tab you are already on goes back to its first screen (Empire: the overview).
* **More** is a full-screen sheet of every section of the game menu, grouped as in the desktop sidebar (Character,
  Empire, Operations, Money, Assets, Power, Social), with each section's dot, and an **Account** list: My properties,
  Transactions, Leaderboard, Profile, What's new, Full screen and Sign out (the ☰ menu's items).
* **Screens, not windows.** The game menu fills the screen above the bar, with no strip of tabs and no close button: the
  bar is how you move between screens. A section opened from More has a back arrow to More.
* **Back** (the phone's button or gesture) goes back one screen: from a section opened from More to More, and from
  anything else to the map.
* **Out of the way**: the floating buttons the tabs stand in for (bag, empire, phone, training) and the ☰ button are
  gone; the map keeps its own (find me, the map key, go home). While the bar shows, the page ends above it
  (`body.tabbed`), so the hotbar, toasts, cards, sheets and the map's attribution all sit above the bar.
* Toasts no longer catch taps or drops (they are messages only), so one over the inventory does not get in the way.

The tabs hold no game logic of their own: they press the buttons and pick the sections the other modules already
have, and follow what is showing to light the right tab. A desktop is unchanged.

Tests: `tests/browser/tabbar.js` (the five tabs, each screen and its lit tab, More's sections and account items, the
back arrow and the phone's Back, everything above the bar, a desktop without it). The other phone browser tests go
through the tab bar or More where a phone has no button.

## The buttons on the side (`client/src/siderail.ts`)

The round buttons along the right of the map are one column (`#siderail`), packed from the bottom. From top to bottom:

* the game's: empire, training, phone, bag;
* a gap;
* the map's: zoom, go home, map key, find me.

A hidden button takes no room, so there are no holes. With the side panel open on a wide screen, the column moves to
the panel's left instead of showing through it. On a phone, the tab bar stands in for the game's buttons, and the
bottom sheet covers the map's.

Before, each button was fixed at its own height on the screen. Hidden ones left holes, they came in no order, and the
zoom buttons alone moved aside for the panel.

## The inventory on a phone

The pockets are the hotbar's cells, so the floating hotbar is hidden while the inventory is open. Before, it covered
the pockets. The figure is smaller (at most 240 px, 30% of the height), so the pockets and the clothes with room show
without scrolling, even with Safari's bars. The tip names what a touch screen does: hold, then drag to move; hold
still for the menu (turn, split, drop).
