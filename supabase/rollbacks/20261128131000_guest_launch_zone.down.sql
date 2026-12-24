-- down-loses-data: Removes only the public rate-rule row installed by up.
delete from app_private.request_rate_rules where route = 'rpc/get_launch_zone_places';
revoke execute on function public.get_launch_zone_places() from anon;
alter function public.get_launch_zone_places() stable;
