// Which live room a zombie run or a raid shares (room.ts), for the pages that open the yard:
// * zombie mode: your party's own room (co-op: everyone in the party who starts zombie mode is in the same run);
//   alone, no room. ?room=<name> picks one by hand (also the test zone's way to play together).
// * extraction: the shared yard, where everyone raiding meets (PvP unless in the same party).
// Without Realtime in the page's config (the local server), there is no room and the scene plays alone.
import * as Api from "../api.js";
import { Room, roomsAvailable, setRoomConfig, guestId, type RoomConfig } from "../room.js";

const YARD_MAX = 8, YARD_ROOMS = 20;

export function roomConfigFrom(cfg: { realtime?: RoomConfig }): void { if (cfg.realtime?.url && cfg.realtime.key) setRoomConfig(cfg.realtime); }

export async function joinRoom(kind: "zombies" | "yard" | "duel" | "district", who: { id: number | null; name: string }, test = false): Promise<{ room: Room | null; seed: string; party: number }> {
  const asked = new URLSearchParams(location.search).get("room")?.replace(/[^a-z0-9_-]/gi, "").slice(0, 24) ?? "";
  let party = 0;
  if (Api.signedIn()) {
    try { party = (await Api.get<{ party: { id: number } | null }>("/api/party/status")).party?.id ?? 0; } catch { /* no party */ }
  }
  if (!roomsAvailable()) return { room: null, seed: "", party };
  // (zombie mode, solo: no room, even in a party)
  if (kind === "zombies" && new URLSearchParams(location.search).has("solo")) return { room: null, seed: "", party };
  let name = "";
  // (each map has its own rooms: the countryside's names end in -farm)
  const tail = new URLSearchParams(location.search).get("map") === "farm" ? "-farm" : "";
  // a neighbourhood raid with your party: your party's own copy of it (solo: no room)
  if (kind === "district") { const q = new URLSearchParams(location.search); if (!party || !q.has("party")) return { room: null, seed: "", party }; name = `d-${q.get("district")?.replace(/[^0-9]/g, "")}-p${party}`; }
  else if (kind === "duel") name = `duel-${new URLSearchParams(location.search).get("duel")?.replace(/[^a-z0-9]/gi, "").slice(0, 12) || "open"}`;
  else if (kind === "yard" && new URLSearchParams(location.search).has("solo")) return { room: null, seed: "", party };   // (the lobby's Solo: a yard to yourself)
  else if (kind === "yard" && party && !asked && new URLSearchParams(location.search).has("party")) name = `yard-p${party}`;   // (With my party: your party's own yard)
  else if (kind === "yard") name = asked ? `yard-${asked}` : "yard-1";
  else if (asked) name = `${test ? "zt" : "z"}-${asked}`;
  else if (party && !test) name = `z-p${party}`;
  if (!name) return { room: null, seed: "", party };
  name += tail;
  const id = who.id ? `p${who.id}` : guestId();
  // (a guest's name gets a short tag, so two guests are not the same name)
  const me = (): { id: string; name: string } => ({ id, name: who.id ? who.name : `${who.name} ${id.slice(-3).toUpperCase()}` });
  // the shared yard holds YARD_MAX raiders: when one is full, the next (your party goes where the first of you is)
  if (kind === "yard" && !asked && !name.startsWith("yard-p")) {
    for (let n = 1; n <= YARD_ROOMS; n++) {
      const r = new Room(`yard-${n}${tail}`, me());
      await r.present();
      const mates = [...r.members.values()].filter((m) => party && Number(m.party) === party).length;
      if (r.members.size < YARD_MAX || mates > 0 || n === YARD_ROOMS) return { room: r, seed: "yard", party };
      r.close();
    }
  }
  return { room: new Room(name, me()), seed: kind === "yard" ? "yard" : kind === "duel" ? "duel" : name, party };
}
