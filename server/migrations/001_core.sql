-- 001_core: regions, properties (real-world buildings), roads, players, sessions, the money ledger, events,
-- runtime settings and the admin audit log. Needs PostGIS and pgcrypto.

-- PostGIS and pgcrypto are created by scripts/setup_db.sh (as a superuser) before migrations run.

-- A playable region (a city to start with). Nothing in the code is tied to one region: everything carries region_id.
CREATE TABLE regions (
    id          serial PRIMARY KEY,
    slug        text NOT NULL UNIQUE,
    name        text NOT NULL,
    country     text NOT NULL,
    bounds      geometry(Polygon, 4326) NOT NULL,
    active      boolean NOT NULL DEFAULT true,
    price_factor double precision NOT NULL DEFAULT 1.0,   -- regional cost of property
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE players (
    id              bigserial PRIMARY KEY,
    username        text NOT NULL,
    password_hash   text NOT NULL,                 -- bcrypt from pgcrypto's crypt()
    cash            bigint NOT NULL DEFAULT 0 CHECK (cash >= 0),
    level           int NOT NULL DEFAULT 1,
    xp              bigint NOT NULL DEFAULT 0,
    reputation      bigint NOT NULL DEFAULT 0,
    home_region_id  int REFERENCES regions(id),
    protected_until timestamptz,                   -- new-player protection
    banned_until    timestamptz,
    ban_reason      text,
    is_admin        boolean NOT NULL DEFAULT false,
    created_at      timestamptz NOT NULL DEFAULT now(),
    last_seen_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX players_username_lower ON players (lower(username));

CREATE TABLE sessions (
    token_hash  bytea PRIMARY KEY,                 -- sha256 of the token; the token itself is never stored
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL
);
CREATE INDEX sessions_player ON sessions (player_id);

-- Property categories with their base economics (per square metre of footprint, per hour).
CREATE TABLE categories (
    code            text PRIMARY KEY,
    label           text NOT NULL,
    price_per_m2    double precision NOT NULL,
    income_per_m2   double precision NOT NULL,     -- gross income per hour per m2 of floor area
    expense_ratio   double precision NOT NULL,     -- operating expenses as a share of income
    min_level       int NOT NULL DEFAULT 1,        -- unlockable businesses
    storage_per_m2  double precision NOT NULL DEFAULT 0,
    influence       double precision NOT NULL DEFAULT 1
);

-- One row per eligible real-world building. id is the persistent in-game property ID: re-imports upsert on
-- (osm_type, osm_id), so an ID never changes for the same OSM object.
CREATE TABLE properties (
    id              bigserial PRIMARY KEY,
    osm_type        char(1) NOT NULL CHECK (osm_type IN ('n', 'w', 'r')),
    osm_id          bigint NOT NULL,
    region_id       int NOT NULL REFERENCES regions(id),
    category        text NOT NULL REFERENCES categories(code),
    name            text,
    street          text,
    housenumber     text,
    footprint       geometry(MultiPolygon, 4326) NOT NULL,
    centroid        geometry(Point, 4326) NOT NULL,
    area_m2         double precision NOT NULL,
    levels          int NOT NULL DEFAULT 1,
    block_key       text NOT NULL,                 -- territory cells (see game/territory.okay)
    hood_key        text NOT NULL,
    district_key    text NOT NULL,
    owner_player_id bigint REFERENCES players(id),
    owner_family_id bigint,
    security        int NOT NULL DEFAULT 0,
    condition       int NOT NULL DEFAULT 100 CHECK (condition BETWEEN 0 AND 100),
    upgrade_level   int NOT NULL DEFAULT 0,
    last_price      bigint,
    acquired_at     timestamptz,
    income_carry    double precision NOT NULL DEFAULT 0,
    income_paid_at  timestamptz,
    version         int NOT NULL DEFAULT 0,
    imported_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (osm_type, osm_id)
);
CREATE INDEX properties_footprint ON properties USING gist (footprint);
CREATE INDEX properties_centroid ON properties USING gist (centroid);
CREATE INDEX properties_owner ON properties (owner_player_id) WHERE owner_player_id IS NOT NULL;
CREATE INDEX properties_block ON properties (block_key);
CREATE INDEX properties_hood ON properties (hood_key);
CREATE INDEX properties_street ON properties (lower(street));
CREATE INDEX properties_name ON properties (lower(name)) WHERE name IS NOT NULL;

CREATE TABLE roads (
    id          bigserial PRIMARY KEY,
    osm_id      bigint NOT NULL UNIQUE,
    region_id   int NOT NULL REFERENCES regions(id),
    name        text,
    kind        text NOT NULL,
    geom        geometry(LineString, 4326) NOT NULL
);
CREATE INDEX roads_geom ON roads USING gist (geom);
CREATE INDEX roads_name ON roads (lower(name)) WHERE name IS NOT NULL;

-- Named places from OSM (neighbourhoods, suburbs, cities) for search and labels.
CREATE TABLE places (
    id          bigserial PRIMARY KEY,
    osm_type    char(1) NOT NULL,
    osm_id      bigint NOT NULL,
    region_id   int NOT NULL REFERENCES regions(id),
    name        text NOT NULL,
    kind        text NOT NULL,
    location    geometry(Point, 4326) NOT NULL,
    UNIQUE (osm_type, osm_id)
);
CREATE INDEX places_name ON places (lower(name));

-- Every change of money. A player's cash only changes in the same transaction as a ledger row.
CREATE TABLE ledger (
    id          bigserial PRIMARY KEY,
    player_id   bigint REFERENCES players(id),
    family_id   bigint,
    amount      bigint NOT NULL,
    balance     bigint NOT NULL,
    kind        text NOT NULL,                  -- signup, purchase, sale, income, upkeep, transfer, admin ...
    ref_id      bigint,
    note        text,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ledger_player ON ledger (player_id, id DESC);
CREATE INDEX ledger_kind_time ON ledger (kind, created_at);

-- Things that happened, for real-time push (gateway) and notifications.
CREATE TABLE events (
    id          bigserial PRIMARY KEY,
    region_id   int,
    player_id   bigint,                         -- NULL: public to the region
    kind        text NOT NULL,
    payload     jsonb NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_player ON events (player_id, id);

-- Gameplay settings changed at run time by administrators (no rebuild).
CREATE TABLE settings (
    key         text PRIMARY KEY,
    value       text NOT NULL,
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_audit (
    id          bigserial PRIMARY KEY,
    admin_id    bigint NOT NULL REFERENCES players(id),
    action      text NOT NULL,
    target      text,
    detail      jsonb,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE economy_runs (
    id          bigserial PRIMARY KEY,
    started_at  timestamptz NOT NULL DEFAULT now(),
    properties  bigint NOT NULL,
    paid        bigint NOT NULL,
    upkeep      bigint NOT NULL
);

INSERT INTO categories (code, label, price_per_m2, income_per_m2, expense_ratio, min_level, storage_per_m2, influence) VALUES
    ('house',       'House',               900,  0.020, 0.25, 1, 0.0, 1.0),
    ('apartment',   'Apartment building',  1100, 0.030, 0.30, 2, 0.0, 1.5),
    ('restaurant',  'Restaurant',          1400, 0.060, 0.55, 2, 0.1, 2.0),
    ('retail',      'Retail store',        1300, 0.050, 0.50, 1, 0.2, 2.0),
    ('warehouse',   'Warehouse',           500,  0.020, 0.30, 3, 2.0, 1.5),
    ('factory',     'Factory',             600,  0.035, 0.45, 4, 1.0, 2.0),
    ('hotel',       'Hotel',               1600, 0.070, 0.55, 5, 0.1, 3.0),
    ('office',      'Office building',     1500, 0.045, 0.40, 3, 0.1, 2.5),
    ('nightclub',   'Nightclub',           1500, 0.090, 0.60, 6, 0.1, 3.5),
    ('casino',      'Casino',              2200, 0.120, 0.60, 8, 0.1, 5.0),
    ('complex',     'Commercial complex',  1700, 0.060, 0.45, 7, 0.5, 4.0),
    ('vacant',      'Vacant land',         250,  0.000, 0.00, 1, 0.0, 0.5);

INSERT INTO settings (key, value) VALUES
    ('economy.tick_seconds', '60'),
    ('economy.income_multiplier', '1.0'),
    ('economy.tax_rate', '0.05'),
    ('economy.starting_cash', '250000'),
    ('economy.sell_back_ratio', '0.7'),
    ('economy.max_price', '500000000'),
    ('players.new_protection_hours', '72');
