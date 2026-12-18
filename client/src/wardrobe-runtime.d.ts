// Ambient types for art/outfit8/wardrobe.js and the optional locker.js.
// Replace the older declaration file. Include a single copy in the client build.
type WardrobeClothing = "hat" | "top" | "gloves" | "legs" | "shoes" | "glasses" | "bag"
type WardrobeSlot = "head" | WardrobeClothing | "taser" | "cuffs"
type WardrobeTone = "hairColor" | "skin" | "topColor" | "gloveColor" | "legColor" | "shoeColor" | "hatColor" | "bagColor"
type WardrobeDirection = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7
type WardrobeNewField = "taser" | "cuffs" | "lens" | "shoeTrim" | "gloveTrim" | "hatTrim" | "bagTrim" |
  "beard" | "beardColor" | "cut"
type WardrobeWear = "shirtWear" | "pantsWear" | "shoeWear"
type WardrobeField = WardrobeSlot | WardrobeTone | "body" | "wear" | "fabric" | "legFabric" | WardrobeNewField
// Existing saves may omit newer keys. clean() normalizes those keys before use.
type WardrobeLook = Record<Exclude<WardrobeField, WardrobeNewField>, number> &
  Partial<Record<WardrobeNewField | WardrobeWear, number>>
type WardrobeResolvedLook = Record<WardrobeField, number> & Partial<Record<WardrobeWear, number>>

interface WardrobeItem {
  id: string
  name: string
  style: string
  collection?: string
  slot: WardrobeSlot
  values: Partial<WardrobeLook>
}
interface WardrobeClip {
  name: string
  frames: number
  fps: 60
  directions: readonly string[]
  impact?: number
  impactPhase?: number
  loop: boolean
  width: number
  height: number
  anchorX?: number
  anchorY?: number
  duration?: number
}
interface WardrobeMovement {
  diveDirection?: WardrobeDirection
  diveGait?: number
  diveRun?: number
  diveStride?: number
  diveTravel?: number
  viewScale?: number
  fire?: number
  reload?: number
  weapon?: string
  item?: HTMLImageElement | undefined
  itemSize?: number
  moving?: boolean
  travel?: number
  stride?: number
  breath?: number
  run?: number
  gait?: number
  low?: number
  crawlGain?: number
  lead?: number
  distanceDriven?: boolean
}
type WardrobeFrame = HTMLCanvasElement & {
  wardrobeMuzzle: [number, number] | null
  actionSocket: [number, number, number] | null
}
type WardrobePoint = readonly [number, number]
interface WardrobeRig {
  makeFace(expression: string): HTMLCanvasElement
  lips: WardrobePoint
  torso: HTMLCanvasElement
  legs: HTMLCanvasElement
  flat: HTMLCanvasElement
  arm: HTMLCanvasElement
  palm: HTMLCanvasElement
  legParts: { layer: HTMLCanvasElement; ax: number; knee: number; footX: number }[]
  sx: number
  ex: number
  wx: number
  tw: number
  neckX: number
  skin: string
  fore: string
  upperShade: string
}
interface WardrobePlayback {
  stride(): WardrobeMovement | null
  draw(out: HTMLCanvasElement, look: WardrobeLook, dir: WardrobeDirection, key: string, seconds: number,
      raw?: boolean, expression?: string): WardrobeFrame
  reset(): void
}
interface WardrobeRuntime {
  assertMotionRates(): true
  diveCue(key: string, phase: number): { moving: boolean, run: boolean, lead: number, frames: number, gait: number, contact: number, approach: boolean, phase: number }
  readonly playbackFPS: 60
  renderFrame(out: HTMLCanvasElement, look: WardrobeLook, dir: WardrobeDirection, key: string, index: number,
              raw?: boolean, expression?: string): WardrobeFrame
  pageLayout(key: string): { key: string, fps: 60, frames: number, loop: boolean, directions: readonly string[],
                            columns: number, width: number, height: number, anchorX: number, anchorY: number, pages: number }
  motionPage(look: WardrobeLook, key: string, page?: number, expression?: string): HTMLCanvasElement
  createPlayback(): WardrobePlayback
  timing(key: string): { seconds: number, period: number, loop: boolean, frames: number, fps: 60 }
  sampleTime(key: string, seconds: number): { mode: string, phase: number, movement: WardrobeMovement | null }
  playAt(out: HTMLCanvasElement, look: WardrobeLook, dir: WardrobeDirection, key: string, seconds: number,
      raw?: boolean, expression?: string): WardrobeFrame
  diveTrack(direction: WardrobeDirection, phase: number, distance?: number): { row: WardrobeDirection, path: number, x: number, y: number }
  readonly ready: Promise<unknown>
  readonly order: readonly string[]
  readonly limits: Readonly<Record<WardrobeField, number>>
  readonly catalog: readonly WardrobeItem[]
  readonly motions: Readonly<Record<string, WardrobeClip>>
  readonly colors: Record<WardrobeTone, Array<[string, string | null]>>
  readonly expressions: readonly string[]
  readonly pantry: Readonly<Record<string, [string, "eat" | "drink", number]>>
  readonly roles: readonly string[]
  readonly canRun: boolean
  readonly JUMP: Readonly<{ seconds: number; toe: number; peak: number; land: number; height: number; anchor: WardrobePoint }>
  jumpHeight(phase: number): number
  basics(body?: 0 | 1): WardrobeResolvedLook
  clean(input: unknown): WardrobeResolvedLook
  equip(input: WardrobeLook, id: string): WardrobeResolvedLook
  remove(input: WardrobeLook, slot: WardrobeSlot): WardrobeResolvedLook
  restore(input: WardrobeLook, slot: WardrobeSlot, previous: WardrobeLook): WardrobeResolvedLook
  uniform(body: 0 | 1, role: string | number): WardrobeResolvedLook
  drawKit(ctx: CanvasRenderingContext2D, kind: "taser" | "cuffs"): void
  portrait(look: WardrobeLook, expression?: string, dir?: WardrobeDirection): HTMLCanvasElement
  draw(out: HTMLCanvasElement, look: WardrobeLook, dir?: WardrobeDirection, expression?: string): WardrobeFrame
  animate(out: HTMLCanvasElement, look: WardrobeLook, dir: WardrobeDirection, key: string, phase: number,
          raw?: boolean, expression?: string, movement?: WardrobeMovement | null): WardrobeFrame
  sheet(input: WardrobeLook, expression?: string): HTMLCanvasElement
  motionSheet(input: WardrobeLook, key: string, expression?: string): HTMLCanvasElement
  skeleton(input: WardrobeResolvedLook, mirroredRow: 0 | 1 | 2 | 3 | 4): WardrobeRig
  bone(ctx: CanvasRenderingContext2D, image: CanvasImageSource, from: WardrobePoint, to: WardrobePoint,
       a: WardrobePoint, b: WardrobePoint, top: number, bottom: number, width: number, flip?: boolean): void
}

type LockerProfile = Pick<WardrobeResolvedLook, "body" | "skin" | "head" | "hairColor" | "beard" | "beardColor" | "cut">
interface LockerState {
  v: 1
  profile: LockerProfile
  worn: Partial<Record<WardrobeClothing, string>>
  dyes: Record<string, number>
  wear: number
}
interface WardrobeLocker {
  all(): string[]
  available(): string[]
  state(): LockerState
  load(value: unknown): boolean
  look(): WardrobeResolvedLook
  outfit(ids: readonly string[]): boolean
  equip(id: string): boolean
  remove(slot: WardrobeClothing): boolean
  clear(): boolean
  profile(fields: Partial<LockerProfile>): boolean
  dye(id: string, tone: number | null): boolean
  wear(level: number): boolean
  canUndo(): boolean
  canRedo(): boolean
  undo(): boolean
  redo(): boolean
}
declare const Wardrobe: WardrobeRuntime
// Load locker.js before calling this helper. An omitted or null list enables the entire preview collection.
declare function createLocker(w: WardrobeRuntime, owned?: readonly string[] | null): WardrobeLocker
interface Window {
  Wardrobe: WardrobeRuntime
  createLocker?: typeof createLocker
}
