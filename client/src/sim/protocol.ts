// The game server's wire protocol (gameserver/ and the page's netplay in extract/servernet.ts). JSON text frames over
// one WebSocket. The page sends only what the player pressed; the server decides everything that happens.
//
// Page -> server
//   hello   {t:"hello", v, token, name, body, mode, map, party, room?, raid?, resume?}
//   in      {t:"in", ack, ea, rt, i: Input[]}   about 30 a second. `i` repeats the newest inputs not yet acknowledged
//           (up to INPUT_REDUNDANCY), so a lost frame costs nothing; the server takes each seq once, in order.
//           ack: the newest snapshot the page has (delta base); ea: every reliable event up to this id arrived;
//           rt: the server tick the page is drawing the zombies at (for lag compensation of shots and swings).
//   ping    {t:"ping", c}            -> pong {t:"pong", c, s}
//   bye     {t:"bye"}                 leaving for good (no reconnect)
// Server -> page
//   welcome {t:"welcome", v, id, match, seed, map, mode, rate, snapRate, resume, you: YouState, tick}
//   s       {t:"s", n, base, tk, ack, you, p, z, gone?, w, B?, bh, ev?}   a snapshot, 20 a second:
//           n: its id; base: the snapshot the zombie rows are a delta from (0: full); ack: the newest input seq applied;
//           p: the other players; z: zombie rows (the same layout as the co-op "z" message, ZROW below); gone: zombies
//           removed since base; w: [wave, left, break, queue]; B: every barricade (full, now and then); bh: [[id, hp]];
//           ev: reliable events not yet acknowledged (each carries its id; the page drops ones it has seen).
//   err     {t:"err", code, msg}      refused (bad token, full, version); the socket closes after
//
// Reliable events (ev): [id, kind, payload]. Kinds: hit (your hit landed: marker), head, kill (+cash, xp), hurt, down,
// up (revived), dead, over (the run ended: the server's settlement), wave, clear, msg, shot (someone fired: tracer),
// act (someone's animation), build, buy, mag (rounds in the gun).
//
// Extraction raids (mode "raid", the yard and the farm; owner, 2026-12-18: "the server to have final say on
// everything"): the same frames. The page also sends search (a stash spot or a fallen zombie: the server times the
// search where you stand and only then unlocks it in the database for your raid), door (walk through), leave (give the
// raid up). Events: unlock (a stash the server opened for you: its inventory), body, search (cancelled), phit (your
// blow landed on another player), hurt (with `by` when a player hit you), over (out, dead or lost: the server's
// settlement). YouState carries the raid's clock (left) and how long you have stood in the way out (ex).

export const PROTOCOL = 1;
export const TICK_HZ = 30;          // the match's fixed step
export const SNAP_HZ = 20;          // snapshots a second
export const INPUT_HZ = 30;
export const INPUT_REDUNDANCY = 12; // unacknowledged inputs repeated in each frame (60% loss: all 12 lost 0.2% of the time)
export const RECONNECT_GRACE_S = 30;
export const MATCH_CAP = 4;         // players in one zombie match
export const RAID_CAP = 8;          // raiders in one extraction yard (the open yard's yard-N rooms held as many)
export const MAX_INPUT_DT = 0.1;    // one input moves at most this long

/** What the player did in one input frame. */
export interface Input {
  s: number;                 // sequence (1, 2, 3, ...)
  dt: number;                // seconds this input covers (the server holds the page to real time: no speed-up)
  mx: number; my: number;    // the move stick/keys, screen axes, length <= 1
  sp?: 1;                    // sprint held
  c?: number;                // crouched 0-1 (slower only)
  pr?: 1;                    // prone (slower only)
  r?: number;                // facing row 0-7
  a?: Action[];              // what was pressed this frame
}
export type Action =
  | { k: "fire"; gx: number; gy: number; z?: number; part?: number }   // the pistol's shot (the aim on the ground, the zombie and part the pointer is on)
  | { k: "punch" | "kick"; gx: number; gy: number }                    // a punch or swing (your weapon), or a kick
  | { k: "bash"; gx: number; gy: number }                              // the pistol's butt
  | { k: "reload" } | { k: "swap" } | { k: "jump" }
  | { k: "dive"; row: number }
  | { k: "use"; code: string; slot: number }                           // eat, drink, bandage (the inventory slot)
  | { k: "revive"; id: string }
  | { k: "build"; kind: "wood" | "metal" | "spikes"; x: number; y: number; rot: 0 | 1 }
  | { k: "repair"; id: number }
  | { k: "body"; z: number }                                           // search a fallen zombie
  | { k: "inv" }                                                       // the inventory changed (a buy): read it again
  | { k: "ready" }                                                     // skip the break
  | { k: "act"; c: string; f: number; n: number }                      // an animation for the others to see (cosmetic)
  | { k: "gun"; out: 0 | 1 }                                           // pistol out or put away (a held weapon is the inventory's)
  | { k: "raid"; id: number }                                          // the run or raid (started with the API) the server settles into
  | { k: "search"; n?: number; z?: number }                            // search stash spot n (1-based, the server's order) or zombie z's body
  | { k: "door"; i: number }                                           // go through door i (buildYard's order)
  | { k: "leave" };                                                    // give the raid up (the finds are lost)

export interface YouState { x: number; y: number; hp: number; down: number; dead: 0 | 1; mag: number; ammo: number; cash: number | null; kills: number; boost: number; gun: 0 | 1; held: string; second: 0 | 1; kb?: [number, number, number];
  left?: number; ex?: number }   // (a raid: seconds on its clock, seconds stood in the way out)
/** Another player as the snapshot carries them: [id, x*100, y*100, row, flags, hp, name, body, held, crouch*10, dive t*100 (-1 none), jump t*100 (-1 none), party (0 none; a raid: same party, no harm)]. flags: 1 walking, 2 sprinting, 4 gun out, 8 down, 16 dead, 32 prone */
export type PlayerRow = [string, number, number, number, number, number, string, number, string, number, number, number, number?];
/**
 * A zombie row, as the co-op host's "z" rows (extract/game.ts reads both): [id, x*100, y*100, hp, state, row, max,
 * missing, type (-1 guard), windup/stun ms, headless ms, since the strike ms (-1), dirx*100, diry*100 (windup only)].
 */
export type ZRow = number[];

export const F = { walking: 1, sprinting: 2, gun: 4, down: 8, dead: 16, prone: 32 } as const;
