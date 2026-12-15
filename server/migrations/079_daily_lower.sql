-- 079: smaller daily rewards (the owner: "lower the prizes for the daily rewards by alot its to much"). Cash on the
-- ladder and the wheel about a tenth of 047/048's, experience about half, goods a third; a bought spin and a research
-- prize's cash in step. Still content rows and settings (content/empire/daily.json matches).
UPDATE daily_rewards d SET cash = v.cash, xp = v.xp FROM (VALUES (1, 50, 10), (2, 75, 15), (3, 100, 20), (4, 150, 25), (5, 200, 30), (6, 300, 40), (7, 600, 75)) v(day, cash, xp)
WHERE d.day = v.day;
UPDATE daily_rewards SET goods = (SELECT coalesce(jsonb_object_agg(key, greatest(2, value::text::int / 3)), '{}'::jsonb) FROM jsonb_each(goods)) WHERE goods <> '{}'::jsonb;
UPDATE spin_prizes p SET amount = v.amount FROM (VALUES ('cash_s', 30), ('cash_m', 120), ('jackpot', 2500), ('goods', 5), ('research', 1), ('xp', 30), ('energy', 20)) v(code, amount)
WHERE p.code = v.code;
UPDATE settings SET value = '250' WHERE key = 'daily.spin_cost' AND value = '2500';
UPDATE settings SET value = '40' WHERE key = 'daily.research_cash_hour' AND value = '400';
