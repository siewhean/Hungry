-- All smoke rows are rolled back. Staging needs a seeded outlet and profile.
begin;
do $smoke$
declare
  test_owner uuid;
  test_venue text;
  test_building text;
  test_submission uuid := gen_random_uuid();
  test_seed uuid := gen_random_uuid();
  test_draft uuid := gen_random_uuid();
  ambiguous_submission uuid := gen_random_uuid();
  suffix text := gen_random_uuid()::text;
  dish_name text;
  test_item jsonb;
  count_after integer;
  failure_expected boolean;
  signature text := 'public.app_finish_menu_photo_ingestion(uuid,uuid,text,jsonb,text)';
begin
  if not has_function_privilege('service_role', signature, 'EXECUTE')
    or has_function_privilege('anon', signature, 'EXECUTE')
    or has_function_privilege('authenticated', signature, 'EXECUTE') then
    raise exception 'unexpected OCR grants';
  end if;

  select id into test_owner from public.user_profiles order by id limit 1;
  select id, building_id into test_venue, test_building
    from public.venues where building_id is not null order by id limit 1;
  if test_owner is null or test_venue is null then
    raise exception 'OCR smoke requires a seeded outlet and profile';
  end if;
  dish_name := 'Café Soup ' || suffix;
  test_item := jsonb_build_object(
    'name', 'CAFE' || chr(769) || chr(160) || chr(8239) || 'Soup ' || suffix, 'price_cents', 650,
    'modifiers', jsonb_build_array('Egg', chr(8239) || 'medium'), 'extraction_confidence', 0.91
  );

  insert into public.menu_photo_submissions (
    id, venue_id, building_id, submitted_by, storage_path, content_type, size_bytes,
    ocr_status, ocr_job_id
  ) values
    (test_seed, test_venue, test_building, test_owner, 'smoke-seed/' || suffix, 'image/jpeg', 4, 'succeeded', 'seed'),
    (test_submission, test_venue, test_building, test_owner, 'smoke/' || suffix, 'image/jpeg', 4, 'processing', 'current');
  insert into public.dishes_draft (
    id, venue_id, building_id, source_photo_id, name, name_normalized, price_cents,
    modifiers, extraction_confidence
  ) values (
    test_draft, test_venue, test_building, test_seed, dish_name, lower(dish_name), 650,
    '["Medium", "egg"]'::jsonb, 0.5
  );

  failure_expected := false;
  begin
    perform public.app_finish_menu_photo_ingestion(
      test_submission, test_owner, 'current',
      jsonb_build_array(test_item, test_item || '{"modifiers":"invalid"}'::jsonb), 'smoke'
    );
  exception when raise_exception then
    if sqlerrm <> 'ocr_invalid_modifiers' then raise; end if;
    failure_expected := true;
  end;
  if not failure_expected
    or (select confidence_bumps <> 0 from public.dishes_draft where id = test_draft)
    or (select ocr_status <> 'processing' from public.menu_photo_submissions where id = test_submission) then
    raise exception 'failed OCR transaction did not restore its initial state';
  end if;

  failure_expected := false;
  begin
    perform public.app_finish_menu_photo_ingestion(test_submission, test_owner, 'old-job', '[]'::jsonb, '');
  exception when raise_exception then
    if sqlerrm <> 'ocr_job_not_current' then raise; end if;
    failure_expected := true;
  end;
  if not failure_expected then raise exception 'stale OCR job accepted'; end if;

  failure_expected := false;
  begin
    perform public.app_finish_menu_photo_ingestion(test_submission, gen_random_uuid(), 'current', '[]'::jsonb, '');
  exception when raise_exception then
    if sqlerrm <> 'ocr_submission_not_found' then raise; end if;
    failure_expected := true;
  end;
  if not failure_expected then raise exception 'OCR completion accepted the wrong owner'; end if;

  count_after := public.app_finish_menu_photo_ingestion(
    test_submission, test_owner, 'current',
    jsonb_build_array(
      test_item || '{"extraction_confidence":0.5}'::jsonb,
      test_item,
      test_item || '{"price_cents":null}'::jsonb,
      test_item || jsonb_build_object('name', 'Another dish ' || suffix)
    ), 'smoke'
  );
  if count_after <> 4 then raise exception 'incorrect OCR count: %', count_after; end if;
  if public.app_finish_menu_photo_ingestion(test_submission, test_owner, 'current', '[]'::jsonb, '') <> 4 then
    raise exception 'completed job did not return stored count';
  end if;
  if (select count(*) from public.dishes_draft where source_photo_id = test_submission and review_status = 'pending') <> 2
      or (select confidence_bumps <> 1 or extraction_confidence <> 0.91 from public.dishes_draft where id = test_draft)
      or (select ocr_status <> 'succeeded' from public.menu_photo_submissions where id = test_submission) then
    raise exception 'invalid OCR completion results';
  end if;

  insert into public.dishes_draft (
    venue_id, building_id, source_photo_id, name, name_normalized, price_cents,
    modifiers, extraction_confidence
  ) values (
    test_venue, test_building, test_seed, dish_name, lower(dish_name), 650,
    '["egg", "medium"]'::jsonb, 0.5
  );
  insert into public.menu_photo_submissions (
    id, venue_id, building_id, submitted_by, storage_path, content_type, size_bytes,
    ocr_status, ocr_job_id
  ) values (
    ambiguous_submission, test_venue, test_building, test_owner, 'smoke-ambiguous/' || suffix,
    'image/jpeg', 4, 'processing', 'ambiguous'
  );
  perform public.app_finish_menu_photo_ingestion(
    ambiguous_submission, test_owner, 'ambiguous', jsonb_build_array(test_item), 'smoke'
  );
  if (select count(*) from public.dishes_draft where source_photo_id = ambiguous_submission and review_status = 'pending') <> 1
    or (select confidence_bumps <> 1 from public.dishes_draft where id = test_draft) then
    raise exception 'ambiguous match was not queued without changing earlier confidence';
  end if;
end;
$smoke$;
rollback;
