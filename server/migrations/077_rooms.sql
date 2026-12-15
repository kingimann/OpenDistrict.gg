-- 077: every kind of place has a room inside (client/src/rooms.ts), not only the bank. The rooms' water coolers and
-- benches use the actions of 072 ('water', 'rest'), which each kind must allow: the gyms, the boxing club and the
-- running track get water; the library and the social club get somewhere to sit (as well as those 072 named).
UPDATE settings SET value = 'bank,hospital,gym,jobs,boxing,track' WHERE key = 'inside.water_kinds' AND value = 'bank,hospital,gym,jobs';
UPDATE settings SET value = 'bank,hospital,police,jobs,library,social' WHERE key = 'inside.rest_kinds' AND value = 'bank,hospital,police,jobs';
