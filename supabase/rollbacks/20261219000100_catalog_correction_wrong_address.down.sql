-- Restore catalog_corrections check constraint without 'wrong_address'
alter table public.catalog_corrections
  drop constraint if exists catalog_corrections_kind_check;

alter table public.catalog_corrections
  add constraint catalog_corrections_kind_check
  check (
    kind in (
      'closed',
      'wrong_price',
      'wrong_hours',
      'wrong_unit',
      'wrong_dish_info',
      'duplicate',
      'sold_out',
      'other'
    )
  );
