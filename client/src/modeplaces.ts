// The game's three big modes as places in the city (server migration 111; owner, 2026-12-18: "i want zombies,
// extraction and casino to be in on map where user walks to goes to"): the Grand Casino downtown, the Quarantine Zone
// up in the industrial north and The Yard at the docks. Each is a place on the map like a bank or a gym (a venues row,
// kinds 'casino', 'zombies' and 'extraction'), drawn bigger than the rest and named from mid zoom (map.ts
// drawModePlaces). Its card says "Walk there" until the player stands within reach (places.reach_m, 40 m, the same as
// for every place), then "Go in", which opens the mode's own page: casino.html, or the lobby of zombies.html or
// extraction.html, where the player picks the map and who they play with.
//
// Coming back: going in remembers the place in this tab (sessionStorage), and the next time the map page loads, by
// whatever way the player leaves the mode (its Back button, the lobby's ✕ or Esc, the end-of-run screen; all of them
// go to "./"), the map opens on that place with its card showing, where the player still stands. A note older than a
// few hours is dropped, so a stale one never moves the map.

// What each mode place is: the page it opens (only these three pages; a page named by the server for some other kind
// is not followed), the button on its card, and a line for the card.
export interface ModeInfo { page: string; go: string; line: string }
export const MODE_KINDS: Record<string, ModeInfo> = {
  casino: { page: "casino.html", go: "Go in", line: "Roulette, blackjack and the daily prize wheel. The bets are your own cash." },
  zombies: { page: "zombies.html", go: "Enter the zone", line: "Endless zombie waves. Pick a map, survival or practice, solo or with friends." },
  extraction: { page: "extraction.html", go: "Go in", line: "Pick a map and your squad, grab what you can, get out before the clock runs out." },
};
export const isModeKind = (kind: string): boolean => Object.prototype.hasOwnProperty.call(MODE_KINDS, kind);

// A mode place as GET /api/places/city/world lists it ('modes', migration 111).
export interface ModePlace { id: number; kind: string; name: string; page?: string | null; lon: number; lat: number }

const KEY = "ow.mode.return";
const KEEP_MS = 6 * 3600 * 1000;

// Goes into a mode place: remembers it for the way back, then opens its page.
export function enterMode(p: ModePlace): void {
  const info = MODE_KINDS[p.kind];
  if (!info) return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ id: p.id, kind: p.kind, name: p.name, lon: p.lon, lat: p.lat, at: Date.now() }));
  } catch {
    // storage blocked: the way back opens the map where the player stands, as before
  }
  location.href = new URL(info.page, document.baseURI).href;
}

// The place the player came back from (once: the note is dropped as it is read), or null.
export function takeReturn(): ModePlace | null {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as ModePlace & { at: number };
    if (!isModeKind(r.kind) || !Number.isFinite(r.lon) || !Number.isFinite(r.lat) || Date.now() - r.at > KEEP_MS) return null;
    return { id: r.id, kind: r.kind, name: String(r.name ?? ""), lon: r.lon, lat: r.lat };
  } catch {
    return null;
  }
}
