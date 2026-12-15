-- Smarter people and police, and more ways to deal with them (owner, 2026-12-15: "Make the peds, police more smarter,
-- more ways to interact with them"). All decided here; every chance, amount and cooldown is a setting.
--
-- People (POST /api/street/act, as before):
--   number      ask for their number: someone who likes you (rel >= street.number_rel) gives it and texts you, so they
--               are in your phone; they like you a little more. Once per person.
--   sell        sell them something from your pockets ({slot}): a share of its price by how they look (well-dressed
--               pay more), once a day per person; not someone angry or scared, or who knows what you are.
--   threaten    lean on them for cash without the game: the scared and the drunk hand some over; the angry, gang
--               members and off-duty officers fight back or call it in; others may call the police. A crime: not for
--               guests, notoriety, and the same cooldown as robbing.
--   ask_police  "seen any police?": how many officers are out round here, and how hot the area is for you.
-- Officers on foot ({as: "police"}):
--   record      "am I in trouble?": your standing; a wanted player may be recognised and stopped there and then.
--   surrender   turn yourself in: a lighter sentence (street.surrender_discount off the jail time, the fine halved).
--   report      report another player's crime near here (an open police report within street.witness_m, in the last
--               street.witness_window_s): a reward and +1 reputation, and the police get there sooner. Once per report.
--   tip         inform on the gang whose turf this is: a reward and less notoriety, once per street.tip_cooldown_h;
--               the gangs remember it (their members here are hostile for a day).
-- Police on patrol: a wanted player out on the street may be spotted by a patrol with no one calling it in
-- (police.spot_per_min per star, more where the area remembers them, never inside a building), which sends officers
-- as a report does.

INSERT INTO settings (key, value) VALUES
    ('street.number_rel', '2'),             -- how much someone must like you to give their number
    ('street.sell_share', '0.35'),          -- a passer-by pays this share of an item's price
    ('street.sell_share_rich', '0.6'),      -- a well-dressed one this share
    ('street.threat_cash_min', '8'),        -- what a threat gets, before how they look
    ('street.threat_cash_max', '45'),
    ('street.threat_call', '0.4'),          -- a calm person threatened calls the police with this chance
    ('street.infamy_threaten', '3'),
    ('street.surrender_discount', '0.5'),   -- off the jail time for turning yourself in (and the fine halved)
    ('street.witness_m', '150'),            -- a crime this near can be reported
    ('street.witness_window_s', '600'),     -- for this long after it was called in
    ('street.witness_reward', '40'),
    ('street.witness_faster_s', '10'),      -- the police get there this much sooner
    ('street.tip_reward_min', '60'),
    ('street.tip_reward_max', '160'),
    ('street.tip_notoriety', '5'),          -- notoriety off for a tip
    ('street.tip_cooldown_h', '6'),
    ('street.tip_grudge_h', '24'),          -- gang members of the area are hostile this long after a tip
    ('police.spot_per_min', '0.08'),        -- a patrol spots a wanted player: chance a minute per star
    ('police.spot_heat_x', '0.04'),         -- times (1 + this × the area's heat)
    ('police.spot_gap_s', '45')             -- not again for this long after a report or a spot
ON CONFLICT (key) DO NOTHING;

ALTER TABLE street_contacts ADD COLUMN IF NOT EXISTS number_at timestamptz;
ALTER TABLE street_contacts ADD COLUMN IF NOT EXISTS sold_at timestamptz;
ALTER TABLE players ADD COLUMN IF NOT EXISTS street_threat_at timestamptz;
ALTER TABLE players ADD COLUMN IF NOT EXISTS street_tip_at timestamptz;
ALTER TABLE players ADD COLUMN IF NOT EXISTS street_tip_area text;
ALTER TABLE players ADD COLUMN IF NOT EXISTS police_spot_at timestamptz;

-- Who reported which crime (once each).
CREATE TABLE IF NOT EXISTS street_witnesses (
    report_id  bigint NOT NULL REFERENCES police_reports(id) ON DELETE CASCADE,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    at         timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (report_id, player_id)
);
ALTER TABLE street_witnesses ENABLE ROW LEVEL SECURITY;

-- Cash in or out, with its ledger line; null when there is not enough.
CREATE OR REPLACE FUNCTION street_pay(player bigint, amount bigint, kind text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE bal bigint;
BEGIN
    UPDATE players SET cash = cash + amount WHERE id = player AND cash + amount >= 0 RETURNING cash INTO bal;
    IF bal IS NOT NULL AND amount <> 0 THEN
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, amount, bal, kind);
    END IF;
    RETURN bal;
END $$;

-- Officers out after anyone near a point, and how hot the area is for this player, in words.
CREATE OR REPLACE FUNCTION street_police_near(player bigint, pt geometry) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE n integer; h double precision := street_heat(player, pt); w integer := street_wanted(player); line text;
BEGIN
    SELECT count(*) INTO n FROM police_units u WHERE u.state <> 'done'
      AND ST_DWithin(coalesce(u.target, u.from_pt)::geography, pt::geography, 600);
    line := CASE WHEN n = 0 THEN 'No cops round here right now.'
                 WHEN n = 1 THEN 'There''s one officer about, not far.'
                 ELSE format('I''ve seen %s of them about. Something''s going on.', n) END;
    line := line || CASE WHEN h >= 10 THEN ' And people round here are talking about you.'
                         WHEN h >= 3 THEN ' Folk here have heard things about you.' ELSE '' END;
    IF w >= 3 THEN
        line := line || ' If I were you I''d keep off the main streets.';
    END IF;
    RETURN line;
END $$;

-- Inside a building, out of the police's sight: at the end of a walk to a property (034), or now anywhere in a
-- building's outline (since 068 a walk ends inside the building).
CREATE OR REPLACE FUNCTION police_player_inside(player bigint, here geometry) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM trips t WHERE t.player_id = player AND t.to_property_id IS NOT NULL AND t.arrive_at <= now()
                   AND t.id = (SELECT max(id) FROM trips WHERE player_id = player)
                   AND ST_DWithin(t.to_pt::geography, here::geography, 3))
        OR EXISTS (SELECT 1 FROM properties p WHERE p.footprint && ST_Expand(here, 0.0005) AND ST_Contains(p.footprint, here)
                   AND NOT EXISTS (SELECT 1 FROM trips t WHERE t.player_id = player AND t.status = 'moving'))
$$;

-- A patrol may spot a wanted player on the street: officers sent as for a report.
CREATE OR REPLACE FUNCTION police_patrol_spot(player bigint) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE w integer := street_wanted(player); here geometry; pl players; mins double precision; p double precision;
BEGIN
    IF w <= 0 THEN
        RETURN false;
    END IF;
    SELECT * INTO pl FROM players WHERE id = player FOR UPDATE;
    IF pl.jailed_until > now() OR EXISTS (SELECT 1 FROM police_units WHERE player_id = player AND state <> 'done')
       OR EXISTS (SELECT 1 FROM police_reports WHERE player_id = player AND settled_at IS NULL) THEN
        UPDATE players SET police_spot_at = now() WHERE id = player;
        RETURN false;
    END IF;
    IF pl.police_spot_at IS NULL THEN
        UPDATE players SET police_spot_at = now() WHERE id = player;
        RETURN false;
    END IF;
    mins := extract(epoch FROM now() - pl.police_spot_at) / 60;
    IF mins * 60 < setting_num('police.spot_gap_s', 45) THEN
        RETURN false;
    END IF;
    here := travel_position(player);
    UPDATE players SET police_spot_at = now() WHERE id = player;
    IF here IS NULL OR police_player_inside(player, here) THEN
        RETURN false;   -- out of sight indoors
    END IF;
    p := least(0.9, setting_num('police.spot_per_min', 0.08) * w * (1 + setting_num('police.spot_heat_x', 0.04) * street_heat(player, here)));
    IF random() >= 1 - power(1 - p, least(mins, 10)) THEN
        RETURN false;
    END IF;
    PERFORM street_report(player, NULL, here, 'patrol');
    PERFORM police_say(player, 'A patrol has spotted you. Get out of sight.');
    RETURN true;
END $$;

-- The new things to do with people and officers.
CREATE OR REPLACE FUNCTION street_act_more(player bigint, body jsonb, pt geometry) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE action text := body->>'action'; c street_contacts; pr jsonb; gang jsonb; line text; amount bigint; bal bigint;
        inv bigint; it inv_items; k item_kinds; w integer; r police_reports; area text; pl players; jail timestamptz;
        fine bigint; nr text;
BEGIN
    c := street_contact(player, body);
    pr := street_profile(c.ped, pt);
    gang := street_gang_of(c.ped, pt);
    SELECT * INTO pl FROM players WHERE id = player;
    -- ---- officers
    IF body->>'as' = 'police' THEN
        w := street_wanted(player);
        IF action = 'record' THEN
            IF w > 0 AND street_hash01(c.ped || ':' || player || ':' || floor(extract(epoch FROM now()) / 300)) < 0.25 + 0.15 * w THEN
                PERFORM street_report(player, c.ped, pt, 'recognised');
                RETURN street_reply(player, action, c, 'Wait a minute... you''re the one we''re looking for. Stay right there!', NULL, NULL);
            END IF;
            line := CASE WHEN w >= 3 THEN 'You look like trouble. Move along.'
                         WHEN w > 0 THEN 'Keep your nose clean and you''ll be fine.'
                         WHEN street_notoriety(player) >= 30 THEN 'Nothing on you today. But I''ve heard your name.'
                         ELSE 'Clean as a whistle. Have a good day.' END;
            RETURN street_reply(player, action, c, line, NULL, NULL);
        ELSIF action = 'surrender' THEN
            IF w <= 0 THEN
                RETURN street_reply(player, action, c, 'Turn yourself in? For what? Off you go.', NULL, NULL);
            END IF;
            IF w + 1 >= setting_num('street.jail_from_wanted', 3) THEN
                jail := now() + make_interval(secs => (setting_num('street.jail_minutes_per_star', 4) * 60 * (w + 1)
                                                       * (1 - setting_num('street.surrender_discount', 0.5)))::int);
                UPDATE players SET jailed_until = jail, wanted = 0, wanted_at = NULL WHERE id = player;
                line := 'Smart move. The judge goes easy on you: jail until ' || to_char(jail AT TIME ZONE 'UTC', 'HH24:MI') || ' UTC.';
            ELSE
                SELECT least(cash, greatest(setting_num('street.fine_min', 50)::bigint / 2, round(cash * setting_num('street.fine_pct', 10) / 200)))
                INTO fine FROM players WHERE id = player;
                PERFORM street_pay(player, -fine, 'fine');
                UPDATE players SET wanted = 0, wanted_at = NULL WHERE id = player;
                line := format('Good of you to come forward. A $%s fine and we''ll call it square.', fine);
            END IF;
            UPDATE police_units SET state = 'done' WHERE player_id = player AND state <> 'done';
            UPDATE police_reports SET settled_at = now(), outcome = 'surrendered' WHERE player_id = player AND settled_at IS NULL;
            RETURN street_reply(player, action, c, line, NULL, NULL);
        ELSIF action = 'report' THEN
            SELECT * INTO r FROM police_reports pr2
            WHERE pr2.player_id <> player AND pr2.settled_at IS NULL
              AND pr2.created_at > now() - make_interval(secs => setting_num('street.witness_window_s', 600))
              AND ST_DWithin(pr2.place::geography, pt::geography, setting_num('street.witness_m', 150))
              AND NOT EXISTS (SELECT 1 FROM street_witnesses sw WHERE sw.report_id = pr2.id AND sw.player_id = player)
            ORDER BY pr2.created_at DESC LIMIT 1;
            IF r.id IS NULL THEN
                RETURN street_reply(player, action, c, 'Report what? Nothing''s been called in round here.', NULL, NULL);
            END IF;
            INSERT INTO street_witnesses (report_id, player_id) VALUES (r.id, player);
            UPDATE police_reports SET due_at = greatest(now() + interval '3 seconds', due_at - make_interval(secs => setting_num('street.witness_faster_s', 10)))
            WHERE id = r.id;
            UPDATE police_units SET due_at = greatest(now() + interval '3 seconds', due_at - make_interval(secs => setting_num('street.witness_faster_s', 10)))
            WHERE report_id = r.id AND state = 'responding';
            amount := setting_num('street.witness_reward', 40)::bigint;
            PERFORM street_pay(player, amount, 'witness');
            UPDATE players SET reputation = reputation + 1 WHERE id = player;
            RETURN street_reply(player, action, c, format('Thanks, that helps. We''re on our way. (+$%s, +1 reputation)', amount), NULL, NULL);
        ELSIF action = 'tip' THEN
            area := street_tile_key(pt, 14);
            IF street_turf(split_part(area, '/', 1)::bigint, split_part(area, '/', 2)::bigint) IS NULL THEN
                RETURN street_reply(player, action, c, 'A gang? Round here? Not that I know of.', NULL, NULL);
            END IF;
            IF pl.street_tip_at > now() - make_interval(hours => setting_num('street.tip_cooldown_h', 6)::int) THEN
                RETURN street_reply(player, action, c, 'You again? We''re still checking your last one.', NULL, NULL);
            END IF;
            amount := (setting_num('street.tip_reward_min', 60) + floor(random() * (setting_num('street.tip_reward_max', 160) - setting_num('street.tip_reward_min', 60))))::bigint;
            PERFORM street_pay(player, amount, 'tip');
            PERFORM street_notoriety(player);
            UPDATE players SET notoriety = greatest(0, notoriety - setting_num('street.tip_notoriety', 5)), notoriety_at = now(),
                               street_tip_at = now(), street_tip_area = street_tile_key(pt, 11)
            WHERE id = player;
            RETURN street_reply(player, action, c, format('Good to know. Here''s something for your trouble ($%s). Watch your back: they''ll find out.', amount), NULL, NULL);
        END IF;
        RETURN NULL;
    END IF;
    -- ---- people
    IF action IN ('number', 'sell', 'ask_police') AND street_recognises(player, c.ped, pt) THEN
        RETURN NULL;   -- 028's answer: they know who you are
    END IF;
    IF action = 'number' THEN
        IF c.number_at IS NOT NULL THEN
            RETURN street_reply(player, action, c, 'You''ve already got it. Text me!', NULL, NULL);
        END IF;
        IF c.rel < setting_num('street.number_rel', 2) OR c.mood IN ('angry', 'scared') OR gang IS NOT NULL THEN
            UPDATE street_contacts SET rel = greatest(-10, rel - CASE WHEN c.rel < 0 THEN 1 ELSE 0 END) WHERE player_id = player AND ped = c.ped RETURNING * INTO c;
            RETURN street_reply(player, action, c, CASE WHEN gang IS NOT NULL THEN 'You don''t get our numbers. We find you.'
                ELSE 'My number? We''ve only just met.' END, NULL, NULL);
        END IF;
        nr := '555-' || lpad((1000 + floor(street_hash01(c.ped || ':nr') * 9000))::text, 4, '0');
        UPDATE street_contacts SET number_at = now(), rel = least(10, rel + 1) WHERE player_id = player AND ped = c.ped RETURNING * INTO c;
        PERFORM phone_text(player, 'ped:' || c.ped, c.name, format('Hey, it''s %s (%s). Good to meet you. Text me if you need anything.', c.name, nr));
        RETURN street_reply(player, action, c, format('Sure, it''s %s. I''ll text you so you have it.', nr), NULL, NULL);
    ELSIF action = 'sell' THEN
        IF c.mood IN ('angry', 'scared') OR (c.sold_at IS NOT NULL AND c.sold_at > now() - interval '1 day') THEN
            RETURN street_reply(player, action, c, CASE WHEN c.sold_at IS NOT NULL THEN 'I already bought something off you today.'
                ELSE 'I''m not buying anything from you.' END, NULL, NULL);
        END IF;
        inv := inv_player(player);
        BEGIN
            SELECT * INTO it FROM inv_items WHERE inventory_id = inv AND slot = (body->>'slot')::int AND slot >= 0;
        EXCEPTION WHEN OTHERS THEN
            PERFORM api_fail(400, 'sell what? pick something from your pockets');
        END;
        IF it.kind IS NULL THEN
            PERFORM api_fail(400, 'sell what? pick something from your pockets');
        END IF;
        SELECT * INTO k FROM item_kinds WHERE code = it.kind;
        IF it.kind = 'cash' OR it.kind LIKE 'phone\_%' OR coalesce(k.price, 0) <= 0 THEN
            RETURN street_reply(player, action, c, 'What would I want that for?', NULL, NULL);
        END IF;
        amount := greatest(1, round(k.price * CASE WHEN pr->>'wealth' = 'well-dressed' THEN setting_num('street.sell_share_rich', 0.6)
                                                    ELSE setting_num('street.sell_share', 0.35) END))::bigint;
        IF it.qty > 1 THEN
            UPDATE inv_items SET qty = qty - 1 WHERE inventory_id = inv AND slot = it.slot;
        ELSE
            DELETE FROM inv_items WHERE inventory_id = inv AND slot = it.slot;
        END IF;
        PERFORM street_pay(player, amount, 'street_sale');
        UPDATE street_contacts SET sold_at = now(), rel = least(10, rel + 1) WHERE player_id = player AND ped = c.ped RETURNING * INTO c;
        RETURN street_reply(player, action, c, format('%s for $%s? Deal.', k.label, amount), NULL, NULL)
            || jsonb_build_object('sold', it.kind, 'price', amount);
    ELSIF action = 'ask_police' THEN
        IF gang IS NOT NULL THEN
            RETURN street_reply(player, action, c, 'We don''t talk about the police. ' || street_police_near(player, pt), NULL, NULL);
        END IF;
        IF c.mood = 'angry' AND c.rel < 1 THEN
            RETURN street_reply(player, action, c, 'Why, what have you done?', NULL, NULL);
        END IF;
        RETURN street_reply(player, action, c, street_police_near(player, pt), NULL, NULL);
    ELSIF action = 'threaten' THEN
        IF pl.is_guest THEN
            PERFORM api_fail(403, 'make an account first: street crime is for players with an account');
        END IF;
        IF pl.street_threat_at > now() - make_interval(secs => setting_num('street.crime_cooldown_s', 120)) THEN
            PERFORM api_fail(429, 'lie low a little before the next one');
        END IF;
        UPDATE players SET street_threat_at = now() WHERE id = player;
        PERFORM street_infamy(player, pt, setting_num('street.infamy_threaten', 3));
        UPDATE street_contacts SET rel = greatest(-10, rel - 3) WHERE player_id = player AND ped = c.ped RETURNING * INTO c;
        IF gang IS NOT NULL THEN
            amount := street_beating(player, gang->>'name');
            UPDATE street_contacts SET mood = 'angry' WHERE player_id = player AND ped = c.ped RETURNING * INTO c;
            RETURN street_reply(player, action, c, format('You picked the wrong one. %s took $%s off you.', gang->>'name', amount), NULL, NULL);
        END IF;
        IF pr->>'occupation' = 'off-duty police officer' THEN
            PERFORM street_add_wanted(player, 1);
            PERFORM street_report(player, c.ped, pt, 'officer');
            RETURN street_reply(player, action, c, 'Bad idea. I''m a police officer. Backup''s on the way.', NULL, NULL);
        END IF;
        IF c.mood IN ('scared', 'drunk') OR (c.mood = 'tired' AND street_hash01(c.ped || ':' || player || ':threat') < 0.5) THEN
            amount := (setting_num('street.threat_cash_min', 8) + floor(street_hash01(c.ped || ':cash') * (setting_num('street.threat_cash_max', 45) - setting_num('street.threat_cash_min', 8)))
                       * CASE WHEN pr->>'wealth' = 'well-dressed' THEN 2 ELSE 1 END)::bigint;
            PERFORM street_pay(player, amount, 'street_threat');
            UPDATE street_contacts SET mood = 'scared' WHERE player_id = player AND ped = c.ped RETURNING * INTO c;
            PERFORM street_set_mood(c.ped, 'scared', 30);
            line := format('Okay, okay! Take it! ($%s)', amount);
            IF random() < setting_num('street.threat_call', 0.4) / 2 THEN
                PERFORM street_report(player, c.ped, pt, 'threaten');
                line := line || ' As you walk off they get their phone out.';
            END IF;
            RETURN street_reply(player, action, c, line, NULL, NULL);
        END IF;
        IF c.mood = 'angry' THEN
            PERFORM street_add_wanted(player, 1);
            PERFORM street_report(player, c.ped, pt, 'threaten');
            UPDATE street_contacts SET mood = 'angry' WHERE player_id = player AND ped = c.ped RETURNING * INTO c;
            RETURN street_reply(player, action, c, 'Try it. Go on. ... Police? Yes, I''d like to report someone.', NULL, NULL);
        END IF;
        PERFORM street_set_mood(c.ped, 'scared', 20);
        UPDATE street_contacts SET mood = 'scared' WHERE player_id = player AND ped = c.ped RETURNING * INTO c;
        line := 'I''ve got nothing for you! Leave me alone!';
        IF random() < setting_num('street.threat_call', 0.4) THEN
            PERFORM street_add_wanted(player, 1);
            PERFORM street_report(player, c.ped, pt, 'threaten');
            line := line || ' (they are calling the police)';
        END IF;
        RETURN street_reply(player, action, c, line, NULL, NULL);
    END IF;
    RETURN NULL;
END $$;

-- 028's street_act, with the new things first; a gang whose turf you informed on is hostile for a while.
ALTER FUNCTION street_act(bigint, jsonb) RENAME TO street_act_028;
CREATE FUNCTION street_act(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pt geometry; r jsonb; c street_contacts; gang jsonb; pl players;
BEGIN
    IF body->>'action' IN ('number', 'sell', 'threaten', 'ask_police', 'record', 'surrender', 'report', 'tip') THEN
        pt := street_check(player, body);
        IF body->>'as' = 'police' AND body->>'action' NOT IN ('record', 'surrender', 'report', 'tip') THEN
            PERFORM api_fail(400, 'an officer will not do that');
        END IF;
        IF coalesce(body->>'as', '') <> 'police' AND body->>'action' IN ('record', 'surrender', 'report', 'tip') THEN
            PERFORM api_fail(400, 'ask a police officer');
        END IF;
        r := street_act_more(player, body, pt);
        IF r IS NOT NULL THEN
            RETURN r;
        END IF;
        IF body->>'action' IN ('number', 'sell', 'ask_police') THEN
            -- recognised: 028's answer to talking
            RETURN street_act_028(player, jsonb_set(body, '{action}', '"talk"')) || jsonb_build_object('action', body->>'action');
        END IF;
        PERFORM api_fail(400, 'what do you want to do?');
    END IF;
    -- a gang's member, after you informed on them here
    SELECT * INTO pl FROM players WHERE id = player;
    IF pl.street_tip_at > now() - make_interval(hours => setting_num('street.tip_grudge_h', 24)::int)
       AND split_part(coalesce(body->>'ped', ''), '/', 4) LIKE 'g%' AND body->>'action' IN ('talk', 'compliment', 'recruit') THEN
        pt := street_check(player, body);
        gang := street_gang_of(body->>'ped', pt);
        IF gang IS NOT NULL AND street_tile_key(pt, 11) = pl.street_tip_area THEN
            c := street_contact(player, body);
            UPDATE street_contacts SET rel = greatest(-10, rel - 2), mood = 'angry' WHERE player_id = player AND ped = c.ped RETURNING * INTO c;
            RETURN street_reply(player, body->>'action', c, format('We know you talked to the police. %s doesn''t forget. Get lost.', gang->>'name'), NULL, NULL);
        END IF;
    END IF;
    RETURN street_act_028(player, body);
END $$;

-- 034's street status, after a patrol has had its chance to spot a wanted player.
ALTER FUNCTION street_status(bigint) RENAME TO street_status_034;
CREATE FUNCTION street_status(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF player > 0 THEN
        PERFORM police_patrol_spot(player);
    END IF;
    RETURN street_status_034(player);
END $$;

DO $$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['street_pay(bigint, bigint, text)', 'street_police_near(bigint, geometry)', 'police_patrol_spot(bigint)',
                             'street_act_more(bigint, jsonb, geometry)', 'street_act(bigint, jsonb)', 'street_act_028(bigint, jsonb)',
                             'street_status(bigint)', 'street_status_034(bigint)'] LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
