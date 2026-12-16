// Which live room a zombie run or a raid shares (room.ts), for the pages that open the yard:
// * zombie mode: your party's own room (co-op: everyone in the party who starts zombie mode is in the same run);
//   alone, no room. ?room=<name> picks one by hand (also the test zone's way to play together).
// * extraction: the shared yard, where everyone raiding meets (PvP unless in the same party).
// Without Realtime in the page's config (the local server), there is no room and the scene plays alone.
import * as Api from "../api.js";
import { Room, roomsAvailable, setRoomConfig, guestId, type RoomConfig } from "../room.js";

export function roomConfigFrom(cfg: { realtime?: RoomConfig }): void { if (cfg.realtime?.url && cfg.realtime.key) setRoomConfig(cfg.realtime); }

export async function joinRoom(kind: "zombies" | "yard", who: { id: number | null; name: string }, test = false): Promise<{ room: Room | null; seed: string; party: number }> {
  const asked = new URLSearchParams(location.search).get("room")?.replace(/[^a-z0-9_-]/gi, "").slice(0, 24) ?? "";
  let party = 0;
  if (Api.signedIn()) {
    try { party = (await Api.get<{ party: { id: number } | null }>("/api/party/status")).party?.id ?? 0; } catch { /* no party */ }
  }
  if (!roomsAvailable()) return { room: null, seed: "", party };
  let name = "";
  if (kind === "yard") name = asked ? `yard-${asked}` : "yard-1";
  else if (asked) name = `${test ? "zt" : "z"}-${asked}`;
  else if (party && !test) name = `z-p${party}`;
  if (!name) return { room: null, seed: "", party };
  const id = who.id ? `p${who.id}` : guestId();
  // (a guest's name gets a short tag, so two guests are not the same name)
  return { room: new Room(name, { id, name: who.id ? who.name : `${who.name} ${id.slice(-3).toUpperCase()}` }), seed: name, party };
}
