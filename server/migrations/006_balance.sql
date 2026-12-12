-- 006_balance: make the first playable version feel alive (owner, 2026-12-12: "a playable version"). With the
-- original numbers a house returned about 0.05% of its price a day (payback in about 19 years). The income multiplier
-- (a setting, editable at run time) raises every category's income 1250 times, keeping their ratios: a house now
-- pays back its price in about two days of real time, restaurants and other unlockable businesses faster.
UPDATE settings SET value = '1250' WHERE key = 'economy.income_multiplier';
