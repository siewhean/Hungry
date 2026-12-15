-- Roll back the Edge worker before removing the RPC.
drop function if exists public.app_finish_menu_photo_ingestion(uuid, uuid, text, jsonb, text);
