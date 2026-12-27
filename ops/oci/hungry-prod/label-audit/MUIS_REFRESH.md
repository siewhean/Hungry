# MUIS halal list refresh (Dec 27 2026)

Source: MUIS halal certified establishments as published in the community dataset
github.com/msocietyhq/muis-datasets-unofficial (halal-directory/data.json, scraped from
halal.muis.gov.sg on 2026-12-21, 4,743 entries). Only "Eating Establishment" entries are used.
Names are cleaned the same way as the Nov 19 file, plus trailing stall numbers (" S7") removed.

- muis_data_20261221.sql: the Dec 21 list alone, 4,233 name and postal pairs.
- muis_data_20261221_union.sql: Dec 21 plus Nov 19 entries missing from Dec 21, 4,530 pairs.
  Some chains have fewer outlets in the Dec 21 scrape (Pastamania 16 to 8, Canadian 2 for 1 Pizza 21 to 12,
  Subway, Churros Factory, Warehouse missing), which may be lapsed certificates or a gap in the scrape.
  The union file never removes a halal tag because of that gap.
- New in Dec 21: Maki-San 21, Auntie Anne's 9, Tim Hortons 4, more.

To use one with halal_certified.sql, copy it over muis_data.sql in a scratch folder (the script loads
muis_data.sql with \ir). Not run on live.
