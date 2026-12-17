-- 096: three rows of pockets (owner, 2026-12-17: "give user 3 rows of inventory space"). The pockets everyone has go from
-- 6×1 to 6×3 (067's inv.pocket_rows). The hotbar is still their first row (client/src/inventory.ts); what is already in
-- the pockets stays where it is, and bags still add their own sections (they start at 500 and up, clear of these).
UPDATE settings SET value = '3' WHERE key = 'inv.pocket_rows';
