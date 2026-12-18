// Sound (the owner: "sound effects for button clicking and music"): everything made with the browser's Web Audio API
// here (no sound files, no libraries). A soft click for every button, a few cues for the game (coins, a no, a
// success), and music: a slow, warm loop of chords, a bass line and brushed drums, made as it plays. Both can be
// switched off (the speaker and note buttons beside the map's tools; remembered in this browser). Music starts off
// and only after the player has touched the page (browsers allow no sound before that).
let ac: AudioContext | null = null, master: GainNode | null = null, sfxBus: GainNode | null = null, musicBus: GainNode | null = null;
const read = (k: string, d: boolean): boolean => { try { const v = localStorage.getItem(k); return v === null ? d : v === "1"; } catch { return d; } };
const write = (k: string, v: boolean): void => { try { localStorage.setItem(k, v ? "1" : "0"); } catch { /* private mode */ } };
let sfxOn = read("ow.sfx", true), musicOn = read("ow.music", false);

function ctx(): AudioContext | null {
  if (!ac) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ac = new C();
    master = ac.createGain(); master.gain.value = 0.9; master.connect(ac.destination);
    sfxBus = ac.createGain(); sfxBus.gain.value = 0.5; sfxBus.connect(master);
    musicBus = ac.createGain(); musicBus.gain.value = 0; musicBus.connect(master);
  }
  if (ac.state === "suspended") void ac.resume();
  return ac;
}

// one short tone: a shape, a pitch that may slide, a quick attack and a decay
function tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, at = 0, bus?: GainNode | null): void {
  const a = ctx(); if (!a || !(bus ?? sfxBus)) return;
  const t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(bus ?? sfxBus!); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur: number, vol: number, at = 0, hp = 4000, bus?: GainNode | null): void {
  const a = ctx(); if (!a) return;
  const t = a.currentTime + at, n = Math.ceil(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = buf; f.type = "highpass"; f.frequency.value = hp; g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(bus ?? sfxBus!); src.start(t);
}

export type Cue = "click" | "coin" | "ok" | "no" | "open" | "close" | "shot" | "hit" | "kill";
export function play(cue: Cue): void {
  if (!sfxOn) return;
  if (cue === "click") { tone(1800, 0.035, "triangle", 0.18, 900); noise(0.02, 0.05, 0, 6000); }
  else if (cue === "open") { tone(520, 0.09, "sine", 0.14, 780); }
  else if (cue === "close") { tone(700, 0.08, "sine", 0.12, 420); }
  else if (cue === "coin") { tone(1320, 0.09, "square", 0.08); tone(1980, 0.22, "square", 0.07, undefined, 0.07); }
  else if (cue === "ok") { tone(660, 0.1, "triangle", 0.16); tone(880, 0.1, "triangle", 0.16, undefined, 0.09); tone(1320, 0.2, "triangle", 0.14, undefined, 0.18); }
  else if (cue === "shot") { noise(0.12, 0.32, 0, 900); tone(110, 0.12, "square", 0.12, 50); }   // (a pistol shot)
  else if (cue === "hit") { tone(2400, 0.03, "triangle", 0.07, 1700); }   // (a shot landing: a short, quiet tick)
  else if (cue === "kill") { tone(2200, 0.035, "triangle", 0.08, 1500); tone(1500, 0.06, "triangle", 0.07, 900, 0.045); }
  else if (cue === "no") { tone(220, 0.16, "sawtooth", 0.08, 160); tone(185, 0.2, "sawtooth", 0.07, 140, 0.12); }
}

// ---- the music: four chords round and round (a minor key, a little late-night), 84 beats a minute
const BPM = 84, BEAT = 60 / BPM;
const CHORDS = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 65]];   // Am7, Fmaj7, Cmaj7, G7 (MIDI)
const BASS = [45, 41, 36, 43];
const hz = (m: number): number => 440 * 2 ** ((m - 69) / 12);
let nextBar = 0, bar = 0, timer = 0;
function scheduleBar(t: number): void {
  const a = ac!, chord = CHORDS[bar % 4]!, bus = musicBus!;
  // a pad: the chord's notes, slightly detuned, swelling over the bar through a soft filter
  const f = a.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 1100; f.Q.value = 0.4; f.connect(bus);
  for (const m of chord) for (const det of [-6, 6]) {
    const o = a.createOscillator(), g = a.createGain();
    o.type = "sawtooth"; o.frequency.value = hz(m); o.detune.value = det;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.018, t + BEAT * 1.2); g.gain.exponentialRampToValueAtTime(0.0001, t + BEAT * 4.2);
    o.connect(g); g.connect(f); o.start(t); o.stop(t + BEAT * 4.3);
  }
  // the bass: the root on the beat, and its octave on the "and" of three
  for (const [b, m] of [[0, BASS[bar % 4]!], [2.5, BASS[bar % 4]! + 12], [3, BASS[bar % 4]!]] as Array<[number, number]>) {
    const o = a.createOscillator(), g = a.createGain(), s = t + b * BEAT;
    o.type = "triangle"; o.frequency.value = hz(m);
    g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.16, s + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, s + BEAT * 0.9);
    o.connect(g); g.connect(bus); o.start(s); o.stop(s + BEAT);
  }
  // brushed drums: a soft kick on 1 and 3, a snare-ish brush on 2 and 4, hats on the eighths
  for (let k = 0; k < 8; k++) {
    const s = (t - a.currentTime) + k * BEAT / 2;
    if (k % 4 === 0) { const o = a.createOscillator(), g = a.createGain(), st = t + k * BEAT / 2; o.frequency.setValueAtTime(120, st); o.frequency.exponentialRampToValueAtTime(45, st + 0.12);
      g.gain.setValueAtTime(0.25, st); g.gain.exponentialRampToValueAtTime(0.0001, st + 0.18); o.connect(g); g.connect(bus); o.start(st); o.stop(st + 0.2); }
    if (k % 4 === 2) noise(0.12, 0.05, s, 1800, bus);
    noise(0.03, k % 2 ? 0.015 : 0.025, s, 7000, bus);
  }
  // now and then a few notes of a melody on top (a soft bell)
  if (bar % 2 === 1) for (const [b, i] of [[0.5, 3], [1.5, 2], [2, 1], [3, 2]] as Array<[number, number]>) {
    const o = a.createOscillator(), g = a.createGain(), s = t + b * BEAT;
    o.type = "sine"; o.frequency.value = hz(chord[i]! + 12);
    g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.05, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + BEAT * 1.4);
    o.connect(g); g.connect(bus); o.start(s); o.stop(s + BEAT * 1.5);
  }
  bar++;
}
function tick(): void {
  if (!ac || !musicOn) return;
  while (nextBar < ac.currentTime + 1.5) { scheduleBar(nextBar); nextBar += BEAT * 4; }
}
function startMusic(): void {
  const a = ctx(); if (!a || !musicBus) return;
  musicBus.gain.cancelScheduledValues(a.currentTime);
  musicBus.gain.setTargetAtTime(0.55, a.currentTime, 0.8);
  if (!timer) { nextBar = Math.max(nextBar, a.currentTime + 0.1); timer = window.setInterval(tick, 300); tick(); }
}
function stopMusic(): void {
  if (!ac || !musicBus) return;
  musicBus.gain.setTargetAtTime(0, ac.currentTime, 0.4);
  window.clearInterval(timer); timer = 0;
}

export const soundState = (): { sfx: boolean; music: boolean } => ({ sfx: sfxOn, music: musicOn });
export function setSfx(on: boolean): void { sfxOn = on; write("ow.sfx", on); if (on) play("click"); }
export function setMusic(on: boolean): void { musicOn = on; write("ow.music", on); if (on) startMusic(); else stopMusic(); }

// Clicks on every button in the page; the music once the player first touches it (if they left it on).
export function initSound(): void {
  let first = true;
  document.addEventListener("pointerdown", (e) => {
    const b = (e.target as HTMLElement | null)?.closest?.("button, [role=button], .tab, a.btn");
    if (first) { first = false; if (musicOn) startMusic(); }
    if (b && !(b as HTMLButtonElement).disabled) play("click");
  }, { capture: true, passive: true });
}

// The two toggles, as small buttons (the app puts them with the map's tools).
export function soundButtons(): HTMLElement {
  const wrap = document.createElement("div");
  wrap.id = "soundbtns";
  const svg = (d: string): string => `<svg viewBox="0 0 24 24" class="i" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const SPK = "M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11", SPK_OFF = "M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6";
  const NOTE = "M9 18V5l11-2v13M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM20 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3z";
  const draw = (): void => {
    const s = soundState();
    wrap.innerHTML = `<button type="button" class="ghost icon${s.sfx ? "" : " off"}" id="btn-sfx" title="${s.sfx ? "Sounds on" : "Sounds off"}" aria-label="Sound effects" aria-pressed="${s.sfx}">${svg(s.sfx ? SPK : SPK_OFF)}</button>
      <button type="button" class="ghost icon${s.music ? " on" : " off"}" id="btn-music" title="${s.music ? "Music on" : "Music off"}" aria-label="Music" aria-pressed="${s.music}">${svg(NOTE)}</button>`;
    wrap.querySelector("#btn-sfx")!.addEventListener("click", () => { setSfx(!soundState().sfx); draw(); });
    wrap.querySelector("#btn-music")!.addEventListener("click", () => { setMusic(!soundState().music); draw(); });
  };
  draw();
  return wrap;
}
