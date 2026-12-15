-- 053: the new character style (owner, 2026-12-15: "this is our character style now"). The player's character is a
-- man or a woman in a tee, jeans and sneakers (client/art/people), recoloured to the player's choice (client/src/kian.ts):
-- the body, then the skin, hair, tee, jeans and shoe colours. The choices of 052 (the first character's hair, jacket,
-- pants and so on) go; looks saved with them start again from the default.
DELETE FROM look_parts;
INSERT INTO look_parts (part, choices) VALUES
    ('body', 2), ('skin', 5), ('hair', 5), ('top', 8), ('pants', 6), ('shoes', 5);
UPDATE player_looks SET look = '{}', updated_at = now() WHERE look <> '{}';
