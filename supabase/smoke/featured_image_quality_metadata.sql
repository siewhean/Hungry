-- Smoke check for 20261224160000_featured_image_quality_metadata.sql
do $$
declare
  v_missing integer;
begin
  select count(*) into v_missing
  from (values
    ('dish_images', 'image_width'),
    ('dish_images', 'image_height'),
    ('dish_images', 'image_quality_score'),
    ('dish_images', 'hero_eligible'),
    ('dish_images', 'perceptual_hash'),
    ('dish_images', 'quality_flags'),
    ('dish_images', 'quality_scored_at'),
    ('dishes', 'image_width'),
    ('dishes', 'image_height'),
    ('dishes', 'image_quality_score'),
    ('dishes', 'hero_eligible'),
    ('dishes', 'perceptual_hash'),
    ('dishes', 'quality_flags'),
    ('dishes', 'quality_scored_at')
  ) as req(tbl, col)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = req.tbl and c.column_name = req.col
  );
  if v_missing > 0 then
    raise exception 'featured_image_quality_metadata smoke failed: % missing columns', v_missing;
  end if;
end $$;
