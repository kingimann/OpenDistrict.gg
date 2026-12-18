#!/usr/bin/env python3
"""Fails if a real brand (tests/brands.txt) appears in any name or line the game makes up: the database's word lists
and every made-up business name, every gang and place name the words can make, and the people on the street (client/src/street.ts:
every first name with every surname, and what they say). Usage: brand_check.py <psql command...>"""
import re, subprocess, sys, itertools, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
brands = [l.strip() for l in (root / "tests/brands.txt").read_text().splitlines() if l.strip() and not l.startswith("#")]
pattern = re.compile(r"(?<![A-Za-z0-9])(" + "|".join(re.escape(b) for b in sorted(brands, key=len, reverse=True)) + r")(?![A-Za-z0-9])", re.I)

def sql(q):
    out = subprocess.run(sys.argv[1:] + ["-c", q], capture_output=True, text=True, check=True).stdout
    return [l for l in out.splitlines() if l.strip()]

texts = {}
def add(where, items):
    for t in items:
        texts.setdefault(t, where)

add("name_words", sql("SELECT word FROM name_words"))
add("made-up business names", sql("SELECT DISTINCT name FROM properties WHERE name IS NOT NULL AND NOT named_by_owner"))
# the made-up city (migration 106): its street, road and district names
add("city names", sql("SELECT DISTINCT street FROM properties WHERE osm_type = 'c' AND street IS NOT NULL UNION SELECT DISTINCT name FROM roads WHERE osm_id < 0 AND name IS NOT NULL UNION SELECT name FROM city_districts"))
# every name the business words can make, not only those given out so far
kinds = sql("SELECT kind || '|' || slot || '|' || word FROM name_words")
by = {}
for k in kinds:
    kind, slot, word = k.split("|", 2)
    by.setdefault(kind, {}).setdefault(int(slot), []).append(word)
for kind, slots in by.items():
    add("business names (" + kind + ")", [" ".join(p) for p in itertools.product(*[slots[k] for k in sorted(slots)])])
words = sql("SELECT slot || '|' || word FROM gang_words")
s1 = [w.split("|", 1)[1] for w in words if w.startswith("1|")]
s2 = [w.split("|", 1)[1] for w in words if w.startswith("2|")]
add("gang names", [f"The {a} {b}" for a, b in itertools.product(s1, s2)])
# every name the place words can make (029: stores, banks, police stations ...)
pw = {}
for k in sql("SELECT kind || '|' || slot || '|' || word FROM venue_words"):
    kind, slot, word = k.split("|", 2)
    pw.setdefault(kind, {}).setdefault(int(slot), []).append(word)
for kind, slots in pw.items():
    add("place names (" + kind + ")", [" ".join(p) for p in itertools.product(*[slots[k] for k in sorted(slots)])])
add("street lines", sql("SELECT line FROM street_lines"))
src = (root / "client/src/street.ts").read_text()
def arr(name):
    m = re.search(r"const " + name + r"\s*=\s*\[(.*?)\];", src, re.S)
    return re.findall(r'"([^"]*)"', m.group(1)) if m else []
first, sa, sb = arr("FIRST"), arr("SUR_A"), arr("SUR_B")
add("people's names", [f"{f} {a}{b}" for f, a, b in itertools.product(first, sa, sb)])
lines = re.findall(r'"([^"]{12,})"', re.search(r"const LINES.*?\n};", src, re.S).group(0)) + arr("POLICE_LINES")
add("people's lines", lines)

# the errand games' words and the phones (030, 031)
add("errand words", sql("SELECT word FROM errand_words"))
phones = sql("SELECT name FROM phone_models")
add("phone names", phones)
add("phone blurbs", sql("SELECT blurb FROM phone_models"))

bad = [(t, where, m.group(1)) for t, where in texts.items() for m in [pattern.search(t)] if m]

# no look-alikes for the phones either: no word of a phone's name within two letters of a brand (Samsong, Nokla)
def near(a, b):
    a, b = a.lower(), b.lower()
    if abs(len(a) - len(b)) > 2:
        return False
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1] <= 2
for name in phones:
    for w in re.findall(r"[A-Za-z]+", name):
        for b in brands:
            if len(b) >= 4 and len(w) >= 4 and near(w, b):
                bad.append((name, "phone names (look-alike)", b))
print(f"checked {len(texts)} generated names and lines against {len(brands)} brands")
for t, where, b in bad[:30]:
    print(f"  REAL BRAND {b!r} in {where}: {t!r}")
sys.exit(1 if bad else 0)
