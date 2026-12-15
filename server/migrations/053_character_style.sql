-- 053: the new character style and wardrobe (owner, 2026-12-15: "this is our character style now", "add different
-- clothing, hair styles, shoes", "full character customisation no height"). The player's character is a man or a woman
-- (client/art/people) dressed by client/src/wardrobe.ts: styles (hair, facial hair, top, bottoms, shoes, hat, glasses)
-- and colours (skin, hair, top, pants, shoes, hat). These counts must match wardrobe.ts's lists. The choices of 052
-- (the first character's hair, jacket, pants and so on) go; looks saved with them start again from the default.
DELETE FROM look_parts;
INSERT INTO look_parts (part, choices) VALUES
    ('body', 2), ('hairStyle', 8), ('facial', 5), ('topStyle', 5), ('legStyle', 4), ('shoeStyle', 3), ('hat', 3), ('glasses', 3),
    ('skin', 5), ('hair', 6), ('top', 8), ('pants', 6), ('shoes', 5), ('hatColour', 8);
UPDATE player_looks SET look = '{}', updated_at = now() WHERE look <> '{}';
