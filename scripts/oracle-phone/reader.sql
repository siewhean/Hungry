-- Provision HUNGRY_PHONE_READER separately using a generated password outside source control.
-- Run once as ADMIN in HUNGRYDB. No catalogue table grants.
CREATE VIEW admin.hungry_phone_feed AS
select f.sfa_licence, f.postal_code, f.fb_name, f.latitude, f.longitude,
       m.dish_name,m.price_sgd,m.sweet,m.spicy,m.sour,m.salty,m.rich,m.aromatic,
       m.last_verified_date
from admin.food_directory f join admin.menu_items m
on f.sfa_licence=m.outlet_sfa_licence and f.postal_code=m.postal_code
where f.latitude between 1.285 and 1.395 and f.longitude between 103.63 and 103.765
and m.price_sgd>0 and m.menu_source_url is not null
and lower(trim(f.fb_name))=lower(trim(m.fb_venue_name))
WITH READ ONLY;
GRANT CREATE SESSION TO hungry_phone_reader;
GRANT SELECT ON admin.hungry_phone_feed TO hungry_phone_reader;
