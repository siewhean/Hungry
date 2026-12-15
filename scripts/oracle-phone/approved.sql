BEGIN READ ONLY;
SET LOCAL statement_timeout = '25s';
-- Same latest verified merchant override as public.get_venue_closures.
-- Beef preference only. These are menu declarations, never allergy guarantees.
-- Reviewed 2026-12-13. Greendot's vegetarian menu and Jurong Point outlet:
-- https://www.greendot.sg/ and https://www.greendot.sg/contact-us/locate-us/
-- Singapore fries formulation:
-- https://custcare.mcdonalds.com.sg/hc/en-us/articles/22990421214233-Does-McDonald-s-Fries-contain-beef-extract
-- Singapore plant-based Whopper menu:
-- https://www.burgerking.com.sg/Menu/Category/11
-- https://www.burgerking.com.sg/Search?page=6&search=
-- Domino’s Singapore vegetarian pizza recipe (excludes Cheese Volcano).
-- https://www.dominos.com.sg/menu-pizza/very-veggie-pxvv
WITH beef_review(venue_id, venue_name, dish_id, dish_name) AS (
 VALUES
 ('ven-C00127C000','Burger King','dsh-508ecdf52b594ba525bbd174','Double Plant-Based Whopper w/ Cheese'),
 ('ven-C00127C000','Burger King','dsh-a3d40c35cfea1495ae59f676','Plant-Based Whopper w/ Cheese'),
 ('ven-C00127C000','Burger King','dsh-c0f0d356e6d0659d0bb04160','Mushroom Swiss Plant Based Whopper'),
 ('ven-C01080N000','Domino''s Pizza','dsh-13ed13d688da1b8d9ab272d2','Very Veggie (Personal)'),
 ('ven-C01080N000','Domino''s Pizza','dsh-67c7564b9d92a78072e0ebe3','Very Veggie'),
 ('ven-C01201K000','Burger King','dsh-47001df56028ae5db62475dc','Double Plant-Based Whopper w/ Cheese'),
 ('ven-C01201K000','Burger King','dsh-a9b5ba79798b87e9d0a0c061','Mushroom Swiss Plant Based Whopper'),
 ('ven-C01201K000','Burger King','dsh-eb3861264cd9b46c7087511d','Plant-Based Whopper w/ Cheese'),
 ('ven-C95242C000','McDonald''s','dsh-bf9cd25c9a87a5bbfade5339','French Fries'),
 ('ven-NW04066N000','Burger King','dsh-1c61ce36f7b7d936d835a14a','Plant-Based Whopper w/ Cheese'),
 ('ven-NW04066N000','Burger King','dsh-1d8302f4935beacef4426dac','Double Plant-Based Whopper w/ Cheese'),
 ('ven-NW04066N000','Burger King','dsh-47c9825509ead463d76cc5fd','Mushroom Swiss Plant Based Whopper'),
 ('ven-NW04067L000','Greendot Bukit Panjang Plaza','dsh-13bfdf2520fcba60b316c1f2','Crispy Beancurd Skin with Sesame Mayo'),
 ('ven-NW04067L000','Greendot Bukit Panjang Plaza','dsh-a677839c03b470450f7dd7d5','Sweet & Sour Soya Nugget Bento'),
 ('ven-NW04067L000','Greendot Bukit Panjang Plaza','dsh-b4b2a0d28bda174e861c6319','Signature Lion Mane Mushroom Rendang Bento'),
 ('ven-NW04067L000','Greendot Bukit Panjang Plaza','dsh-dc029f9b84cdf42850e4cd82','Herbal Angelica (Dang Gui) Ramen'),
 ('ven-NW04067L000','Greendot Bukit Panjang Plaza','dsh-ee795b53d02e72a91591c5ae','Braised Lion Mane Mushroom Skewers (3 pcs)'),
 ('ven-NW04067L000','Greendot Bukit Panjang Plaza','dsh-fe7e300bd24a559b6c36ee37','Signature Laksa'),
 ('ven-SW04173V000','McDonald''s','dsh-cb53114d4bcaa01cadb84c1e','French Fries'),
 ('ven-SW08901P000','Burger King','dsh-2ce5b1addc3e18f5eaca69f3','Double Plant-Based Whopper w/ Cheese'),
 ('ven-SW08901P000','Burger King','dsh-4ba706717f1b2881cd8000d5','Plant-Based Whopper w/ Cheese'),
 ('ven-SW08901P000','Burger King','dsh-91401979b76fc416282e208d','Mushroom Swiss Plant Based Whopper'),
 ('ven-SW10A27A000','Burger King','dsh-2a64b1a4cf3ad85d3013c8c0','Double Plant-Based Whopper w/ Cheese'),
 ('ven-SW10A27A000','Burger King','dsh-3e79cb704f4fb605feab931f','Plant-Based Whopper w/ Cheese'),
 ('ven-SW10A27A000','Burger King','dsh-a67fab28757dbb88796a71f0','Mushroom Swiss Plant Based Whopper'),
 ('ven-SW11332X000','McDonald''s','dsh-da17ce44c12e3956c99c28d9','French Fries'),
 ('ven-SW11864P000','Domino''s Pizza','dsh-cbef8d73fbd38d1f89ebd193','Very Veggie Pizza'),
 ('ven-SW14714X000','Burger King','dsh-3ce2c07ae88e019b0ff1f83c','Double Plant-Based Whopper w/ Cheese'),
 ('ven-SW14714X000','Burger King','dsh-af3ac61e6ddfe04429faa46e','Plant-Based Whopper w/ Cheese'),
 ('ven-SW14714X000','Burger King','dsh-df46d9c3f0b01661c05c526b','Mushroom Swiss Plant Based Whopper'),
 ('ven-SW14A27L000','Burger King','dsh-2a89d8cb7308b2ef34696623','Double Plant-Based Whopper w/ Cheese'),
 ('ven-SW14A27L000','Burger King','dsh-d0037d0bd741c820fa30fd66','Plant-Based Whopper w/ Cheese'),
 ('ven-SW14A27L000','Burger King','dsh-dfd023d9678b52893447f920','Mushroom Swiss Plant Based Whopper'),
 ('ven-SW17179X000','Burger King','dsh-4dd97aced7f82cff24f17e89','Plant-Based Whopper w/ Cheese'),
 ('ven-SW17179X000','Burger King','dsh-7c25693fd648bedd43e959f1','Double Plant-Based Whopper w/ Cheese'),
 ('ven-SW17179X000','Burger King','dsh-89d6cecb6b61e82b6b8f9947','Mushroom Swiss Plant Based Whopper'),
 ('ven-SW18003L000','Burger King','dsh-42b3e493463b59a29fd84705','Plant-Based Whopper w/ Cheese'),
 ('ven-SW18003L000','Burger King','dsh-4ac1286f3bd6f88d2080693a','Double Plant-Based Whopper w/ Cheese'),
 ('ven-SW18003L000','Burger King','dsh-9b405476af420ea4021b53b1','Mushroom Swiss Plant Based Whopper'),
 ('ven-SW21319B000','Greendot Jurong Point','dsh-0e4cdadb7e9b6ccd3da9105d','Braised Lion Mane Mushroom Skewers (3 pcs)'),
 ('ven-SW21319B000','Greendot Jurong Point','dsh-3436d1c7f94b39244e14a927','Signature Lion Mane Mushroom Rendang Bento'),
 ('ven-SW21319B000','Greendot Jurong Point','dsh-895a60b5029d83a492dcf08a','Signature Laksa'),
 ('ven-SW21319B000','Greendot Jurong Point','dsh-8a6703e7bfe8565637c066ab','Herbal Angelica (Dang Gui) Ramen'),
 ('ven-SW21319B000','Greendot Jurong Point','dsh-b12a87c212e7751635d2a58a','Crispy Beancurd Skin with Sesame Mayo'),
 ('ven-SW21319B000','Greendot Jurong Point','dsh-b509f693710348af1c451b31','Sweet & Sour Soya Nugget Bento'),
 ('ven-SW23625P000','Burger King','dsh-5e3a4800721c6bbd1d3807a2','Double Plant-Based Whopper w/ Cheese'),
 ('ven-SW23625P000','Burger King','dsh-665d3b07189db5b7764c50d4','Mushroom Swiss Plant Based Whopper'),
 ('ven-SW23625P000','Burger King','dsh-961a067810dbdbabd0a79b59','Plant-Based Whopper w/ Cheese'),
 ('ven-SW25689L000','Burger King','dsh-8352a2dc1fa092b71941a2ee','Mushroom Swiss Plant Based Whopper'),
 ('ven-SW25689L000','Burger King','dsh-e795e56d57615ba684a15d28','Plant-Based Whopper w/ Cheese'),
 ('ven-SW25689L000','Burger King','dsh-f477b772f8bd64aeb72b8f3d','Double Plant-Based Whopper w/ Cheese')
), overrides AS (
 SELECT DISTINCT ON (mo.venue_id) mo.venue_id, mo.closed_until
 FROM public.merchant_outlets mo
 WHERE mo.is_live AND public.merchant_outlet_is_verified(mo.id)
 ORDER BY mo.venue_id, mo.updated_at DESC
)
SELECT json_build_object(
 'dish_id',d.id,'venue_id',v.id,'building_id',v.building_id,'venue_name',v.name,
 'building_name',case when lower(trim(b.name))='shopping centre'
    and v.postal_code='648886' and b.postal_code=v.postal_code
    and v.address ilike '%Jurong Point%' then 'Jurong Point' else b.name end,'planning_area',v.planning_area,'unit_number',v.unit_number,'floor',v.floor,
 'address',regexp_replace(coalesce(nullif(trim(v.address),''),trim(b.address)),
   '(Singapore[ ]+([0-9]{6}))([ ,]+Singapore[ ]+\2)+$', '\1','i'),'postal_code',v.postal_code,
 'closure_notice',v.closure_notice,'description',d.description,
 'venue_image_url',public.catalog_display_image_url(v.image_url,v.media_approved_for_display,v.media_rights_status,v.media_source_url),
 'website_url',case when v.website_url like 'https://%' then v.website_url end,
 'licence',v.licence_no,'postal',v.postal_code,'name',d.name,'price',d.price,
 'rating',d.rating_avg,'review_count',d.review_count,'food_type',d.food_type,'course',d.course,
 'cuisine_tags',d.cuisine_tags,'taste_tags',d.taste_tags,'availability_flags',d.availability_flags,
 'image_url', public.catalog_display_image_url(d.image_url,d.media_approved_for_display,d.media_rights_status,d.media_source_url),
 'price_basis',case d.price_confidence when 'counter_price' then 'counter' when 'listed_price' then 'menu' end,
 'price_checked_at',d.price_checked_at,'catalog_price_checked_at',d.price_checked_at,
 'hours_checked_at',extract(epoch from statement_timestamp()),
 'opening_schedule',v.opening_schedule,'closed_until',o.closed_until,
 'is_open',v.is_open,'operating_hours',v.operating_hours,
 'dietary_flags',case when exists (
    select 1 from beef_review r
    where r.venue_id=v.id and r.dish_id=d.id and r.dish_name=d.name
      and v.name=r.venue_name
 ) then array['beef_free'] else array[]::text[] end
)::text
FROM venues v JOIN buildings b ON b.id=v.building_id JOIN dishes d ON d.venue_id=v.id
LEFT JOIN overrides o ON o.venue_id=v.id
WHERE v.licence_no IS NOT NULL AND v.latitude BETWEEN 1.285 AND 1.395 AND v.longitude BETWEEN 103.63 AND 103.765
 AND NOT b.is_closed_today AND NOT d.merchant_draft AND d.archived_at IS NULL AND d.price>0
 AND public.catalog_menu_is_displayable(d.menu_approved_for_display,d.menu_rights_status,d.menu_source_url)
 AND NOT EXISTS (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id=v.id)
 AND NOT EXISTS (select 1 from unnest(d.availability_flags) f where public.merchant_normalize_availability_flag(f)='sold_out')
ORDER BY d.id;
ROLLBACK;
