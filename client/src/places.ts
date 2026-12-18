// Places players can visit (server migration 029): our own simple icons, one per kind, drawn on the map (a coloured
// disc with a white line drawing) and in the legend (the same drawing as inline SVG).

export interface PlaceKindInfo {
  code: string;
  label: string;
  colour: string;
  opens: number;
  closes: number;
  hidden: boolean;
}

// 24 x 24 line drawings (stroked, round ends): our own.
export const PLACE_ICON: Record<string, string> = {
  food: "M7 3v7M5 3v4a2 2 0 0 0 4 0V3M7 10v11M16 3c-2.5 2-2.5 7 0 9v9",
  shop: "M5 8h14l-1 12H6L5 8zM9 8V6a3 3 0 0 1 6 0v2",
  bank: "M3 10h18L12 4 3 10zM5 10v8M9.7 10v8M14.3 10v8M19 10v8M3 20h18",
  gas: "M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M4 21h12M7 8h6M15 10h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V9l-3-3",
  garage: "M15 4a4 4 0 0 0-1 6l-9 9a1.5 1.5 0 0 0 2 2l9-9a4 4 0 0 0 6-1l-2.5-.5-1-1L18 6",
  hospital: "M9.5 3h5v6.5H21v5h-6.5V21h-5v-6.5H3v-5h6.5z",
  police: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3zM12 8.5l1.1 2.3 2.5.4-1.8 1.7.4 2.5L12 14.2l-2.2 1.2.4-2.5-1.8-1.7 2.5-.4z",
  pawn: "M4 7a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M15 7a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M9.5 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M8 9l3 6M16 9l-3 6",
  jobs: "M8 3h8v4H8zM7 5H5v16h14V5h-2M8 11h8M8 15h6",
  phone: "M8 2h8a1.5 1.5 0 0 1 1.5 1.5v17A1.5 1.5 0 0 1 16 22H8a1.5 1.5 0 0 1-1.5-1.5v-17A1.5 1.5 0 0 1 8 2zM11 18.5h2M9.5 5h5",
  cars: "M3 16v-3l2.5-5h13l2.5 5v3H3zM3 13h18M6 16a2 2 0 1 0 4 0M14 16a2 2 0 1 0 4 0",
  chop: "M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22M4.9 4.9l2.5 2.5M16.6 16.6l2.5 2.5M4.9 19.1l2.5-2.5M16.6 7.4l2.5-2.5",
  black: "M3 10c3-3.5 15-3.5 18 0-1 5.5-5 6.5-9 6.5S4 15.5 3 10zM7.5 11h3M13.5 11h3",
  gym: "M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12",
  bikes: "M5.5 17.5a3.5 3.5 0 1 0 0-.01M18.5 17.5a3.5 3.5 0 1 0 0-.01M5.5 17.5 9 9h6l3.5 8.5M9 9 12 17.5 15 9M8 6h3M14.5 6H17l1.5 3",
  school: "M2 9l10-5 10 5-10 5-10-5zM6 11v5c3 2.5 9 2.5 12 0v-5M22 9v6",
  library: "M4 4h5v16H4zM9 4h5v16H9zM15 5l4-1 3 15-4 1z",
  university: "M3 10h18L12 4 3 10zM5 10v8M9.7 10v8M14.3 10v8M19 10v8M3 20h18M12 6.5v1",
  // the three mode places (migration 111, modeplaces.ts): a die, a skull, a crate with the way out
  casino: "M5 5h14v14H5zM9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01",
  zombies: "M12 3a7 7 0 0 0-7 7c0 2.5 1.2 4 3 5v3h8v-3c1.8-1 3-2.5 3-5a7 7 0 0 0-7-7zM9.5 10.5h.01M14.5 10.5h.01M10.5 18v3M13.5 18v3",
  extraction: "M3 9h11v11H3zM3 13h11M8.5 9v11M14 4h7v7M21 4l-8 8",
};

// The kinds as the server sends them (POST /api/places/kinds); these are the fallback until then.
export const PLACE_KINDS: PlaceKindInfo[] = [
  ["food", "Food & drink", "#e0a04a", 7, 23], ["shop", "General store", "#d6c15a", 9, 21], ["bank", "Bank", "#5fbf8f", 9, 17],
  ["gas", "Gas station", "#e06a5a", 0, 24], ["garage", "Garage & repairs", "#9a8f80", 8, 18], ["hospital", "Hospital", "#f06b8a", 0, 24],
  ["police", "Police station", "#5a82e0", 0, 24], ["pawn", "Pawn shop", "#b78ad6", 10, 19], ["jobs", "Job board", "#6fc7d9", 8, 20],
  ["phone", "Phone shop", "#4fa3e0", 10, 20], ["cars", "Car dealer", "#c9c2b0", 9, 19], ["chop", "Chop shop", "#8c5a3c", 20, 4],
  ["black", "Black market", "#7a3a8c", 22, 5], ["school", "School", "#6f8fd6", 7, 22], ["bikes", "Bike shop", "#7cc46a", 9, 19],
  ["casino", "Casino", "#e2b54f", 0, 24], ["zombies", "Quarantine zone", "#8fd14f", 0, 24], ["extraction", "Extraction yard", "#e0703a", 0, 24],
].map(([code, label, colour, opens, closes]) => ({ code: code as string, label: label as string, colour: colour as string,
  opens: opens as number, closes: closes as number, hidden: code === "chop" || code === "black" }));

const paths = new Map<string, Path2D>();
const pathOf = (kind: string): Path2D | null => {
  if (typeof Path2D === "undefined") return null;
  let p = paths.get(kind);
  if (!p) paths.set(kind, (p = new Path2D(PLACE_ICON[kind] ?? PLACE_ICON.shop!)));
  return p;
};

// A place's marker at (x, y) screen pixels: a disc `r` across in its colour, a dark ring, the drawing in white; dimmed
// when closed.
export function drawPlace(ctx: CanvasRenderingContext2D, kind: string, colour: string, x: number, y: number, r: number, open: boolean): void {
  ctx.save();
  ctx.globalAlpha = open ? 1 : 0.55;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#0d0f12";
  ctx.stroke();
  const p = pathOf(kind);
  if (p) {
    const s = (r * 1.25) / 24;
    ctx.translate(x - 12 * s, y - 12 * s);
    ctx.scale(s, s);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#ffffff";
    ctx.stroke(p);
  }
  ctx.restore();
}

// A group of places too close together at this zoom: a disc with how many, in the colour of the kind most of them are.
export function drawCluster(ctx: CanvasRenderingContext2D, colour: string, x: number, y: number, n: number): void {
  const r = 11 + Math.min(8, Math.log2(n) * 2.5);
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r + 3, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(13, 15, 18, 0.55)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#0d0f12";
  ctx.stroke();
  ctx.fillStyle = "#0d0f12";
  ctx.font = "700 12px Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(n), x, y + 0.5);
  ctx.restore();
}

// The same drawing as inline SVG, for the legend and the place card.
export function placeSvg(kind: string, colour: string, size = 22): string {
  return `<svg class="picon" width="${size}" height="${size}" viewBox="-3 -3 30 30" aria-hidden="true"><circle cx="12" cy="12" r="14" fill="${colour}" stroke="#0d0f12" stroke-width="2"/><path d="${PLACE_ICON[kind] ?? PLACE_ICON.shop}" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" transform="translate(2.4 2.4) scale(0.8)"/></svg>`;
}
