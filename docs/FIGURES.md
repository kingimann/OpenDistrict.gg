# The people as figures

The owner asked: "can we do 2d characters too, so when you click on peds or police you see a preview of them". They
saw three previews and approved the third ("much better", then two fixes to the walk). Code: `client/src/figures.ts`.
Tests: `tests/figures_unit.mjs`, and the figure checks in `tests/browser/taps.js` and `tests/browser/police.js`.

## What a figure is

* **Full body.** An adult is about 6.5 heads tall, with a real neck and shoulders. The art is our own flat vector style: no real people, no
  brands, no logos and no text in the art.
* **The same person every time.** A figure is drawn from the person's id, so the street's dot and the figure on
  their card are the same person.
  * Skin, hair, top colour and bag come from the street's own look (`street.ts`).
  * Job and age come from what the server says they look like (`street_look`: office worker, builder, nurse,
    student, retiree, delivery rider and so on) once you are near enough to see.
  * Police wear the uniform: cap, belt and pouches, radio, a plain badge. Gang members wear their gang's colour in a
    hoodie or bandana.
* **A skeleton.** Each limb has two parts and a joint: thigh and shin at the knee, upper arm and forearm at the
  elbow, a foot at the ankle. Every pivot is an explicit point in the figure's own coordinates, and nothing is
  stretched.
* **Two views.**
  * Walking and running are drawn side-on. The far limbs are darker and behind the body.
  * Standing, talking, calling and the radio are drawn facing you.

## How they move

One small loop poses every figure on the page each frame. It skips figures that are off screen or hidden, and stops
when there are none. On a device that asks for reduced motion, figures stand still.

* **Walk.**
  * The feet follow the ground and the legs are solved from them (two-bone IK, the knee bending forward), so a
    planted foot stays still while the body moves over it.
  * The foot lands heel first and rolls onto the toe to push off.
  * The hip follows one smooth curve: lowest as each foot lands, highest when that foot is right under it. The
    standing leg is nearly straight at mid-step, and the bend is on the swinging leg. The knee never snaps: the
    largest change is under 4 degrees per half a percent of the stride (`tests/figures_unit.mjs`).
  * The arms swing against the legs with bent elbows. The head moves less than the body.
* **Run.**
  * A longer stride, the knees up, a forward lean and elbows at about 90 degrees.
  * There is a moment with both feet off the ground.
  * The planted leg never over-reaches.
* **Standing.** Breathing, a blink now and then, the weight moving from one leg to the other (the free knee bends),
  and a look to the side every few seconds.
* **Mood.**
  * Angry: arms folded.
  * Drunk: a sway.
  * Scared: a tremble and quick glances.
  * Happy: a little bounce.
  * Tired: a slower walk and the head down.
* **Talking** with you: a hand that goes with the words, and a nod.
* **On the phone to the police:** the elbow up, the phone at the ear.
* **Police on the radio:** a hand up on the shoulder radio.

## Where they show

* **A person's card** (tap someone on the street). The figure does what the person is doing:
  * talking with you;
  * on the phone if they are calling the police;
  * running in a chase;
  * walking to a call;
  * on the radio otherwise (police units).
* **The police stop:** the officer who stopped you.
* **The hover tooltip** (desktop): a small still figure.
* Later: the figures who walk around inside stores (store interiors), and perhaps the map's dots when zoomed right in.
