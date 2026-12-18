// Ambient types for the classic browser script. Include this file in your TypeScript project.
type WardrobeSlot = 'head'|'hat'|'top'|'gloves'|'legs'|'shoes'|'glasses'|'bag'|'taser'|'cuffs'
type WardrobeTone = 'hairColor'|'skin'|'topColor'|'gloveColor'|'legColor'|'shoeColor'|'hatColor'|'bagColor'
type WardrobeLook = Record<WardrobeSlot | WardrobeTone | 'body' | 'wear' | 'fabric' | 'legFabric' | 'lens' | 'shoeTrim' | 'gloveTrim' | 'hatTrim' | 'bagTrim', number>
type WardrobeDirection = 0|1|2|3|4|5|6|7
type WardrobeItem = {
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
  fps: number
  loop: boolean
  width: number
  height: number
}
interface WardrobeMovement {
  fire?: number
  reload?: number
  weapon?: string
  item?: HTMLImageElement | undefined
  itemSize?: number
  moving: boolean
  travel: number
  stride?: number
  breath?: number
  run: number
  gait: number
  low: number
  lead: number
  distanceDriven: boolean
}
interface WardrobeRuntime {
  readonly ready: Promise<unknown>
  readonly order: readonly string[]
  readonly limits: Readonly<WardrobeLook>
  readonly catalog: readonly WardrobeItem[]
  readonly motions: Readonly<Record<string,WardrobeClip>>
  readonly colors: Record<WardrobeTone, Array<[string,string|null]>>
  basics(body?: 0|1): WardrobeLook
  clean(input: unknown): WardrobeLook
  equip(input: WardrobeLook, id: string): WardrobeLook
  remove(input: WardrobeLook, slot: WardrobeSlot): WardrobeLook
  restore(input: WardrobeLook, slot: WardrobeSlot, previous: WardrobeLook): WardrobeLook
  draw(out: HTMLCanvasElement, look: WardrobeLook, dir?: WardrobeDirection): HTMLCanvasElement
  animate(out: HTMLCanvasElement, look: WardrobeLook, dir: WardrobeDirection, key: string, phase: number, raw?: boolean, expression?: string, movement?: WardrobeMovement): HTMLCanvasElement
  sheet(input: WardrobeLook): HTMLCanvasElement
  motionSheet(input: WardrobeLook, key: string): HTMLCanvasElement
}
declare const Wardrobe: WardrobeRuntime
interface Window { Wardrobe: WardrobeRuntime }
