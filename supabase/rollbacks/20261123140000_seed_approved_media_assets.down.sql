-- down-loses-data: removes the 398 seeded AI dish media_assets rows added by 20261123140000
delete from public.media_assets
where origin_type = 'ai_generated'
  and is_ai_generated = true
  and source_archive is not null;
