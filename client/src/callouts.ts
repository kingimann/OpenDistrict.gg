// The callouts (the owner's Motion pack): recorded voices for a headshot, a double headshot and a reload, under
// art/voices (announcer, radio). The sound effects setting turns them off. Change the three paths to change the mix.
import { soundState } from "./sound.js";

type Cue = "headshot" | "double-headshot" | "reloading";
const files: Record<Cue,string> = {
  headshot:"announcer/headshot.mp3", "double-headshot":"announcer/double-headshot.mp3",
  reloading:"radio/reloading.mp3"
};

// One channel per match. A streak takes priority over a reload on the same shot.
export class Callouts {
  private lastHit = -Infinity;
  private priorityUntil = -Infinity;
  private playing: HTMLAudioElement | null = null;
  private closed = false;
  headshot(now:number):void {
    const double = now - this.lastHit <= 2.5;
    this.lastHit = double ? -Infinity : now;
    this.priorityUntil = now + (double ? 1.25 : .95);
    this.say(double ? "double-headshot" : "headshot");
  }
  reload(now:number):void {
    if (now >= this.priorityUntil) this.say("reloading");
  }
  private say(cue:Cue):void {
    if (this.closed || !soundState().sfx || typeof Audio === "undefined") return;
    this.playing?.pause();
    const clip = this.playing = new Audio(new URL("art/voices/"+files[cue]+"?v=male1",document.baseURI).href);
    clip.volume = .65;
    void clip.play().catch(()=>{ /* browsers can block audio until user input */ });
  }
  close():void { this.closed=true; this.playing?.pause(); this.playing=null; }
}
