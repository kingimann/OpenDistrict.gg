// Controls the player can change (owner: "add bindable controls, so the user can change the controls to their liking").
// Each action has a default key (the one the game is written against) and the player's own key, kept in the browser.
// A scene reads its keys through translate(): the key pressed becomes the default key of the action it is bound to, so
// the game's own checks (keys.has("w"), k === "e"...) stay as they are. Arrow keys, Space, Escape, Tab and the hotbar
// digits keep working as before.
export type Action = "up" | "down" | "left" | "right" | "sprint" | "use" | "takeall" | "reload" | "rotate" | "inventory" | "swap" | "crouch" | "prone" | "dive" | "jump" | "throw" | "pause" | "zoomin" | "zoomout";
export const ACTIONS: ReadonlyArray<{ a: Action; label: string; def: string }> = [
  { a: "up", label: "Move up", def: "w" }, { a: "down", label: "Move down", def: "s" },
  { a: "left", label: "Move left", def: "a" }, { a: "right", label: "Move right", def: "d" },
  { a: "sprint", label: "Sprint", def: "shift" }, { a: "use", label: "Search, use, doors", def: "e" },
  { a: "takeall", label: "Take all (open stash)", def: "f" },
  { a: "reload", label: "Reload", def: "r" }, { a: "rotate", label: "Turn build", def: "t" }, { a: "inventory", label: "Inventory", def: "i" },
  { a: "swap", label: "Swap weapon", def: "g" }, { a: "crouch", label: "Crouch", def: "z" },
  { a: "prone", label: "Prone / crawl", def: "x" }, { a: "dive", label: "Dive", def: "b" }, { a: "jump", label: "Jump", def: "j" },
  { a: "throw", label: "Throw", def: "c" }, { a: "pause", label: "Pause", def: "p" },
  { a: "zoomin", label: "Zoom in", def: "=" }, { a: "zoomout", label: "Zoom out", def: "-" },
];
// keys that cannot be given to an action (they close things, or are the hotbar)
const RESERVED = new Set(["escape", "tab", "enter", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "meta", "control", "alt", "contextmenu"]);
const KEY = "ow.keys";

let binds: Partial<Record<Action, string>> = (() => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Record<Action, string>>; } catch { return {}; }
})();
// A player who had already given J to another action: the jump takes a spare key instead, so no key does two things
// (the same for the throw, added later on C: a player who had given C to something else gets a spare key for it)
for (const late of ["jump", "throw"] as const) {
  const def = ACTIONS.find((a) => a.a === late)!.def;
  if (binds[late] || !Object.entries(binds).some(([a, k]) => a !== late && k === def)) continue;
  const used = new Set(ACTIONS.filter((a) => a.a !== late).map((a) => binds[a.a] ?? a.def));
  const spare = [..."jkhlucvymn,./;"].find((k) => !used.has(k));
  if (spare) binds[late] = spare;
}
const save = (): void => { try { localStorage.setItem(KEY, JSON.stringify(binds)); } catch { /* private mode */ } };

export const keyOf = (a: Action): string => binds[a] ?? ACTIONS.find((x) => x.a === a)!.def;
export const reserved = (k: string): boolean => RESERVED.has(k);

// The key pressed (KeyboardEvent.key, lower case) as the game knows it: the default key of the action bound to it;
// null when it is a default key whose action now has another key (so it does nothing); else itself.
export function translate(k: string): string | null {
  for (const x of ACTIONS) if (keyOf(x.a) === k) return x.def;
  if (ACTIONS.some((x) => x.def === k)) return null;
  return k;
}
// Gives an action a key; the action that had it takes this one's old key (a swap, so nothing is left without one).
export function setKey(a: Action, k: string): boolean {
  if (RESERVED.has(k)) return false;
  const old = keyOf(a), other = ACTIONS.find((x) => x.a !== a && keyOf(x.a) === k);
  binds[a] = k;
  if (other) binds[other.a] = old;
  for (const x of ACTIONS) if (binds[x.a] === x.def) delete binds[x.a];
  save();
  return true;
}
export function resetKeys(): void { binds = {}; save(); }

// How a key is written for people
export function keyLabel(k: string): string {
  const names: Record<string, string> = { " ": "Space", shift: "Shift", arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→", backspace: "Backspace", capslock: "Caps Lock", "=": "=", "-": "−" };
  return names[k] ?? (k.length === 1 ? k.toUpperCase() : k[0]!.toUpperCase() + k.slice(1));
}

// The key of a keyboard event as bindings write it ("f", " ", "shift", "arrowup", "="); the plus key counts as "=".
export function keyName(e: KeyboardEvent): string {
  const k = e.key === " " ? " " : e.key.toLowerCase();
  return k === "+" ? "=" : k;
}
// Whether this key event is the player's key for the action (the arrow keys move too, unless given to something else).
const ARROW: Partial<Record<Action, string>> = { up: "arrowup", down: "arrowdown", left: "arrowleft", right: "arrowright" };
export function isKey(e: KeyboardEvent, a: Action): boolean {
  const k = keyName(e);
  if (keyOf(a) === k) return true;
  const arrow = ARROW[a];
  return arrow === k && !ACTIONS.some((x) => keyOf(x.a) === k);
}
// For the scenes written against key codes (the street walk, interiors): the code of the action this key is bound to
// ("KeyW" for up, "ShiftLeft" for sprint, "KeyE" for use), or "" when it is bound to none of those.
const CODE: Array<[Action, string]> = [["up", "KeyW"], ["down", "KeyS"], ["left", "KeyA"], ["right", "KeyD"], ["sprint", "ShiftLeft"], ["use", "KeyE"]];
export function boundCode(e: KeyboardEvent): string {
  for (const [a, c] of CODE) if (isKey(e, a)) return c;
  return "";
}
