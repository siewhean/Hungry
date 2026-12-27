# MUIS halal list refresh (Dec 27 2026)

Source: MUIS halal certified establishments as published in the community dataset
github.com/msocietyhq/muis-datasets-unofficial (halal-directory/data.json), rebuilt weekly from
halal.muis.gov.sg. Weekly copies from Nov 9 to Dec 21 were compared. Only "Eating Establishment"
entries are used. Names are cleaned the same way as the Nov 19 file (muis_data.sql), with stall numbers
such as "(S5)" removed.

- muis_data_20261221.sql: the Dec 21 list alone, 4,232 name and postal pairs.
- muis_data_20261221_union.sql: the combined list the user picked on Dec 27, 4,372 pairs. It is the
  Dec 21 list plus the 140 Nov 19 places that are not shown to have ended:
  17 still certified under a differently written name at the same postal code, 7 missing only from the
  Dec 21 copy, and 116 never in any weekly copy. Those 116 are mostly brands that share one certificate
  at a multi brand outlet (Churros Factory, Canadian 2 for 1 Pizza, D'Laksa, Pasta Kaki, Pastamania,
  Pizzamania, Full Bowl at the same postal codes as The Prata Lab); the weekly copy keeps one entry
  per certificate, so it cannot show them.
- Left out of the combined list: 75 Nov 19 places that were in the weekly copies and then left the
  MUIS list (after Nov 23: 65, after Nov 30: 7, after Dec 7: 3), such as 17 Subway, 15 Warehouse and
  8 Soldier Chicken outlets.
- Every one of the 215 places is listed with its status in
  /mnt/project-files/hungry-verify/muis-20261221/missing_from_dec21_checked.csv (project files).

To use a list with a halal script that loads muis_data.sql with \ir, copy it over muis_data.sql in a
scratch folder. Not run on live.
