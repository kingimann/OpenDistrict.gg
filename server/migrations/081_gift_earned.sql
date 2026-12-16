-- 081: the money a player starts with cannot be given away (owner, 2026-12-15: "dont allow users to give away the
-- money they are given at the start of the game"). A player may hand another player only money they have earned
-- since: wages, jobs, finds, business and rent income, winnings. Not their starting money, not gifts received
-- (no passing money along a chain of accounts), not loans or card advances, not refunds or insurance, and not what
-- selling things back brings in (buying something with the starting money and selling it would launder it).
--
-- Every credit writes a ledger line: cash credits carry the amount, bank credits (money_to_bank) carry 0 and the
-- amount in the note ("$N into the bank"). A trigger on the ledger keeps players.earned, the running total of earned
-- money; what may still be given is earned minus all the cash already given (party_gives). The kinds that are not
-- earnings are a setting, so they can be tuned without a migration.

INSERT INTO settings (key, value) VALUES
    ('give.unearned_kinds', 'signup,gift_in,bank_withdraw,bank_deposit,to_bank,loan,card_advance,card_charge,auction_refund,franchise_refund,travel_refund,refund,insurance,stock_sale,sale,business_sale,auction_sale,vehicle_sale,sell,confiscated')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE players ADD COLUMN IF NOT EXISTS earned bigint NOT NULL DEFAULT 0;

-- what one ledger line adds to the money earned (0 for kinds that are not earnings)
CREATE OR REPLACE FUNCTION ledger_earned(kind text, amount bigint, note text, unearned text[]) RETURNS bigint
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE
        WHEN kind = ANY (unearned) THEN 0
        WHEN amount > 0 THEN amount
        WHEN amount = 0 AND note ~ '^\$[0-9]+ into the bank$' THEN substring(note FROM '^\$([0-9]+)')::bigint
        ELSE 0 END
$$;

CREATE OR REPLACE FUNCTION ledger_count_earned() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE e bigint;
BEGIN
    e := ledger_earned(NEW.kind, NEW.amount, NEW.note, string_to_array(coalesce((SELECT value FROM settings WHERE key = 'give.unearned_kinds'), ''), ','));
    IF e > 0 THEN UPDATE players SET earned = earned + e WHERE id = NEW.player_id; END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ledger_earned ON ledger;
CREATE TRIGGER ledger_earned AFTER INSERT ON ledger FOR EACH ROW EXECUTE FUNCTION ledger_count_earned();

-- the money earned so far by everyone, from the ledger
UPDATE players p SET earned = e.total
FROM (SELECT l.player_id, sum(ledger_earned(l.kind, l.amount, l.note, string_to_array(coalesce((SELECT value FROM settings WHERE key = 'give.unearned_kinds'), ''), ',')))::bigint AS total
      FROM ledger l GROUP BY l.player_id) e
WHERE e.player_id = p.id;

-- how much more cash this player may give away
CREATE OR REPLACE FUNCTION gift_allowance(player bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT greatest(0, p.earned - coalesce((SELECT sum(g.cash) FROM party_gives g WHERE g.from_id = p.id), 0))::bigint
    FROM players p WHERE p.id = player
$$;

-- giving cash: only earned money (things from the pockets as before)
ALTER FUNCTION party_give(bigint, jsonb) RENAME TO party_give_081;
CREATE FUNCTION party_give(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE amt bigint; can bigint;
BEGIN
    IF body ? 'cash' THEN
        BEGIN
            amt := (body->>'cash')::bigint;
        EXCEPTION WHEN OTHERS THEN
            amt := NULL;
        END;
        can := gift_allowance(player);
        IF amt IS NOT NULL AND amt > 0 AND amt > can THEN
            PERFORM api_fail(403, CASE WHEN can = 0
                THEN 'you can only give money you have earned: the money you started with stays yours'
                ELSE format('you can only give money you have earned: $%s more at most (the money you started with stays yours)', can) END);
        END IF;
    END IF;
    RETURN party_give_081(player, body);
END $$;

-- the party's answer says how much cash may still be given (the give screen shows it)
ALTER FUNCTION party_status(bigint) RENAME TO party_status_081;
CREATE FUNCTION party_status(player bigint) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT party_status_081(player) || jsonb_build_object('giftable', gift_allowance(player))
$$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND p.proname IN ('ledger_earned', 'ledger_count_earned', 'gift_allowance',
                   'party_give', 'party_give_081', 'party_status', 'party_status_081') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
