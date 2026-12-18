# Menus and photos from stalls' own websites

This is how the website menus (13,067 dishes on 436 stalls) and their photos (3,234 dishes on 301 stalls)
were added on Dec 18 2026. Everything here is free: Firecrawl runs on your own Mac in Docker.

## Rules (same as the hungry-menu-crawl-verify skill)

- Sources: the stall's or brand's own website, and menu photos you take yourself (they go through the
  free menu photo reader and menu-review.sh). Never Grab, foodpanda, Instagram or Facebook.
- Never invent a price, description or photo. A blank is better than a guess.
- One page at a time per site, 5 seconds apart. Stop at any human check; never get around it.
- A price range or "from" price is not a price: leave the dish out or keep the price blank.

## 1. Pick the sites

`sites_2000.txt` lists one website per line. These are the `website_url` values of live stalls that have
no priced menu yet. Add or remove lines to choose which sites to read.

## 2. Read the sites (on your Mac)

Start your self-hosted Firecrawl (it listens on http://localhost:3002), then run:

    python3 crawl_hawker.py sites_2000.txt

For each site it reads the home page and up to 7 pages whose address looks like a menu. It waits
5 seconds between pages and stops at any site that shows a human check. It writes a folder named
`hungry_hawker_sites_<date>` with `pages.jsonl` (each page's text and picture links) and `log.csv`.

## 3. Turn the pages into menu items

    python3 import/extract.py pages.jsonl > items_raw.tsv
    python3 import/filter.py items_raw.tsv > site_items.tsv

`extract.py` pairs each price (S$, SGD or $) with the dish name on the same line or the line above it,
skipping nutrition and allergen lines. `filter.py` drops add-ons, delivery notes, shop goods such as
sauce bottles, and any site with fewer than 3 good items. Each line of `site_items.tsv` is
website, dish name, price, page address. Descriptions are not kept: most sites don't have them.

## 4. Add the items to live stalls (on the server)

Copy the `import2` folder with `site_items.tsv` to the server, then:

    sh import2/run.sh      # shows which stalls each site would go to, changes nothing the app reads
    sh import2/apply.sh    # adds the dishes; undo.sql takes them out again

A site's dishes only go to stalls whose `website_url` is that site and whose name contains the site's
brand word (for example tori-q.com only goes to stalls named Tori-Q). Then republish.

## 5. Photos

    python3 photos/pair.py pages.jsonl site_items.tsv pairs.tsv
    python3 photos/final.py pairs.tsv photos.tsv

A photo is kept only when the site ties it to the dish: the picture's file name or label holds the
dish name, or the picture sits right above the dish name with no other dish in between. A picture
used for two different dishes is dropped. On the server, `photos/run.sh` checks that each link loads
as a picture, then sets the photo on the matching website dishes (backup
app_private.site_photo_backup_20261218, `undo.sql` puts the old values back). Then republish.

## Second round (stalls still empty, Dec 18)

`crawl3/` holds the kit for the 3,226 never-read websites of empty stalls: `start.sh` runs 4 groups side by
side, `status.sh` shows progress, `finish.sh` zips the result. `import3/` is the same import as step 4 but
also keeps a description when the site shows one next to the dish, and only adds to stalls with no
priced menu (it never hides earlier website dishes). Its undo is `import3/undo.sql`.

## Why some dishes have no photo

Many sites load their pictures only as you scroll (slideshows, "load more" grids), so the crawl never
sees those links. Tori-Q is one: 17 of its 37 photos came through. For a site like that, open the
page in a browser, scroll to the bottom, and save the page; or add the photo links by hand to
`photos.tsv` (website, dish name, price, photo link, page address) and run `photos/run.sh` again.

## Checking by eye

Before a big run, look at 20 or so pairs from each site. Pick a few sites and open the photo links next
to the dish names. Wrong photos cost more trust than missing ones, so leave a dish without a photo when
you are not sure.
