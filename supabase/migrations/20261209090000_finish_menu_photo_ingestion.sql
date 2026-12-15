-- smoke: supabase/smoke/finish_menu_photo_ingestion.sql
-- Install before deploying ingest-menu-photo. Only the Edge worker may call this RPC.
create function public.app_finish_menu_photo_ingestion(
  p_submission_id uuid,
  p_submitted_by uuid,
  p_ocr_job_id text,
  p_items jsonb,
  p_ocr_text text
) returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  submission public.menu_photo_submissions%rowtype;
  item jsonb;
  dish_name text;
  normalized_name text;
  item_price integer;
  item_modifiers jsonb;
  normalized_modifiers text[];
  item_confidence numeric;
  matching_ids uuid[];
  corroborated_ids uuid[] := array[]::uuid[];
  extracted_count integer := 0;
  -- OCR uses these Unicode spaces even when the database's POSIX character class is ASCII.
  whitespace_pattern constant text := U&'[[:space:]\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF]+';
begin
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'ocr_expected_item_array';
  end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'ocr_too_many_items'; end if;

  select * into submission
    from public.menu_photo_submissions
    where id = p_submission_id and submitted_by = p_submitted_by
    for update;
  if not found then raise exception 'ocr_submission_not_found'; end if;
  if p_ocr_job_id is null or submission.ocr_job_id is distinct from p_ocr_job_id then
    raise exception 'ocr_job_not_current';
  end if;
  if submission.ocr_status in ('succeeded', 'skipped') then
    return coalesce((submission.vision_response ->> 'extractedCount')::integer, 0);
  end if;
  if submission.ocr_status <> 'processing' then raise exception 'ocr_job_not_processing'; end if;

  -- Serialize matching across simultaneous photos for this venue, including an empty draft queue.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ocr-venue:' || submission.venue_id, 0));

  for item in select value from pg_catalog.jsonb_array_elements(p_items) loop
    if jsonb_typeof(item -> 'name') is distinct from 'string' then raise exception 'ocr_invalid_name'; end if;
    dish_name := item ->> 'name';
    normalized_name := lower(btrim(regexp_replace(normalize(dish_name, NFC), whitespace_pattern, ' ', 'g')) collate pg_catalog."und-x-icu");
    if normalized_name = '' then raise exception 'ocr_empty_name'; end if;
    item_price := (item ->> 'price_cents')::integer;
    if item_price < 0 then raise exception 'ocr_invalid_price'; end if;
    item_modifiers := item -> 'modifiers';
    if jsonb_typeof(item_modifiers) is distinct from 'array' then raise exception 'ocr_invalid_modifiers'; end if;
    if exists (select 1 from pg_catalog.jsonb_array_elements(item_modifiers) as m(value) where jsonb_typeof(value) <> 'string') then
      raise exception 'ocr_invalid_modifiers';
    end if;
    item_confidence := (item ->> 'extraction_confidence')::numeric;
    if item_confidence is null or item_confidence not between 0 and 1 then
      raise exception 'ocr_invalid_confidence';
    end if;

    matching_ids := array[]::uuid[];
    if item_price is not null then
      select array(
        select lower(btrim(regexp_replace(normalize(m.value, NFC), whitespace_pattern, ' ', 'g')) collate pg_catalog."und-x-icu") collate "C"
        from pg_catalog.jsonb_array_elements_text(item_modifiers) as m(value) order by 1
      ) into normalized_modifiers;

      -- Unknown prices and ambiguous pre-existing matches are queued for review.
      -- A second line from this photo cannot confirm a draft created by this same photo.
      select array(
        select d.id from public.dishes_draft as d
        where d.venue_id = submission.venue_id
          and d.source_photo_id is distinct from submission.id
          and d.review_status in ('pending', 'accepted', 'edited')
          and d.price_cents = item_price
          and lower(btrim(regexp_replace(normalize(d.name, NFC), whitespace_pattern, ' ', 'g')) collate pg_catalog."und-x-icu") = normalized_name
          and array(
            select lower(btrim(regexp_replace(normalize(m.value, NFC), whitespace_pattern, ' ', 'g')) collate pg_catalog."und-x-icu") collate "C"
            from pg_catalog.jsonb_array_elements_text(
              case when jsonb_typeof(d.modifiers) = 'array' then d.modifiers else '[]'::jsonb end
            ) as m(value) order by 1
          ) = normalized_modifiers
          and jsonb_typeof(d.modifiers) = 'array'
          and not exists (
            select 1 from pg_catalog.jsonb_array_elements(
              case when jsonb_typeof(d.modifiers) = 'array' then d.modifiers else '[]'::jsonb end
            ) as m(value) where jsonb_typeof(m.value) <> 'string'
          )
        order by d.id limit 2 for update
      ) into matching_ids;
    end if;

    if cardinality(matching_ids) = 1 then
      update public.dishes_draft set
        extraction_confidence = greatest(extraction_confidence, item_confidence),
        confidence_bumps = confidence_bumps + case
          when matching_ids[1] = any(corroborated_ids) then 0 else 1
        end,
        updated_at = now()
      where id = matching_ids[1];
      corroborated_ids := array_append(corroborated_ids, matching_ids[1]);
    else
      insert into public.dishes_draft (
        venue_id, building_id, source_photo_id, name, name_normalized, price_cents,
        modifiers, ocr_raw_text, extraction_confidence, review_status
      ) values (
        submission.venue_id, submission.building_id, submission.id, dish_name, normalized_name,
        item_price, item_modifiers, p_ocr_text, item_confidence, 'pending'
      );
    end if;
    extracted_count := extracted_count + 1;
  end loop;

  update public.menu_photo_submissions set
    ocr_status = case when extracted_count > 0 then 'succeeded' else 'skipped' end,
    processed_at = now(),
    vision_response = jsonb_build_object('textPreview', left(p_ocr_text, 1200), 'extractedCount', extracted_count),
    ocr_error = null
  where id = submission.id;

  return extracted_count;
end;
$function$;

revoke all on function public.app_finish_menu_photo_ingestion(uuid, uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.app_finish_menu_photo_ingestion(uuid, uuid, text, jsonb, text) to service_role;
