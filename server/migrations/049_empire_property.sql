-- 049: the property market: tenants, auctions and insurance (docs/EMPIRE.md, "Property: tenants, auctions, insurance").
--
-- Tenancy: an owned property can be put up for rent at a rent per period. While it is listed or let, the building's
-- own income (property_income) stops: the tenant's rent replaces it, and a listed, empty building earns nothing.
-- NPC tenants turn up at random: the chance per hour falls as the asked rent rises above the area's market rent
-- (floor area x category x upgrades x the neighbourhood's prosperity) and rises with the building's quality
-- (condition, utilities, upgrades). Each tenant has a reliability: every period they pay, or fall behind (arrears);
-- a tenant behind may catch up with a late fee, or skip out once the arrears reach property.skip_periods periods.
-- Tenants also move out now and then. The owner can evict. Everything is settled lazily (emp_settle, like the rest).
--
-- Auctions: timed sales of properties, listed by the city (unowned buildings in cities where people play) or by
-- players. Bids must beat the high bid by a minimum increment; a bid's money is held (escrow) and given back when
-- someone outbids it; bids in the last minutes extend the auction. When an auction ends (settled on access and by the
-- sweep) the property changes hands, the seller gets the price less a fee, a city auction's money leaves the game.
--
-- Insurance: policies on properties, businesses and vehicles, with a coverage share and a deductible; the premium is
-- charged every period (lazily); a lapsed premium ends the cover. Covered losses are paid automatically. Losses are
-- incidents rolled during settlement (fires, burglaries, robberies, police raids on criminal businesses, vehicle theft
-- and crashes; world events such as a heatwave or a police crackdown make some likelier), and any other system can
-- report one through emp_insurance_claim(). Claims raise the premium for a while. The old per-property `insured`
-- flag of 021 (a bill line) counts as basic cover when a property has no policy.
-- All numbers are settings (property.*, auction.*, insurance.*).

INSERT INTO settings (key, value) VALUES
    -- tenancy
    ('property.rent_period_hours', '12'),     -- a tenant pays once per period
    ('property.market_rent_factor', '1.1'),   -- market rent per hour = base income per hour (ideal condition) x prosperity x this
    ('property.arrival_hour', '0.15'),        -- tenants turning up per hour at market rent in a perfect building
    ('property.rent_elasticity', '2.5'),      -- arrival chance x exp(-this x (rent / market - 1))
    ('property.max_rent_ratio', '2'),         -- nobody rents above this many times the market rent
    ('property.reliability_min', '0.5'),      -- tenants' reliability: from this, plus up to 0.45 at random ...
    ('property.reliability_cheap', '0.15'),   -- ... plus this x (1 - rent / market) (cheap rent: pick of the applicants)
    ('property.late_fee', '0.1'),             -- a tenant catching up pays this share of the arrears on top
    ('property.skip_periods', '3'),           -- arrears of this many periods: the tenant skips out
    ('property.moveout_period', '0.02'),      -- chance per period that a tenant moves out
    ('property.evict_fee_periods', '1'),      -- evicting a tenant who is not behind costs this many periods of rent
    ('property.list_max', '50'),              -- properties listed or let at once
    -- incidents (insurable losses), per asset per day
    ('property.fire_day', '0.004'),
    ('property.burglary_day', '0.006'),
    ('property.robbery_day', '0.01'),         -- a business robbed of its takings
    ('property.raid_day', '0.02'),            -- police raid on a criminal business (x (1 + notoriety / 50))
    ('property.raid_fine', '0.05'),           -- of the business' value, on top of the seized stock
    ('property.vehicle_theft_day', '0.003'),
    ('property.vehicle_crash_day', '0.006'),
    ('property.fire_stock', '0.5'),           -- share of a business' stock a fire destroys
    ('property.heatwave_fire_mult', '2'),     -- world events: a heatwave, more fires ...
    ('property.crackdown_raid_mult', '3'),    -- ... a police crackdown, more raids ...
    ('property.recession_burglary_mult', '1.5'), -- ... a slump, more burglaries
    ('property.incident_max_hours', '48'),    -- at most this much time rolled for at once
    -- auctions
    ('auction.min_increment', '0.05'),        -- a bid beats the high bid by this share ...
    ('auction.min_increment_abs', '100'),     -- ... and at least this (x price index)
    ('auction.seller_fee', '0.05'),           -- of the price, kept by the auction house
    ('auction.list_fee', '0.01'),             -- of the starting price, to list (not refunded)
    ('auction.min_hours', '1'),
    ('auction.max_hours', '48'),
    ('auction.snipe_minutes', '2'),           -- a bid this close to the end extends it by this much
    ('auction.min_start_share', '0.2'),       -- a player's starting price: at least this share of the value
    ('auction.system_open', '3'),             -- city auctions open per city at once
    ('auction.system_start', '0.6'),          -- a city auction starts at this share of the value
    ('auction.system_hours', '8'),
    -- insurance
    ('insurance.period_hours', '24'),         -- premiums are charged per period, in advance
    ('insurance.rate_property', '0.0015'),    -- premium per day as a share of the insured value, at full cover
    ('insurance.rate_business', '0.002'),
    ('insurance.rate_vehicle', '0.004'),
    ('insurance.deductible_discount', '2'),   -- premium x (1 - deductible share x this)
    ('insurance.claim_load', '0.25'),         -- each claim in the memory window adds this to the premium
    ('insurance.claim_memory_days', '30'),
    ('insurance.criminal_load', '1'),         -- criminal businesses cost this much more to insure
    ('insurance.raid_cover', '0.5'),          -- police raids are paid at this share of the normal payout
    ('insurance.legacy_coverage', '0.5'),     -- the old `insured` flag (021) without a policy: this coverage ...
    ('insurance.legacy_deductible', '0.1')    -- ... and this deductible (share of the value)
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------- tables

CREATE TABLE player_property (
    player_id    bigint PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    incidents_at timestamptz NOT NULL DEFAULT now()    -- incidents rolled up to here
);

CREATE TABLE property_leases (
    property_id  bigint PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
    player_id    bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    rent         bigint NOT NULL CHECK (rent > 0),      -- per period
    status       text NOT NULL DEFAULT 'listed' CHECK (status IN ('listed', 'leased')),
    listed_at    timestamptz NOT NULL DEFAULT now(),
    checked_at   timestamptz NOT NULL DEFAULT now(),    -- tenant arrivals rolled up to here
    tenant       text,
    reliability  double precision,
    tenant_since timestamptz,
    paid_until   timestamptz,                           -- rent periods settled up to here
    arrears      bigint NOT NULL DEFAULT 0,
    late_count   integer NOT NULL DEFAULT 0,
    paid_total   bigint NOT NULL DEFAULT 0              -- by this tenant
);
CREATE INDEX property_leases_player ON property_leases (player_id);

CREATE TABLE property_lease_log (
    id          bigserial PRIMARY KEY,
    property_id bigint NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    kind        text NOT NULL,      -- listed, unlisted, arrived, paid, late, caught_up, skipped, moved_out, evicted, ended
    tenant      text,
    amount      bigint NOT NULL DEFAULT 0,
    detail      jsonb,
    at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX property_lease_log_player ON property_lease_log (player_id, id DESC);

CREATE TABLE property_auctions (
    id            bigserial PRIMARY KEY,
    property_id   bigint NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    region_id     integer NOT NULL,
    seller_id     bigint REFERENCES players(id) ON DELETE SET NULL,   -- NULL: the city
    start_price   bigint NOT NULL CHECK (start_price > 0),
    high_bid      bigint,
    high_bidder   bigint REFERENCES players(id) ON DELETE SET NULL,
    bids          integer NOT NULL DEFAULT 0,
    starts_at     timestamptz NOT NULL DEFAULT now(),
    ends_at       timestamptz NOT NULL,
    status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'sold', 'unsold', 'cancelled')),
    fee           bigint NOT NULL DEFAULT 0,
    note          text,
    settled_at    timestamptz
);
CREATE UNIQUE INDEX property_auctions_one ON property_auctions (property_id) WHERE status = 'open';
CREATE INDEX property_auctions_due ON property_auctions (ends_at) WHERE status = 'open';
CREATE INDEX property_auctions_region ON property_auctions (region_id) WHERE status = 'open';

CREATE TABLE auction_bids (
    id         bigserial PRIMARY KEY,
    auction_id bigint NOT NULL REFERENCES property_auctions(id) ON DELETE CASCADE,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    amount     bigint NOT NULL,
    held       bigint NOT NULL DEFAULT 0,       -- money taken into escrow with this bid
    refunded   boolean NOT NULL DEFAULT false,
    at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auction_bids_auction ON auction_bids (auction_id, id DESC);
CREATE INDEX auction_bids_player ON auction_bids (player_id, id DESC);

CREATE TABLE insurance_policies (
    id               bigserial PRIMARY KEY,
    player_id        bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    kind             text NOT NULL CHECK (kind IN ('property', 'business', 'vehicle')),
    ref_id           bigint NOT NULL,
    label            text NOT NULL,
    insured_value    bigint NOT NULL,
    coverage         double precision NOT NULL CHECK (coverage > 0 AND coverage <= 1),
    deductible_share double precision NOT NULL CHECK (deductible_share >= 0 AND deductible_share < 1),
    premium          bigint NOT NULL,           -- per period, as last charged
    paid_until       timestamptz NOT NULL,
    claims           integer NOT NULL DEFAULT 0,
    paid_out         bigint NOT NULL DEFAULT 0,
    premiums_paid    bigint NOT NULL DEFAULT 0,
    last_claim_at    timestamptz,
    status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'lapsed', 'cancelled', 'ended')),
    created_at       timestamptz NOT NULL DEFAULT now(),
    ended_at         timestamptz
);
CREATE UNIQUE INDEX insurance_policies_one ON insurance_policies (kind, ref_id) WHERE status = 'active';
CREATE INDEX insurance_policies_player ON insurance_policies (player_id, id DESC);

-- every insurable loss, insured or not (the claims history)
CREATE TABLE asset_incidents (
    id        bigserial PRIMARY KEY,
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    kind      text NOT NULL,                    -- property, business, vehicle
    ref_id    bigint NOT NULL,
    label     text NOT NULL,
    cause     text NOT NULL,                    -- fire, burglary, robbery, raid, theft, crash, or another system's word
    loss      bigint NOT NULL,
    paid      bigint NOT NULL DEFAULT 0,
    policy_id bigint REFERENCES insurance_policies(id) ON DELETE SET NULL,
    cover     text,                             -- policy, legacy, or NULL (uninsured)
    detail    jsonb,
    at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX asset_incidents_player ON asset_incidents (player_id, id DESC);
CREATE INDEX asset_incidents_ref ON asset_incidents (player_id, kind, ref_id, at);

ALTER TABLE player_property ENABLE ROW LEVEL SECURITY;
ALTER TABLE property_leases ENABLE ROW LEVEL SECURITY;
ALTER TABLE property_lease_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE property_auctions ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE insurance_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE asset_incidents ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- shared helpers

CREATE FUNCTION emp_prop_label(p properties) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT coalesce(nullif(p.name, ''), nullif(trim(coalesce(p.housenumber || ' ', '') || coalesce(p.street, '')), ''),
                    initcap(p.category) || ' #' || p.id)
$$;

-- a world event of this kind running where the player is (or everywhere)
CREATE FUNCTION emp_event_on(region integer, k text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM world_events e WHERE e.kind = k AND e.starts_at <= now() AND e.ends_at > now()
                   AND (e.region_id IS NULL OR e.region_id = region))
$$;

-- While a property is listed for rent or let, the tenant's rent replaces the building's own income.
ALTER FUNCTION property_income(properties) RENAME TO property_income_pre049;
CREATE FUNCTION property_income(p properties) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN EXISTS (SELECT 1 FROM property_leases l WHERE l.property_id = p.id AND l.player_id = p.owner_player_id)
                THEN 0::float8 ELSE property_income_pre049(p) END
$$;

-- ---------------------------------------------------------------- tenancy

-- the area's market rent for this building, per period
CREATE FUNCTION emp_market_rent(p properties) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT greatest(10, ceil(property_floor_area(p) * c.income_per_m2 * (1.0 + 0.2 * p.upgrade_level)
                * setting_num('economy.income_multiplier', 1.0) * emp_prosperity(p.hood_key)
                * setting_num('property.market_rent_factor', 1.1) * setting_num('property.rent_period_hours', 12)))::bigint
    FROM categories c WHERE c.code = p.category
$$;

-- 0 .. ~1.25: what a tenant sees in the building
CREATE FUNCTION emp_prop_quality(p properties) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT p.condition / 100.0 * CASE WHEN p.utilities_off THEN 0.4 ELSE 1 END
           * CASE WHEN coalesce(p.works_until > now(), false) THEN 0.8 ELSE 1 END * (1 + 0.05 * p.upgrade_level)
$$;

-- tenants arriving per hour at this rent
CREATE FUNCTION emp_tenant_rate(p properties, rent bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN rent::float8 / m > setting_num('property.max_rent_ratio', 2) THEN 0
                ELSE setting_num('property.arrival_hour', 0.15) * (0.25 + 0.75 * least(1.25, emp_prop_quality(p)))
                     * least(4, exp(-setting_num('property.rent_elasticity', 2.5) * (rent::float8 / m - 1))) END
    FROM (SELECT greatest(1, emp_market_rent(p))::float8 AS m) x
$$;

-- why this property cannot be listed for rent or auction (NULL: it can)
CREATE FUNCTION emp_prop_blocker(player bigint, p properties, for_what text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN p.id IS NULL THEN 'no such property'
        WHEN p.owner_player_id IS DISTINCT FROM player THEN 'you do not own this property'
        WHEN p.lien THEN 'the property has a tax lien: pay what is owed first'
        WHEN EXISTS (SELECT 1 FROM businesses b WHERE b.property_id = p.id) THEN 'a business of yours runs there'
        WHEN EXISTS (SELECT 1 FROM player_empire e WHERE e.player_id = player AND e.hq_property = p.id) THEN 'it is your headquarters'
        WHEN EXISTS (SELECT 1 FROM players x WHERE x.id = player AND x.home_property_id = p.id) THEN 'you live there'
        WHEN EXISTS (SELECT 1 FROM rentals r WHERE r.property_id = p.id AND r.ended_at IS NULL) THEN 'someone rents it as a home'
        WHEN EXISTS (SELECT 1 FROM property_auctions a WHERE a.property_id = p.id AND a.status = 'open') THEN 'it is up for auction'
        WHEN for_what = 'auction' AND EXISTS (SELECT 1 FROM property_leases l WHERE l.property_id = p.id) THEN 'it is listed for rent: take it off first'
        END
$$;

CREATE FUNCTION emp_lease_log(prop bigint, player bigint, k text, who text, amount bigint, d jsonb DEFAULT NULL) RETURNS void
LANGUAGE sql AS $$ INSERT INTO property_lease_log (property_id, player_id, kind, tenant, amount, detail) VALUES (prop, player, k, who, amount, d) $$;

CREATE FUNCTION emp_tenant_name() RETURNS text
LANGUAGE sql VOLATILE AS $$
    SELECT coalesce((SELECT word FROM staff_names WHERE kind = 'first' ORDER BY random() LIMIT 1), 'Sam') || ' '
        || coalesce((SELECT word FROM staff_names WHERE kind = 'last' ORDER BY random() LIMIT 1), 'Doe')
$$;

-- Brings one lease up to now: arrivals while listed, then rent periods while let.
CREATE FUNCTION emp_lease_settle(prop bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE l property_leases; p properties; h double precision; lam double precision; pr double precision; at_t timestamptz;
        per interval := make_interval(secs => setting_num('property.rent_period_hours', 12) * 3600);
        ratio double precision; rel double precision; got bigint := 0; periods integer := 0; n integer := 0; pend timestamptz;
        catch bigint; label text;
BEGIN
    SELECT * INTO l FROM property_leases WHERE property_id = prop FOR UPDATE;
    IF l.property_id IS NULL THEN RETURN; END IF;
    SELECT * INTO p FROM properties WHERE id = prop;
    label := emp_prop_label(p);
    IF p.owner_player_id IS DISTINCT FROM l.player_id THEN
        -- sold, seized or auctioned away: the lease ends with the ownership
        DELETE FROM property_leases WHERE property_id = prop;
        PERFORM emp_lease_log(prop, l.player_id, 'ended', l.tenant, 0, jsonb_build_object('why', 'no longer yours'));
        RETURN;
    END IF;
    IF l.status = 'listed' THEN
        h := extract(epoch FROM now() - l.checked_at) / 3600.0;
        lam := emp_tenant_rate(p, l.rent);
        IF h > 0 AND lam > 0 THEN
            pr := 1 - exp(-least(lam * h, 50));
            IF random() < pr THEN
                -- when, given that someone came in this window
                at_t := l.checked_at + make_interval(secs => least(h, -ln(1 - random() * pr) / lam) * 3600);
                ratio := l.rent::float8 / greatest(1, emp_market_rent(p));
                rel := emp_clamp(setting_num('property.reliability_min', 0.5) + random() * 0.45
                                 + setting_num('property.reliability_cheap', 0.15) * (1 - ratio)
                                 + 0.1 * (emp_prop_quality(p) - 0.7), 0.2, 0.98);
                UPDATE property_leases SET status = 'leased', tenant = emp_tenant_name(), reliability = rel, tenant_since = at_t,
                    paid_until = at_t, arrears = 0, late_count = 0, paid_total = 0, checked_at = now()
                WHERE property_id = prop RETURNING * INTO l;
                PERFORM emp_lease_log(prop, l.player_id, 'arrived', l.tenant, l.rent, jsonb_build_object('reliability', round(rel::numeric, 2)));
                PERFORM emp_note(l.player_id, 'property.tenant', format('%s moved into %s (%s a period).', l.tenant, label, emp_usd(l.rent)));
            ELSE
                UPDATE property_leases SET checked_at = now() WHERE property_id = prop;
                RETURN;
            END IF;
        ELSE
            UPDATE property_leases SET checked_at = now() WHERE property_id = prop;
            RETURN;
        END IF;
    END IF;
    -- let: one step per rent period that has ended
    WHILE l.paid_until + per <= now() AND n < 400 LOOP
        n := n + 1;
        pend := l.paid_until + per;
        IF random() < setting_num('property.moveout_period', 0.02) THEN
            PERFORM emp_lease_log(prop, l.player_id, 'moved_out', l.tenant, l.arrears, jsonb_build_object('arrearsLost', l.arrears));
            PERFORM emp_note(l.player_id, 'property.tenant', format('%s moved out of %s.', l.tenant, label));
            UPDATE property_leases SET status = 'listed', tenant = NULL, reliability = NULL, tenant_since = NULL, paid_until = NULL,
                arrears = 0, late_count = 0, paid_total = 0, checked_at = pend WHERE property_id = prop;
            l.status := 'listed';
            EXIT;
        END IF;
        IF random() < l.reliability THEN
            got := got + l.rent;
            periods := periods + 1;
            l.paid_total := l.paid_total + l.rent;
            IF l.arrears > 0 AND random() < l.reliability THEN
                catch := l.arrears + ceil(l.arrears * setting_num('property.late_fee', 0.1))::bigint;
                got := got + catch;
                l.paid_total := l.paid_total + catch;
                PERFORM emp_lease_log(prop, l.player_id, 'caught_up', l.tenant, catch);
                l.arrears := 0;
            END IF;
        ELSE
            l.arrears := l.arrears + l.rent;
            l.late_count := l.late_count + 1;
            PERFORM emp_lease_log(prop, l.player_id, 'late', l.tenant, l.rent, jsonb_build_object('arrears', l.arrears));
            IF l.arrears >= l.rent * setting_num('property.skip_periods', 3) THEN
                PERFORM emp_lease_log(prop, l.player_id, 'skipped', l.tenant, l.arrears, jsonb_build_object('arrearsLost', l.arrears));
                PERFORM emp_note(l.player_id, 'property.tenant', format('%s skipped out of %s owing %s.', l.tenant, label, emp_usd(l.arrears)));
                UPDATE property_leases SET status = 'listed', tenant = NULL, reliability = NULL, tenant_since = NULL, paid_until = NULL,
                    arrears = 0, late_count = 0, paid_total = 0, checked_at = pend WHERE property_id = prop;
                l.status := 'listed';
                EXIT;
            END IF;
        END IF;
        l.paid_until := pend;
    END LOOP;
    IF l.status = 'leased' THEN
        UPDATE property_leases SET paid_until = l.paid_until, arrears = l.arrears, late_count = l.late_count,
            paid_total = l.paid_total, checked_at = now() WHERE property_id = prop;
    END IF;
    IF got > 0 THEN
        -- rent goes to the bank, like other income while away
        PERFORM emp_credit(l.player_id, got, 'rent', prop);
        PERFORM emp_lease_log(prop, l.player_id, 'paid', l.tenant, got, jsonb_build_object('periods', periods));
        PERFORM emp_track(l.player_id, 'rent_collected', got);
    END IF;
END $$;

CREATE FUNCTION emp_leases_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE pid bigint;
BEGIN
    FOR pid IN SELECT property_id FROM property_leases WHERE player_id = player ORDER BY property_id LOOP
        PERFORM emp_lease_settle(pid);
    END LOOP;
END $$;

-- ---------------------------------------------------------------- insurance

CREATE FUNCTION emp_ins_owner(k text, ref bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT CASE k WHEN 'property' THEN (SELECT owner_player_id FROM properties WHERE id = ref)
                  WHEN 'business' THEN (SELECT player_id FROM businesses WHERE id = ref)
                  WHEN 'vehicle' THEN (SELECT player_id FROM vehicles WHERE id = ref) END
$$;

CREATE FUNCTION emp_ins_value(k text, ref bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT coalesce(CASE k
        WHEN 'property' THEN (SELECT property_value(p) FROM properties p WHERE p.id = ref)
        WHEN 'business' THEN (SELECT greatest(b.invested, ceil(t.setup_cost * emp_index())::bigint)
                              FROM businesses b JOIN business_types t ON t.code = b.type WHERE b.id = ref)
        WHEN 'vehicle' THEN (SELECT greatest(v.paid, m.price) FROM vehicles v JOIN vehicle_models m ON m.code = v.model WHERE v.id = ref) END, 0)
$$;

CREATE FUNCTION emp_ins_label(k text, ref bigint) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT coalesce(CASE k
        WHEN 'property' THEN (SELECT emp_prop_label(p) FROM properties p WHERE p.id = ref)
        WHEN 'business' THEN (SELECT b.name FROM businesses b WHERE b.id = ref)
        WHEN 'vehicle' THEN (SELECT m.name || ' #' || v.id FROM vehicles v JOIN vehicle_models m ON m.code = v.model WHERE v.id = ref) END,
        k || ' #' || ref)
$$;

-- how risky the asset is to the insurer (criminal businesses, a well-secured vehicle)
CREATE FUNCTION emp_ins_risk(k text, ref bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT CASE k
        WHEN 'business' THEN 1 + coalesce((SELECT setting_num('insurance.criminal_load', 1) FROM businesses b JOIN business_types t ON t.code = b.type
                                           WHERE b.id = ref AND t.sector = 'criminal'), 0)
        WHEN 'vehicle' THEN 1 / (1 + coalesce((SELECT emp_vehicle_stat(v, 'security') FROM vehicles v WHERE v.id = ref), 0))
        WHEN 'property' THEN 1 / (1 + 0.1 * coalesce((SELECT security FROM properties WHERE id = ref), 0))
        ELSE 1 END
$$;

CREATE FUNCTION emp_ins_recent_claims(player bigint, k text, ref bigint) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT count(*)::int FROM asset_incidents i WHERE i.player_id = player AND i.kind = k AND i.ref_id = ref AND i.paid > 0
       AND i.at > now() - make_interval(days => setting_num('insurance.claim_memory_days', 30)::int)
$$;

-- the premium per period for this cover
CREATE FUNCTION emp_ins_premium(player bigint, k text, ref bigint, value bigint, coverage double precision, ded double precision)
RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT greatest(1, ceil(value * setting_num('insurance.rate_' || k, 0.002) * setting_num('insurance.period_hours', 24) / 24.0
        * coverage * greatest(0.2, 1 - ded * setting_num('insurance.deductible_discount', 2))
        * (1 + setting_num('insurance.claim_load', 0.25) * emp_ins_recent_claims(player, k, ref))
        * emp_ins_risk(k, ref)))::bigint
$$;

-- Charges each active policy's premiums that have fallen due; one that cannot be paid lapses. A policy whose asset is
-- gone or sold ends.
CREATE FUNCTION emp_policies_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE c insurance_policies; per interval := make_interval(secs => setting_num('insurance.period_hours', 24) * 3600);
        val bigint; prem bigint; n integer;
BEGIN
    FOR c IN SELECT * FROM insurance_policies WHERE player_id = player AND status = 'active' ORDER BY id FOR UPDATE LOOP
        IF emp_ins_owner(c.kind, c.ref_id) IS DISTINCT FROM player THEN
            UPDATE insurance_policies SET status = 'ended', ended_at = now() WHERE id = c.id;
            CONTINUE;
        END IF;
        n := 0;
        WHILE c.paid_until <= now() AND n < 60 LOOP
            n := n + 1;
            val := emp_ins_value(c.kind, c.ref_id);
            prem := emp_ins_premium(player, c.kind, c.ref_id, val, c.coverage, c.deductible_share);
            IF (SELECT cash + bank FROM players WHERE id = player) < prem THEN
                UPDATE insurance_policies SET status = 'lapsed', ended_at = c.paid_until, insured_value = val, premium = prem WHERE id = c.id;
                PERFORM emp_note(player, 'insurance', format('Your insurance on %s lapsed: the premium of %s was not paid.', c.label, emp_usd(prem)));
                EXIT;
            END IF;
            PERFORM emp_pay(player, prem, 'insurance', c.id);
            c.paid_until := c.paid_until + per;
            UPDATE insurance_policies SET paid_until = c.paid_until, insured_value = val, premium = prem,
                premiums_paid = premiums_paid + prem WHERE id = c.id;
        END LOOP;
    END LOOP;
END $$;

-- A covered loss: any system calls this when a player loses `loss` dollars of an asset (kind property / business /
-- vehicle, ref its id) to `cause`. Records the incident, pays what the cover pays (into the bank) and returns it.
CREATE FUNCTION emp_insurance_claim(player bigint, k text, ref bigint, loss bigint, cause text, d jsonb DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE c insurance_policies; payout bigint := 0; cov text; ded bigint; covered bigint; lbl text := emp_ins_label(k, ref);
        legacy boolean := false; v bigint;
BEGIN
    IF loss <= 0 OR player IS NULL THEN RETURN 0; END IF;
    SELECT * INTO c FROM insurance_policies WHERE kind = k AND ref_id = ref AND player_id = player AND status = 'active'
        AND paid_until > now() FOR UPDATE;
    IF c.id IS NOT NULL THEN
        cov := 'policy';
        covered := least(loss, greatest(c.insured_value, 1));
        ded := ceil(c.insured_value * c.deductible_share)::bigint;
        payout := floor(greatest(0, covered - ded) * c.coverage
                        * CASE WHEN cause = 'raid' THEN setting_num('insurance.raid_cover', 0.5) ELSE 1 END)::bigint;
    ELSIF k = 'property' THEN
        SELECT p.insured, property_value(p) INTO legacy, v FROM properties p WHERE p.id = ref;
        IF coalesce(legacy, false) THEN
            cov := 'legacy';
            ded := ceil(v * setting_num('insurance.legacy_deductible', 0.1))::bigint;
            payout := floor(greatest(0, least(loss, v) - ded) * setting_num('insurance.legacy_coverage', 0.5))::bigint;
        END IF;
    END IF;
    INSERT INTO asset_incidents (player_id, kind, ref_id, label, cause, loss, paid, policy_id, cover, detail)
    VALUES (player, k, ref, lbl, cause, loss, payout, c.id, cov, d);
    IF payout > 0 THEN
        PERFORM emp_credit(player, payout, 'insurance', ref);
        IF c.id IS NOT NULL THEN
            UPDATE insurance_policies SET claims = claims + 1, paid_out = paid_out + payout, last_claim_at = now(),
                premium = emp_ins_premium(player, k, ref, c.insured_value, c.coverage, c.deductible_share)   -- dearer from now on
            WHERE id = c.id;
        END IF;
    END IF;
    PERFORM emp_note(player, 'insurance', format('%s: %s lost %s.%s', initcap(cause), lbl, emp_usd(loss),
        CASE WHEN payout > 0 THEN format(' Insurance paid %s.', emp_usd(payout))
             WHEN cov IS NOT NULL THEN ' Below the deductible: insurance paid nothing.'
             ELSE ' It was not insured.' END));
    RETURN payout;
END $$;

-- ---------------------------------------------------------------- incidents (the losses insurance covers)

CREATE FUNCTION emp_roll(rate_day double precision, hours double precision) RETURNS boolean
LANGUAGE sql VOLATILE AS $$ SELECT rate_day > 0 AND random() < 1 - exp(-least(rate_day * hours / 24.0, 50)) $$;

-- damage to a building: condition points off; the loss is the value it loses
CREATE FUNCTION emp_prop_damage(player bigint, prop bigint, points integer, cause text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE p properties; before bigint; after bigint;
BEGIN
    SELECT * INTO p FROM properties WHERE id = prop FOR UPDATE;
    before := property_value(p);
    UPDATE properties SET condition = greatest(0, condition - points), version = version + 1 WHERE id = prop RETURNING * INTO p;
    after := property_value(p);
    RETURN emp_insurance_claim(player, 'property', prop, greatest(before - after, 1), cause,
        jsonb_build_object('condition', -points));
END $$;

-- the stock of a business lost (share 0..1); returns its value at market prices
CREATE FUNCTION emp_stock_lose(b businesses, share double precision) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE val double precision; reg integer := (SELECT region_id FROM properties WHERE id = b.property_id);
BEGIN
    SELECT coalesce(sum(s.qty * share * emp_market_mid(reg, s.good)), 0) INTO val FROM business_stock s WHERE s.business_id = b.id AND s.qty > 0;
    UPDATE business_stock SET qty = qty * (1 - share) WHERE business_id = b.id;
    RETURN ceil(val)::bigint;
END $$;

CREATE FUNCTION emp_incidents_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE st player_property; h double precision; reg integer; fire_m double precision := 1; raid_m double precision := 1;
        burg_m double precision := 1; p properties; b businesses; t business_types; v vehicles; m vehicle_models; loss bigint;
        dmg integer; guard double precision; notor double precision; sec double precision; stock bigint; fine bigint;
BEGIN
    INSERT INTO player_property (player_id) VALUES (player) ON CONFLICT DO NOTHING;
    SELECT * INTO st FROM player_property WHERE player_id = player FOR UPDATE;
    h := least(extract(epoch FROM now() - st.incidents_at) / 3600.0, setting_num('property.incident_max_hours', 48));
    IF h < 1.0 / 60 THEN RETURN; END IF;
    UPDATE player_property SET incidents_at = now() WHERE player_id = player;
    reg := emp_region_of(player);
    IF emp_event_on(reg, 'heatwave') THEN fire_m := setting_num('property.heatwave_fire_mult', 2); END IF;
    IF emp_event_on(reg, 'crackdown') THEN raid_m := setting_num('property.crackdown_raid_mult', 3); END IF;
    IF emp_event_on(reg, 'recession') THEN burg_m := setting_num('property.recession_burglary_mult', 1.5); END IF;
    SELECT coalesce(notoriety, 0) INTO notor FROM players WHERE id = player;

    -- buildings: fire (and the stock of a business inside), burglary (less with security)
    FOR p IN SELECT * FROM properties WHERE owner_player_id = player ORDER BY id LOOP
        IF emp_roll(setting_num('property.fire_day', 0.004) * fire_m, h) THEN
            dmg := 15 + floor(random() * 36)::int;
            PERFORM emp_prop_damage(player, p.id, dmg, 'fire');
            SELECT * INTO b FROM businesses WHERE property_id = p.id;
            IF b.id IS NOT NULL THEN
                stock := emp_stock_lose(b, setting_num('property.fire_stock', 0.5));
                IF stock > 0 THEN PERFORM emp_insurance_claim(player, 'business', b.id, stock, 'fire', jsonb_build_object('stock', stock)); END IF;
            END IF;
        ELSIF emp_roll(setting_num('property.burglary_day', 0.006) * burg_m / (1 + 0.25 * p.security), h) THEN
            dmg := 5 + floor(random() * 11)::int;
            PERFORM emp_prop_damage(player, p.id, dmg, 'burglary');
        END IF;
    END LOOP;

    -- businesses: robbery of the takings (fewer with guards), police raids on criminal ones
    FOR b IN SELECT * FROM businesses WHERE player_id = player ORDER BY id LOOP
        SELECT * INTO t FROM business_types WHERE code = b.type;
        guard := coalesce((emp_business_staffing(b)->>'guard')::float8, 0);
        IF t.sector = 'criminal' AND emp_roll(setting_num('property.raid_day', 0.02) * raid_m * (1 + notor / 50.0), h) THEN
            stock := emp_stock_lose(b, 1);
            fine := emp_charge(player, ceil(emp_ins_value('business', b.id) * setting_num('property.raid_fine', 0.05))::bigint, 'fines', b.id);
            loss := stock + fine;
            IF loss > 0 THEN
                PERFORM emp_insurance_claim(player, 'business', b.id, loss, 'raid', jsonb_build_object('stock', stock, 'fine', fine));
            END IF;
        ELSIF emp_roll(setting_num('property.robbery_day', 0.01) / (1 + guard), h) THEN
            loss := emp_charge(player, ceil(emp_ins_value('business', b.id) * (0.01 + random() * 0.04))::bigint, 'robbery', b.id);
            IF loss > 0 THEN PERFORM emp_insurance_claim(player, 'business', b.id, loss, 'robbery'); END IF;
        END IF;
    END LOOP;

    -- vehicles: theft (not one on the road), crashes
    FOR v IN SELECT * FROM vehicles WHERE player_id = player ORDER BY id LOOP
        SELECT * INTO m FROM vehicle_models WHERE code = v.model;
        sec := coalesce(emp_vehicle_stat(v, 'security'), 0);
        IF emp_roll(setting_num('property.vehicle_theft_day', 0.003) / (1 + sec), h)
           AND NOT EXISTS (SELECT 1 FROM routes r WHERE r.vehicle_id = v.id AND r.active)
           AND NOT EXISTS (SELECT 1 FROM activity_runs r WHERE r.vehicle_id = v.id AND NOT r.done) THEN
            loss := greatest(1, floor(greatest(v.paid, m.price) * v.condition / 100.0))::bigint;
            PERFORM emp_insurance_claim(player, 'vehicle', v.id, loss, 'theft', jsonb_build_object('model', v.model));
            UPDATE insurance_policies SET status = 'ended', ended_at = now() WHERE kind = 'vehicle' AND ref_id = v.id AND status = 'active';
            DELETE FROM vehicles WHERE id = v.id;
        ELSIF v.condition > 5 AND emp_roll(setting_num('property.vehicle_crash_day', 0.006), h) THEN
            dmg := least(v.condition::int - 1, 20 + floor(random() * 41)::int);
            UPDATE vehicles SET condition = greatest(0, condition - dmg) WHERE id = v.id;
            loss := greatest(1, ceil(m.price * dmg / 100.0 * 0.3 * emp_index()))::bigint;   -- the repair bill it adds (044's formula)
            PERFORM emp_insurance_claim(player, 'vehicle', v.id, loss, 'crash', jsonb_build_object('condition', -dmg));
        END IF;
    END LOOP;
END $$;

-- ---------------------------------------------------------------- auctions

CREATE FUNCTION emp_auction_min_bid(a property_auctions) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN a.high_bid IS NULL THEN a.start_price
                ELSE a.high_bid + greatest(ceil(a.high_bid * setting_num('auction.min_increment', 0.05)),
                                           ceil(setting_num('auction.min_increment_abs', 100) * emp_index()))::bigint END
$$;

-- gives the high bidder's escrow back
CREATE FUNCTION emp_auction_refund(a property_auctions, why text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF a.high_bidder IS NULL OR coalesce(a.high_bid, 0) <= 0 THEN RETURN; END IF;
    PERFORM emp_credit(a.high_bidder, a.high_bid, 'auction_refund', a.id);
    UPDATE auction_bids SET refunded = true WHERE auction_id = a.id AND player_id = a.high_bidder AND NOT refunded;
    PERFORM emp_note(a.high_bidder, 'auction', why);
END $$;

-- Ends one auction that is due: the property changes hands (or not), money goes where it should.
CREATE FUNCTION emp_auction_close(aid bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE a property_auctions; p properties; ok boolean; v_fee bigint := 0; pending bigint; lbl text; hrs double precision;
BEGIN
    SELECT * INTO a FROM property_auctions WHERE id = aid FOR UPDATE;
    IF a.status <> 'open' OR a.ends_at > now() THEN RETURN; END IF;
    SELECT * INTO p FROM properties WHERE id = a.property_id FOR UPDATE;
    lbl := emp_prop_label(p);
    ok := coalesce(CASE WHEN a.seller_id IS NULL THEN p.owner_player_id IS NULL AND p.owner_family_id IS NULL
                        ELSE p.owner_player_id = a.seller_id END, false)
          AND NOT coalesce(p.lien, false)
          AND NOT EXISTS (SELECT 1 FROM rentals r WHERE r.property_id = p.id AND r.ended_at IS NULL);
    IF a.high_bidder IS NULL THEN
        UPDATE property_auctions SET status = 'unsold', settled_at = now() WHERE id = aid;
        IF a.seller_id IS NOT NULL THEN
            PERFORM emp_note(a.seller_id, 'auction', format('Your auction of %s ended without a bid.', lbl));
        END IF;
        RETURN;
    END IF;
    IF NOT ok THEN
        PERFORM emp_auction_refund(a, format('The auction of %s was called off: your %s is back in the bank.', lbl, emp_usd(a.high_bid)));
        UPDATE property_auctions SET status = 'cancelled', settled_at = now(), note = 'the property was no longer available' WHERE id = aid;
        RETURN;
    END IF;
    IF a.seller_id IS NOT NULL THEN
        -- the seller's income up to the sale (as a normal sale pays it), then the price less the house's fee
        hrs := extract(epoch FROM now() - coalesce(p.income_paid_at, now())) / 3600.0;
        pending := floor((property_income(p) - property_expenses(p)) * hrs + p.income_carry)::bigint;
        IF pending > 0 THEN PERFORM emp_credit(a.seller_id, pending, 'income', p.id); END IF;
        v_fee := ceil(a.high_bid * setting_num('auction.seller_fee', 0.05))::bigint;
        PERFORM emp_credit(a.seller_id, a.high_bid - v_fee, 'auction_sale', p.id);
        PERFORM emp_note(a.seller_id, 'auction', format('Sold %s at auction for %s (fee %s).', lbl, emp_usd(a.high_bid), emp_usd(v_fee)));
    END IF;
    DELETE FROM property_leases WHERE property_id = p.id;
    UPDATE properties SET owner_player_id = a.high_bidder, acquired_at = now(), last_price = a.high_bid,
        income_paid_at = now(), income_carry = 0, version = version + 1 WHERE id = p.id;
    PERFORM api_add_xp(a.high_bidder, 10 + a.high_bid / 2000);
    INSERT INTO events (region_id, player_id, kind, payload)
    VALUES (p.region_id, NULL, 'property.owner', jsonb_build_object('id', p.id, 'owner', a.high_bidder));
    UPDATE property_auctions SET status = 'sold', fee = v_fee, settled_at = now() WHERE id = aid;
    PERFORM emp_note(a.high_bidder, 'auction', format('You won %s at auction for %s.', lbl, emp_usd(a.high_bid)));
    PERFORM emp_log(a.high_bidder, 'auction.won', jsonb_build_object('auction', aid, 'property', p.id, 'price', a.high_bid, 'seller', a.seller_id));
END $$;

-- every auction that has ended (cheap: an index on the open ones' end)
CREATE FUNCTION emp_auctions_settle() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE aid bigint; n integer := 0;
BEGIN
    FOR aid IN SELECT id FROM property_auctions WHERE status = 'open' AND ends_at <= now() ORDER BY ends_at LIMIT 50 FOR UPDATE SKIP LOCKED LOOP
        PERFORM emp_auction_close(aid);
        n := n + 1;
    END LOOP;
    RETURN n;
END $$;

-- keeps a few city auctions open in a city: unowned buildings no one lives in, from a reduced starting price
CREATE FUNCTION emp_auctions_spawn(region integer) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE lo bigint; hi bigint; p properties; tries integer := 0;
BEGIN
    IF region IS NULL OR (SELECT count(*) FROM property_auctions WHERE region_id = region AND status = 'open' AND seller_id IS NULL)
                         >= setting_num('auction.system_open', 3) THEN
        RETURN;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('auction.spawn:' || region));
    SELECT min(id), max(id) INTO lo, hi FROM properties WHERE region_id = region;
    IF lo IS NULL THEN RETURN; END IF;
    WHILE tries < 5 LOOP
        tries := tries + 1;
        SELECT * INTO p FROM properties x
        WHERE x.id >= lo + floor(random() * (hi - lo + 1))::bigint AND x.region_id = region
          AND x.owner_player_id IS NULL AND x.owner_family_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM rentals r WHERE r.property_id = x.id AND r.ended_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM property_auctions a WHERE a.property_id = x.id AND a.status = 'open')
        ORDER BY x.id LIMIT 1;
        EXIT WHEN p.id IS NOT NULL;
    END LOOP;
    IF p.id IS NULL THEN RETURN; END IF;
    INSERT INTO property_auctions (property_id, region_id, seller_id, start_price, ends_at)
    VALUES (p.id, region, NULL, greatest(100, round(property_value(p) * setting_num('auction.system_start', 0.6) / 100.0) * 100)::bigint,
            now() + make_interval(secs => setting_num('auction.system_hours', 8) * 3600 * (0.75 + random() * 0.5)));
END $$;

CREATE FUNCTION emp_auction_json(player bigint, a property_auctions) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', a.id, 'status', a.status, 'propertyId', p.id, 'label', emp_prop_label(p), 'category', p.category,
        'area', round(property_floor_area(p)), 'condition', p.condition, 'value', property_value(p), 'marketRent', emp_market_rent(p),
        'seller', CASE WHEN a.seller_id IS NULL THEN 'City' ELSE (SELECT username FROM players WHERE id = a.seller_id) END,
        'mine', a.seller_id = player, 'leading', a.high_bidder = player, 'startPrice', a.start_price, 'highBid', a.high_bid,
        'minBid', emp_auction_min_bid(a), 'bids', a.bids, 'endsAt', a.ends_at, 'fee', a.fee,
        'minLevel', (SELECT min_level FROM categories WHERE code = p.category),
        'highBidder', (SELECT username FROM players WHERE id = a.high_bidder))
    FROM properties p WHERE p.id = a.property_id
$$;

-- ---------------------------------------------------------------- settlement, view, actions

CREATE FUNCTION emp_property_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM emp_auctions_settle();
    PERFORM emp_policies_settle(player);      -- premiums first: the cover a loss finds is the one paid for
    PERFORM emp_incidents_settle(player);
    PERFORM emp_leases_settle(player);
END $$;

CREATE FUNCTION emp_property_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE reg integer := emp_region_of(player);
        cov jsonb := '[0.5, 0.75, 0.9]'; ded jsonb := '[0.05, 0.1, 0.2]';
BEGIN
    PERFORM emp_auctions_spawn(reg);
    RETURN jsonb_build_object(
        'periodHours', setting_num('property.rent_period_hours', 12),
        'properties', (SELECT coalesce(jsonb_agg(x.j ORDER BY x.v DESC), '[]') FROM (
            SELECT property_value(p) AS v, jsonb_build_object('id', p.id, 'label', emp_prop_label(p), 'category', p.category,
                'condition', p.condition, 'quality', round(emp_prop_quality(p)::numeric, 2), 'value', property_value(p),
                'marketRent', emp_market_rent(p), 'blocker', emp_prop_blocker(player, p, 'rent'),
                'auctionBlocker', emp_prop_blocker(player, p, 'auction'),
                'lease', CASE WHEN l.property_id IS NOT NULL THEN jsonb_build_object('status', l.status, 'rent', l.rent, 'tenant', l.tenant,
                    'reliability', round(l.reliability::numeric, 2), 'since', l.tenant_since, 'arrears', l.arrears, 'late', l.late_count,
                    'paidTotal', l.paid_total, 'listedAt', l.listed_at,
                    'nextDue', l.paid_until + make_interval(secs => setting_num('property.rent_period_hours', 12) * 3600),
                    'chanceHour', round(emp_tenant_rate(p, l.rent)::numeric, 3),
                    'evictCost', CASE WHEN l.arrears > 0 THEN 0 ELSE ceil(l.rent * setting_num('property.evict_fee_periods', 1)) END) END,
                'insured', EXISTS (SELECT 1 FROM insurance_policies i WHERE i.kind = 'property' AND i.ref_id = p.id AND i.status = 'active')) AS j
            FROM properties p LEFT JOIN property_leases l ON l.property_id = p.id AND l.player_id = player
            WHERE p.owner_player_id = player ORDER BY property_value(p) DESC LIMIT 100) x),
        'rentLog', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'property', g.property_id, 'label', emp_prop_label(p), 'kind', g.kind,
                'tenant', g.tenant, 'amount', g.amount, 'detail', g.detail, 'at', g.at) ORDER BY g.id DESC), '[]')
            FROM (SELECT * FROM property_lease_log WHERE player_id = player ORDER BY id DESC LIMIT 30) g JOIN properties p ON p.id = g.property_id),
        'auctions', (SELECT coalesce(jsonb_agg(emp_auction_json(player, a) ORDER BY a.ends_at), '[]') FROM property_auctions a
            WHERE a.status = 'open' AND (a.region_id = reg OR a.seller_id = player OR a.high_bidder = player
                  OR EXISTS (SELECT 1 FROM auction_bids b WHERE b.auction_id = a.id AND b.player_id = player))),
        'pastAuctions', (SELECT coalesce(jsonb_agg(emp_auction_json(player, a) ORDER BY a.settled_at DESC), '[]') FROM (
            SELECT * FROM property_auctions a WHERE a.status <> 'open' AND (a.seller_id = player OR a.high_bidder = player
                OR EXISTS (SELECT 1 FROM auction_bids b WHERE b.auction_id = a.id AND b.player_id = player))
            ORDER BY a.settled_at DESC NULLS LAST LIMIT 10) a),
        'escrow', (SELECT coalesce(sum(high_bid), 0) FROM property_auctions WHERE status = 'open' AND high_bidder = player),
        'auction', jsonb_build_object('sellerFee', setting_num('auction.seller_fee', 0.05), 'listFee', setting_num('auction.list_fee', 0.01),
            'minHours', setting_num('auction.min_hours', 1), 'maxHours', setting_num('auction.max_hours', 48),
            'minStartShare', setting_num('auction.min_start_share', 0.2), 'snipeMinutes', setting_num('auction.snipe_minutes', 2)),
        'insurance', jsonb_build_object(
            'periodHours', setting_num('insurance.period_hours', 24), 'coverages', cov, 'deductibles', ded,
            'policies', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'ref', c.ref_id, 'label', c.label,
                    'value', c.insured_value, 'coverage', c.coverage, 'deductibleShare', c.deductible_share,
                    'deductible', ceil(c.insured_value * c.deductible_share), 'premium', c.premium,
                    'nextPremium', emp_ins_premium(player, c.kind, c.ref_id, c.insured_value, c.coverage, c.deductible_share),
                    'paidUntil', c.paid_until, 'claims', c.claims, 'paidOut', c.paid_out, 'premiumsPaid', c.premiums_paid,
                    'status', c.status, 'endedAt', c.ended_at) ORDER BY c.status = 'active' DESC, c.id DESC), '[]')
                FROM (SELECT * FROM insurance_policies WHERE player_id = player ORDER BY (status = 'active') DESC, id DESC LIMIT 40) c),
            'insurable', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', a.k, 'id', a.id, 'label', emp_ins_label(a.k, a.id),
                    'value', emp_ins_value(a.k, a.id),
                    'quote', emp_ins_premium(player, a.k, a.id, emp_ins_value(a.k, a.id), 0.75, 0.1)) ORDER BY a.k, a.id), '[]')
                FROM (SELECT 'property' AS k, id FROM properties WHERE owner_player_id = player
                      UNION ALL SELECT 'business', id FROM businesses WHERE player_id = player
                      UNION ALL SELECT 'vehicle', id FROM vehicles WHERE player_id = player) a
                WHERE NOT EXISTS (SELECT 1 FROM insurance_policies i WHERE i.kind = a.k AND i.ref_id = a.id AND i.status = 'active')),
            'incidents', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'ref', i.ref_id, 'label', i.label,
                    'cause', i.cause, 'loss', i.loss, 'paid', i.paid, 'cover', i.cover, 'at', i.at) ORDER BY i.id DESC), '[]')
                FROM (SELECT * FROM asset_incidents WHERE player_id = player ORDER BY id DESC LIMIT 25) i)));
END $$;

CREATE FUNCTION emp_property_action(player bigint, sec text, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p properties; l property_leases; a property_auctions; c insurance_policies; line text; new_rent bigint; hrs double precision;
        start bigint; cost bigint; amount bigint; minb bigint; prop bigint; k text; ref bigint; cov double precision;
        ded double precision; val bigint; prem bigint; prev_bidder bigint; prev_bid bigint; held bigint;
BEGIN
    IF sec = 'property' AND act IN ('lease', 'unlist', 'evict', 'rent') THEN
        BEGIN prop := (body->>'property')::bigint; EXCEPTION WHEN OTHERS THEN prop := NULL; END;
        IF prop IS NULL THEN PERFORM api_fail(400, 'which property?'); END IF;
        PERFORM bills_settle(prop);
        SELECT * INTO p FROM properties WHERE id = prop FOR UPDATE;
        IF p.id IS NULL THEN PERFORM api_fail(404, 'no such property'); END IF;
        IF p.owner_player_id IS DISTINCT FROM player THEN PERFORM api_fail(403, 'you do not own this property'); END IF;
        PERFORM emp_lease_settle(prop);
        SELECT * INTO l FROM property_leases WHERE property_id = prop FOR UPDATE;
        IF act IN ('lease', 'rent') THEN
            BEGIN new_rent := round((body->>'rent')::numeric)::bigint; EXCEPTION WHEN OTHERS THEN new_rent := NULL; END;
            IF new_rent IS NULL OR new_rent < 1 THEN PERFORM api_fail(400, 'the rent per period, in dollars'); END IF;
            IF new_rent > emp_market_rent(p) * 10 THEN PERFORM api_fail(400, format('nobody would pay that: the market rent is %s', emp_usd(emp_market_rent(p)))); END IF;
            IF l.property_id IS NOT NULL AND l.status = 'leased' THEN
                PERFORM api_fail(409, format('%s has a lease at %s: evict them first to change the rent', l.tenant, emp_usd(l.rent)));
            END IF;
            IF l.property_id IS NULL THEN
                IF emp_prop_blocker(player, p, 'rent') IS NOT NULL THEN PERFORM api_fail(409, emp_prop_blocker(player, p, 'rent')); END IF;
                IF (SELECT count(*) FROM property_leases WHERE player_id = player) >= setting_num('property.list_max', 50) THEN
                    PERFORM api_fail(409, 'you have as many properties on the rental market as you can manage');
                END IF;
                -- the building's own income up to now is paid first; from now on rent replaces it
                PERFORM run_income_one(prop);
                INSERT INTO property_leases (property_id, player_id, rent) VALUES (prop, player, new_rent);
                PERFORM emp_lease_log(prop, player, 'listed', NULL, new_rent, jsonb_build_object('market', emp_market_rent(p)));
                line := format('%s is up for rent at %s a period (market %s).', emp_prop_label(p), emp_usd(new_rent), emp_usd(emp_market_rent(p)));
            ELSE
                UPDATE property_leases SET rent = new_rent WHERE property_id = prop;
                PERFORM emp_lease_log(prop, player, 'listed', NULL, new_rent, jsonb_build_object('market', emp_market_rent(p), 'changed', true));
                line := format('Asking rent for %s is now %s.', emp_prop_label(p), emp_usd(new_rent));
            END IF;
        ELSIF act = 'unlist' THEN
            IF l.property_id IS NULL THEN PERFORM api_fail(409, 'it is not on the rental market'); END IF;
            IF l.status = 'leased' THEN PERFORM api_fail(409, format('%s lives there: evict them first', l.tenant)); END IF;
            DELETE FROM property_leases WHERE property_id = prop;
            UPDATE properties SET income_paid_at = now(), income_carry = 0 WHERE id = prop;   -- its own income starts again now
            PERFORM emp_lease_log(prop, player, 'unlisted', NULL, 0);
            line := format('%s is off the rental market.', emp_prop_label(p));
        ELSE -- evict
            IF l.property_id IS NULL OR l.status <> 'leased' THEN PERFORM api_fail(409, 'nobody lives there'); END IF;
            cost := CASE WHEN l.arrears > 0 THEN 0 ELSE ceil(l.rent * setting_num('property.evict_fee_periods', 1))::bigint END;
            PERFORM emp_pay(player, cost, 'eviction', prop);
            UPDATE property_leases SET status = 'listed', tenant = NULL, reliability = NULL, tenant_since = NULL, paid_until = NULL,
                arrears = 0, late_count = 0, paid_total = 0, checked_at = now() WHERE property_id = prop;
            PERFORM emp_lease_log(prop, player, 'evicted', l.tenant, cost, jsonb_build_object('arrearsLost', l.arrears));
            line := format('%s was evicted from %s%s. It is back on the rental market.', l.tenant, emp_prop_label(p),
                CASE WHEN cost > 0 THEN format(' (%s compensation)', emp_usd(cost)) WHEN l.arrears > 0 THEN format(' owing %s', emp_usd(l.arrears)) ELSE '' END);
        END IF;

    ELSIF sec = 'auctions' AND act = 'list' THEN
        BEGIN prop := (body->>'property')::bigint; start := round((body->>'start')::numeric)::bigint;
              hrs := coalesce((body->>'hours')::float8, 24);
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'property, start and hours'); END;
        PERFORM bills_settle(prop);
        SELECT * INTO p FROM properties WHERE id = prop FOR UPDATE;
        IF emp_prop_blocker(player, p, 'auction') IS NOT NULL THEN PERFORM api_fail(409, emp_prop_blocker(player, p, 'auction')); END IF;
        IF hrs < setting_num('auction.min_hours', 1) OR hrs > setting_num('auction.max_hours', 48) THEN
            PERFORM api_fail(400, format('an auction runs %s to %s hours', setting_num('auction.min_hours', 1), setting_num('auction.max_hours', 48)));
        END IF;
        IF start IS NULL OR start < greatest(100, ceil(property_value(p) * setting_num('auction.min_start_share', 0.2))) THEN
            PERFORM api_fail(400, format('the starting price must be at least %s',
                emp_usd(greatest(100, ceil(property_value(p) * setting_num('auction.min_start_share', 0.2))))));
        END IF;
        cost := ceil(start * setting_num('auction.list_fee', 0.01))::bigint;
        PERFORM emp_pay(player, cost, 'auction_fee', prop);
        INSERT INTO property_auctions (property_id, region_id, seller_id, start_price, ends_at)
        VALUES (prop, p.region_id, player, start, now() + make_interval(secs => hrs * 3600)) RETURNING * INTO a;
        PERFORM emp_log(player, 'auction.list', jsonb_build_object('auction', a.id, 'property', prop, 'start', start, 'hours', hrs));
        line := format('%s is up for auction from %s for %s h (listing fee %s).', emp_prop_label(p), emp_usd(start), hrs, emp_usd(cost));

    ELSIF sec = 'auctions' AND act IN ('bid', 'cancel') THEN
        BEGIN SELECT * INTO a FROM property_auctions WHERE id = (body->>'auction')::bigint FOR UPDATE;
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which auction?'); END;
        IF a.id IS NULL THEN PERFORM api_fail(404, 'no such auction'); END IF;
        IF a.status = 'open' AND a.ends_at <= now() THEN
            PERFORM emp_auction_close(a.id);
            PERFORM api_fail(409, 'that auction has just ended');
        END IF;
        IF a.status <> 'open' THEN PERFORM api_fail(409, 'that auction is over'); END IF;
        SELECT * INTO p FROM properties WHERE id = a.property_id;
        IF act = 'cancel' THEN
            IF a.seller_id IS DISTINCT FROM player THEN PERFORM api_fail(403, 'not your auction'); END IF;
            IF a.bids > 0 THEN PERFORM api_fail(409, 'someone has bid: it cannot be called off now'); END IF;
            UPDATE property_auctions SET status = 'cancelled', settled_at = now(), note = 'called off by the seller' WHERE id = a.id;
            line := format('The auction of %s is called off.', emp_prop_label(p));
        ELSE
            IF a.seller_id = player THEN PERFORM api_fail(409, 'you cannot bid on your own auction'); END IF;
            IF NOT guest_can(player, 'buy_property') THEN PERFORM api_fail(403, guest_message('buy_property')); END IF;
            IF (SELECT level FROM players WHERE id = player) < (SELECT min_level FROM categories WHERE code = p.category) THEN
                PERFORM api_fail(403, 'this kind of property unlocks at level ' || (SELECT min_level FROM categories WHERE code = p.category));
            END IF;
            BEGIN amount := round((body->>'amount')::numeric)::bigint; EXCEPTION WHEN OTHERS THEN amount := NULL; END;
            minb := emp_auction_min_bid(a);
            IF amount IS NULL OR amount < minb THEN PERFORM api_fail(409, format('the lowest bid now is %s', emp_usd(minb))); END IF;
            prev_bidder := a.high_bidder; prev_bid := a.high_bid;
            IF prev_bidder = player THEN
                held := amount - prev_bid;       -- raising your own bid: only the difference
            ELSE
                held := amount;
            END IF;
            PERFORM emp_pay(player, held, 'auction_escrow', a.id);
            UPDATE property_auctions SET high_bid = amount, high_bidder = player, bids = bids + 1,
                ends_at = CASE WHEN ends_at - now() < make_interval(mins => setting_num('auction.snipe_minutes', 2)::int)
                               THEN now() + make_interval(mins => setting_num('auction.snipe_minutes', 2)::int) ELSE ends_at END
            WHERE id = a.id;
            INSERT INTO auction_bids (auction_id, player_id, amount, held) VALUES (a.id, player, amount, held);
            IF prev_bidder IS NOT NULL AND prev_bidder <> player THEN
                PERFORM emp_auction_refund(a, format('You were outbid on %s (%s): your %s is back in the bank.',
                    emp_prop_label(p), emp_usd(amount), emp_usd(prev_bid)));
            END IF;
            PERFORM emp_track(player, 'auction_bids', 1);
            line := format('You lead the auction of %s at %s. The money is held until you are outbid or win.', emp_prop_label(p), emp_usd(amount));
        END IF;

    ELSIF sec = 'insurance' AND act = 'buy' THEN
        k := body->>'kind';
        BEGIN ref := (body->>'id')::bigint; cov := coalesce((body->>'coverage')::float8, 0.75); ded := coalesce((body->>'deductible')::float8, 0.1);
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'kind, id, coverage, deductible'); END;
        IF k NOT IN ('property', 'business', 'vehicle') THEN PERFORM api_fail(400, 'insure a property, business or vehicle'); END IF;
        IF cov NOT IN (0.5, 0.75, 0.9) THEN PERFORM api_fail(400, 'coverage: 0.5, 0.75 or 0.9'); END IF;
        IF ded NOT IN (0.05, 0.1, 0.2) THEN PERFORM api_fail(400, 'deductible: 0.05, 0.1 or 0.2'); END IF;
        IF emp_ins_owner(k, ref) IS DISTINCT FROM player THEN PERFORM api_fail(404, 'you have no such ' || k); END IF;
        IF EXISTS (SELECT 1 FROM insurance_policies WHERE kind = k AND ref_id = ref AND status = 'active') THEN
            PERFORM api_fail(409, 'it is already insured');
        END IF;
        val := emp_ins_value(k, ref);
        prem := emp_ins_premium(player, k, ref, val, cov, ded);
        INSERT INTO insurance_policies (player_id, kind, ref_id, label, insured_value, coverage, deductible_share, premium, paid_until, premiums_paid)
        VALUES (player, k, ref, emp_ins_label(k, ref), val, cov, ded, prem,
                now() + make_interval(secs => setting_num('insurance.period_hours', 24) * 3600), prem) RETURNING * INTO c;
        PERFORM emp_pay(player, prem, 'insurance', c.id);
        line := format('%s insured: %s cover, %s deductible, %s every %s h.', c.label, round(cov * 100) || '%',
            emp_usd(ceil(val * ded)), emp_usd(prem), setting_num('insurance.period_hours', 24));

    ELSIF sec = 'insurance' AND act = 'cancel' THEN
        BEGIN SELECT * INTO c FROM insurance_policies WHERE id = (body->>'policy')::bigint AND player_id = player FOR UPDATE;
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which policy?'); END;
        IF c.id IS NULL THEN PERFORM api_fail(404, 'no such policy'); END IF;
        IF c.status <> 'active' THEN PERFORM api_fail(409, 'that policy is not active'); END IF;
        UPDATE insurance_policies SET status = 'cancelled', ended_at = now() WHERE id = c.id;   -- no refund for the period paid
        line := format('Insurance on %s cancelled.', c.label);
    ELSE
        PERFORM api_fail(404, 'not found');
    END IF;
    RETURN emp_property_view(player) || jsonb_build_object('line', line);
END $$;

-- pays one property's net income up to now (run_income's rule, for the one row) so a change of what it earns starts clean
CREATE FUNCTION run_income_one(prop bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE p properties; whole bigint;
BEGIN
    SELECT * INTO p FROM properties WHERE id = prop FOR UPDATE;
    IF p.owner_player_id IS NULL OR p.income_paid_at IS NULL THEN RETURN; END IF;
    whole := floor((property_income(p) - property_expenses(p)) * extract(epoch FROM now() - p.income_paid_at) / 3600.0 + p.income_carry)::bigint;
    IF whole > 0 THEN PERFORM emp_credit(p.owner_player_id, whole, 'income', prop); END IF;
    UPDATE properties SET income_paid_at = now(), income_carry = 0 WHERE id = prop;
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace
               AND p.proname IN ('emp_prop_label', 'emp_event_on', 'emp_market_rent',
                   'emp_prop_quality', 'emp_tenant_rate', 'emp_prop_blocker', 'emp_lease_log', 'emp_tenant_name', 'emp_lease_settle',
                   'emp_leases_settle', 'emp_ins_owner', 'emp_ins_value', 'emp_ins_label', 'emp_ins_risk', 'emp_ins_recent_claims',
                   'emp_ins_premium', 'emp_policies_settle', 'emp_insurance_claim', 'emp_roll', 'emp_prop_damage', 'emp_stock_lose',
                   'emp_incidents_settle', 'emp_auction_min_bid', 'emp_auction_refund', 'emp_auction_close', 'emp_auctions_settle',
                   'emp_auctions_spawn', 'emp_auction_json', 'emp_property_settle', 'emp_property_view', 'emp_property_action',
                   'run_income_one') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
