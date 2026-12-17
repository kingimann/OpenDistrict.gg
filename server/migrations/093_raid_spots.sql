-- 093: more stashes in a raid (owner, 2026-12-17: "in the raids majority of the buildings i cant loot"). Every building of
-- a raided neighbourhood (client/src/extract/game.ts D_BUILD) can now be walked into, each with the stashes of its
-- inside, so a raid needs more of the server's spots than 086/087's 44: spots 45 to 84, in the order of the page's
-- SPOT_KIND. Every raid (the yard, a place, a neighbourhood, a zombie run) makes an inventory for each spot; the yard and
-- places leave the new ones unused.
INSERT INTO raid_spots (n, kind, label) VALUES
    (45, 'shelf', 'Shelves'), (46, 'crate', 'Crate'), (47, 'safe', 'Safe'), (48, 'locker', 'Locker'), (49, 'bag', 'Holdall'),
    (50, 'desk', 'Desk'), (51, 'shelf', 'Shelves'), (52, 'crate', 'Crate'), (53, 'cabinet', 'Filing cabinet'), (54, 'shelf', 'Shelves'),
    (55, 'crate', 'Crate'), (56, 'safe', 'Safe'), (57, 'locker', 'Locker'), (58, 'bag', 'Holdall'), (59, 'desk', 'Desk'),
    (60, 'shelf', 'Shelves'), (61, 'crate', 'Crate'), (62, 'safe', 'Safe'), (63, 'shelf', 'Shelves'), (64, 'crate', 'Crate'),
    (65, 'locker', 'Locker'), (66, 'bag', 'Holdall'), (67, 'desk', 'Desk'), (68, 'car', 'Car'), (69, 'shelf', 'Shelves'),
    (70, 'crate', 'Crate'), (71, 'safe', 'Safe'), (72, 'cabinet', 'Filing cabinet'), (73, 'shelf', 'Shelves'), (74, 'crate', 'Crate'),
    (75, 'locker', 'Locker'), (76, 'bag', 'Holdall'), (77, 'desk', 'Desk'), (78, 'safe', 'Safe'), (79, 'shelf', 'Shelves'),
    (80, 'crate', 'Crate'), (81, 'safe', 'Safe'), (82, 'crate', 'Crate'), (83, 'crate', 'Crate'), (84, 'crate', 'Crate')
ON CONFLICT (n) DO NOTHING;
