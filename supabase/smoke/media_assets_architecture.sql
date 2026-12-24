do $$
begin
  if to_regclass('public.media_assets') is null then
    raise exception 'public.media_assets table missing';
  end if;
end $$;
