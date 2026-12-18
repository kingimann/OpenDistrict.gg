// Table IDs stay unique within a game across the building. One pair is one carpet
// band, and either side can be empty. New pairs appear only after the API lists them.
type Point = [number, number];
export interface TableDef {
  key: string; kind: "blackjack" | "roulette"; id: number; name: string;
  stakes: string; spin: string | undefined; x: number; y: number; seats: Point[]; level: string;
}
export interface Listing {
  id: number; name: string; min: number; max: number; seats: number; players: string[];
}
export interface Level {
  id: string; name: string; suit: string; accent: string; carpet: [number, number, number] | null;
  feature: "reels" | "garden" | "lounge";
  pairs: Array<{ bj?: number; rl?: number; mirror?: boolean }>;
}
export const LEVELS: Level[] = [
  { id: "grand", name: "Grand Hall", suit: "♦", accent: "#ffd187", carpet: null, feature: "reels",
    pairs: [{ bj: 1, rl: 1 }, { bj: 4, rl: 4, mirror: true }] },
  { id: "sapphire", name: "Sapphire Garden", suit: "♣", accent: "#88e2fa", carpet: [0.11, 0.59, 0.84], feature: "garden",
    pairs: [{ bj: 2, rl: 2, mirror: true }, { bj: 5, rl: 5 }] },
  { id: "crown", name: "Crown Salon", suit: "♠", accent: "#d6b2ff", carpet: [0.56, 0.23, 0.8], feature: "lounge",
    pairs: [{ bj: 3, rl: 3 }, { bj: 6, rl: 6, mirror: true }] },
];
export const BAND = 512;
const fallback: Record<string, [string, number, number]> = {
  "bj:1": ["Corner table", 5, 500], "bj:2": ["Main floor", 25, 2500], "bj:3": ["High rollers", 100, 5000],
  "rl:1": ["Roulette", 5, 5000], "rl:2": ["Roulette", 5, 5000], "rl:3": ["High stakes roulette", 100, 25000],
};
// Migration 101 returns max_total as max, not the per-spot cap. Show both for
// known house limits. Unknown tables default to the authoritative spin total.
const spotCaps: Record<number, [number, number, number]> = {
  1: [5, 1000, 5000], 2: [5, 1000, 5000], 3: [100, 10000, 25000],
  4: [5, 1000, 5000], 5: [5, 1000, 5000], 6: [100, 10000, 25000],
};
const cash = (value: number) => "$" + value.toLocaleString("en-US");

export function buildLevels(listed: Map<string, Listing>, received = new Set<string>()) {
  const ids = new Set<string>(), floors = new Set<string>();
  return LEVELS.map((level) => {
    if (floors.has(level.id)) throw Error("Duplicate floor " + level.id);
    floors.add(level.id);
    let rows = 0;
    const tables: TableDef[] = [];
    for (const pair of level.pairs) {
      const before = tables.length;
      for (const side of ["bj", "rl"] as const) {
        const id = pair[side];
        if (id === undefined) continue;
        const key = side + ":" + id;
        if (!Number.isSafeInteger(id) || id < 1 || ids.has(key)) throw Error("Duplicate or invalid casino ID " + key);
        ids.add(key);
        const live = listed.get(key), original = received.has(side) ? undefined : fallback[key];
        if (!live && !original) continue;
        const bj = side === "bj", x = bj !== !!pair.mirror ? 450 : 1150, y = 604 + rows * BAND;
        const limit = live ?? { name: original![0], min: original![1], max: original![2], seats: bj ? 5 : 6 };
        const count = Math.max(1, Math.min(9, Math.floor(limit.seats)));
        const spacing = Math.min(bj ? 62 : 56, (bj ? 254 : 290) / Math.max(1, count - 1));
        const seats = Array.from({length: count}, (_, seat): Point => {
          const d = ((count - 1) / 2 - seat) * spacing;
          return [x + d, y + (bj ? 34 - Math.abs(d) * .145 : 30)];
        });
        const caps = spotCaps[id];
        const spot = !bj && caps && limit.min === caps[0] && limit.max === caps[2] ? caps[1] : undefined;
        const stakes = spot ? cash(limit.min) + " to " + cash(spot) + " a spot"
          : cash(limit.min) + " to " + cash(limit.max) + (bj ? "" : " a spin");
        tables.push({ key, kind: bj ? "blackjack" : "roulette", id, level:level.id,
          name: limit.name, stakes, spin: spot ? cash(limit.max) + " a spin" : undefined, x, y, seats });
      }
      if (tables.length > before) rows++;
    }
    return { level, tables, rows: Math.max(1, rows) };
  });
}

// Tint only the dyed parts of the carpet. Gold stitching, marble, woodwork,
// lighting and original highlights are taken from the existing world texture.
export function floorTextile(source: HTMLImageElement, level: Level): HTMLCanvasElement | HTMLImageElement {
  if (!level.carpet) return source;
  const canvas = document.createElement("canvas");
  const w = canvas.width = source.naturalWidth, h = canvas.height = source.naturalHeight;
  const g = canvas.getContext("2d")!;
  g.drawImage(source, 0, 0);
  const img = g.getImageData(0, 0, w, h), data = img.data;
  const [red, green, blue] = level.carpet;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!, a = data[i+1]!, b = data[i+2]!, chroma = r - a;
    if (chroma < 8 || b <= a + 1 || r <= b || r > 225) continue;
    const wgt = Math.min(1, (chroma - 8) / 18, (b - a) / 12);
    data[i] = r + wgt * (a + red * chroma - r);
    data[i+1] = a + wgt * green * chroma;
    data[i+2] = b + wgt * (a + blue * chroma - b);
  }
  g.putImageData(img, 0, 0);
  return canvas;
}

// Brass double doors sit inside the existing Art Deco arch.
export function elevator(g: CanvasRenderingContext2D, level: Level, floor: number, open: number) {
  g.save(); g.translate(800, 166);
  const slab = (x: number, y: number, w: number, h: number, ...colors: string[]) => {
    const v = g.createLinearGradient(x, 0, x+w, 0);
    colors.forEach((c,i)=>v.addColorStop(i/(colors.length-1),c));
    g.fillStyle=v; g.fillRect(x,y,w,h);
  };
  const gold=["#60360c","#fece7d","#ac7029","#6f4013","#fbd68d","#7b511b"];
  slab(-113,0,226,100,...gold);
  slab(-108,3,216,96,"#231619","#040711","#372922");
  g.fillStyle = level.accent; g.globalAlpha = .18 * open; g.fillRect(-100,4,200,95); g.globalAlpha=1;
  for (const s of [-1,1]) {
    g.save(); g.scale(s,1); g.beginPath(); g.rect(0,5,101,92); g.clip(); g.translate(open * 101,0);
    slab(1,5,100,94,"#795020","#c59b52","#876339","#c89f59","#654221");
    slab(5,7,92,91,"#17212a","#312b28","#161b22","#212025");
    for(const a of [11,15,86,90]) slab(a,8,2,89,"#c08a48","#ffe1a2");
    g.strokeStyle="#e6bb7d";g.lineWidth=1.3;
    g.beginPath(); g.moveTo(0,17);g.lineTo(32,49);g.lineTo(0,81);g.stroke();
    g.fillStyle = level.accent;g.beginPath(); g.moveTo(0,29);g.lineTo(19,49);g.lineTo(0,69);g.fill();
    g.restore();
  }
  slab(-120,99,240,4,...gold);
  for (const x of [-141,141]) {
    slab(x-16,27,32,51,...gold);g.fillStyle="#181c24";g.fillRect(x-14,29,28,47);
    g.textAlign="center"; g.textBaseline="middle"; g.fillStyle=level.accent;
    g.font="bold 18px Georgia,serif";g.fillText(String(floor+1),x,53);
    g.font="10px system-ui";g.fillText("▲",x,38);g.fillText("▼",x,67);
  }
  g.fillStyle="#100e17ed";g.strokeStyle="#ddb374";g.lineWidth=1.5;
  g.beginPath();g.roundRect(-85,109,170,28,9);g.fill();g.stroke();
  g.textAlign="center";g.textBaseline="middle";g.font="bold 13px system-ui";g.fillStyle=level.accent;
  g.fillText("▲   E L E V A T O R   ▼",0,122);
  g.restore();
}
// The side rugs finish near y=775, but the centre runner has a second medallion
// down to y=923. Splice the two regions in their own clear stretches. Build a
// single opaque surface so fractional zoom cannot reveal canvas seams.
export function composeFloor(source: HTMLImageElement, level: Level, rows: number): HTMLCanvasElement | HTMLImageElement {
  const art = floorTextile(source, level);
  if (rows <= 1) return art;
  const height = 1200 + (rows - 1) * BAND;
  const scale = Math.min(source.naturalWidth/1600, 4096/height);
  const out = document.createElement("canvas");
  out.width = Math.round(1600*scale); out.height = Math.round(height*scale);
  const ctx = out.getContext("2d", {alpha:false})!;
  const sx = source.naturalWidth/1600, sy = source.naturalHeight/1200;
  const xx = (x:number) => Math.round(x*out.width/1600);
  const yy = (y:number) => Math.round(y*out.height/height);
  ctx.imageSmoothingQuality="high";
  function strip(left:number,right:number,end:number) {
    const x = xx(left), width=xx(right)-x;
    const copy=(y:number,h:number,at:number) => {
      ctx.drawImage(art, left*sx,y*sy,(right-left)*sx,h*sy,x,yy(at),width,yy(at+h)-yy(at));
    };
    copy(0,end,0);
    for(let row=1;row<rows;row++){
      const top=end+(row-1)*BAND;
      copy(end-BAND,BAND,top);
      // Feather only the bare marble or the empty weave, never a gold motif.
      const feather=10;
      for(let j=-feather;j<feather;j++){
        ctx.globalAlpha=1;
        copy(end+j,1,top+j);
        ctx.globalAlpha=(j+feather+.5)/(2*feather);
        copy(end-BAND+j,1,top+j);
      }
      ctx.globalAlpha=1;
    }
    copy(end,1200-end,end+(rows-1)*BAND);
  }
  strip(0,618,796);
  strip(618,982,938);
  strip(982,1600,796);
  return out;
}
