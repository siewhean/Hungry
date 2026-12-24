-- Undoes 20261217090000_speed_round3_stall_search.
alter function public.catalog_raw_venues_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text[],text[],text)
  reset enable_seqscan;
alter function public.catalog_raw_venues_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text[],text[],text)
  reset jit;
notify pgrst, 'reload schema';
