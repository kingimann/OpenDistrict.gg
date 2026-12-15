-- 054: a business opened in a house or on a plot without a name failed (businesses.name is NOT NULL, and made_up_name
-- has nothing for those categories). Found by the economy simulation (tools/economy_sim.sh). Such a business is now
-- named after its type. 045 is applied in production, so the fix is a trigger here rather than an edit there.
CREATE FUNCTION businesses_default_name() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.name IS NULL OR btrim(NEW.name) = '' THEN
        NEW.name := (SELECT name FROM business_types WHERE code = NEW.type);
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER businesses_default_name BEFORE INSERT ON businesses
    FOR EACH ROW EXECUTE FUNCTION businesses_default_name();
