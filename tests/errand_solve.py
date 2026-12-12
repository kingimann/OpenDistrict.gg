#!/usr/bin/env python3
"""Plays an errand game (migration 030) for tests/api_test.sh. Reads the ErrandGame answer on stdin and prints
{"answer": {...}, "lastMs": n}: the body for /api/street/errand/finish without its id, and the latest time it claims
(the test waits until about then, since the server refuses claims of more time than really passed).

usage: errand_solve.py good|bad|quick [solution-json]
  good   a person who gets it right, with human gaps between answers
  bad    a person who gets it wrong
  quick  a script: every answer a few milliseconds after the cue
The pipes game needs the server's solution (params->'sol', read from the database by the test) for `good`."""
import json, sys

mode = sys.argv[1]
g = json.load(sys.stdin)
sol = json.loads(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2] else []
gap = 5 if mode == "quick" else 450
out = {}
t = 0

if g["game"] == "parcels":
    picks = []
    for r in g["parcels"]:
        t += gap
        want = r["parcel"][len("No. "):]
        right = r["doors"].index(want)
        picks.append({"door": right if mode != "bad" else (right + 1) % len(r["doors"]), "t": t})
    out = {"picks": picks}
elif g["game"] == "shelf":
    s = g["shelf"]
    t = s["showMs"]
    picks = []
    items = [s["shelf"].index(x) for x in s["list"]] if mode != "bad" else [i for i, x in enumerate(s["shelf"]) if x not in s["list"]][: len(s["list"])]
    for i in items:
        t += gap
        picks.append({"item": i, "t": t})
    out = {"picks": picks}
elif g["game"] == "pipes":
    turns = []
    for cell, n in sol if mode != "bad" else [[0, 1]]:
        for _ in range(n):
            t += 5 if mode == "quick" else 220
            turns.append({"cell": cell, "t": t})
    out = {"turns": turns}
elif g["game"] == "timing":
    tm = g["timing"]
    per = tm["periodMs"]
    cue = tm["firstMs"]
    taps = []
    for z in tm["rounds"]:
        if mode == "quick":
            t = cue + 5
        else:
            mid = (z["lo"] + z["hi"]) / 2
            t = cue + 300
            while True:
                x = (t - cue) / per + z["phase"]
                pos = 1 - abs(2 * (x - int(x)) - 1)
                inside = abs(pos - mid) < (z["hi"] - z["lo"]) / 4
                if inside == (mode != "bad"):
                    break
                t += 5
        taps.append(round(t))
        cue = t + tm["gapMs"]
    out = {"taps": taps}
elif g["game"] == "sort":
    # the trays: the papers' words are the test's own knowledge here (errand_words, by heading)
    words = sol or {}
    sorts = []
    for p in g["sort"]["papers"]:
        t += gap
        tray = words.get(p, g["sort"]["trays"][0])
        if mode == "bad":
            tray = next(x for x in g["sort"]["trays"] if x != tray)
        sorts.append({"tray": tray, "t": t})
    out = {"sorts": sorts}
print(json.dumps({"answer": out, "lastMs": t}))
