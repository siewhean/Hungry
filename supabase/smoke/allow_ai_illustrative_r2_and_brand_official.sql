-- Smoke check for 20261224010000_allow_ai_illustrative_r2_and_brand_official.sql
do $$
begin
  if public.catalog_display_image_url('https://media.usehungry.com/catalog/dish-assets/abc/v1/detail.webp', true, 'ai_illustrative', null) is null then
    raise exception 'expected approved R2 ai_illustrative URL to pass';
  end if;
  if public.catalog_display_image_url('https://media.usehungry.com/catalog/dish-assets/abc/v1/detail.webp', false, 'ai_illustrative', null) is not null then
    raise exception 'expected unapproved ai_illustrative URL to be blocked';
  end if;
  if public.catalog_display_image_url('https://food.grab.com/img.jpg', true, 'ai_illustrative', null) is not null then
    raise exception 'expected non-R2 ai_illustrative URL to be blocked';
  end if;
  if public.catalog_display_image_url('https://www.mcdonalds.com.sg/img.jpg', true, 'brand_official', null) is null then
    raise exception 'expected approved brand_official URL to pass';
  end if;
  if public.catalog_display_image_url('https://huawei-food-cms.grab.com/img.jpg', true, 'brand_official', null) is not null then
    raise exception 'expected unlicensed grab URL to be blocked';
  end if;
end $$;
