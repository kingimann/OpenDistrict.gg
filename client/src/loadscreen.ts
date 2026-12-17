// The loading screens' own little script (dist/loadscreen.js, loaded `async` by every page that has a loading screen,
// ahead of the game's code): starts the stages already in the page (loadstage.ts) and the screen's tips. It imports
// nothing heavy, so it runs as soon as it arrives, whatever the game is still loading.
import { CASINO_TIPS, rotateTips, startStage } from "./loadstage.js";

const TIPS: Record<string, string[]> = {
  extraction: [
    "WASD to move, Shift to sprint, E to search. Get to a green zone before the clock runs out.",
    "Heavy things slow you down: leave the junk, keep the cash.",
    "Run out of time before you get out and everything in the bag is lost.",
    "The police walk the main street. Use the alleys.",
    "Help someone find their keys and they may tell you where the stash is.",
  ],
  zombies: [
    "Kill zombies for cash, then spend it at the supply truck on weapons, medkits and barricades between waves.",
    "Each wave is bigger than the last. Board up the yard while you can.",
    "Keep moving: a zombie that reaches you shoves you around.",
    "The farm has two bridges to hold; the arena has nowhere to hide.",
    "Your best wave is kept on this device. Beat it.",
  ],
};

for (const el of document.querySelectorAll<HTMLElement>(".ls-stage")) startStage(el);
const casino = document.querySelector<HTMLElement>("#cs-loading .ls-tip");
if (casino) rotateTips(casino, CASINO_TIPS);
const mode = document.getElementById("bd-loading")?.dataset["mode"] ?? "", tip = document.getElementById("bl-tip");
if (tip && TIPS[mode]) rotateTips(tip, TIPS[mode]!);
