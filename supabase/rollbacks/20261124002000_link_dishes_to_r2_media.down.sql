-- down-loses-data: clears R2 dish_images links inserted by 20261124002000
delete from public.dish_images
where sort_order = 0
  and url like 'https://pub-c6bb7333dc094d33ac1c8769124ca867.r2.dev/catalog/dish-assets/%';
