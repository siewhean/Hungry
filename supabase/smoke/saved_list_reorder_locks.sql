do $$
declare
  checklist text := pg_get_functiondef('app_private.reorder_checklist_items(uuid,uuid[])'::regprocedure);
  portfolio text := pg_get_functiondef('app_private.reorder_portfolio_items(uuid,uuid[],timestamp with time zone)'::regprocedure);
begin
  if strpos(checklist, 'for no key update') = 0
     or strpos(checklist, 'saved-list-reorder:checklist:') <= strpos(checklist, 'for no key update')
     or strpos(checklist, 'select count(*) into v_expected_count') <= strpos(checklist, 'saved-list-reorder:checklist:') then
    raise exception 'Checklist reorder must lock before validating membership';
  end if;
  if strpos(portfolio, 'assert_portfolio_expected_updated_at') = 0
     or strpos(portfolio, 'saved-list-reorder:portfolio:') <= strpos(portfolio, 'assert_portfolio_expected_updated_at')
     or strpos(portfolio, 'select count(*) into v_expected_count') <= strpos(portfolio, 'saved-list-reorder:portfolio:') then
    raise exception 'Portfolio reorder must check version and lock before validating membership';
  end if;
end;
$$;
