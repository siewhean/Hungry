-- Places saved under a bare word ("Shopping Centre", "Mall", "Market", "Hawker Centre", "MRT Station")
-- instead of their real name. The app shows the place name on every stall card, so these stalls read
-- "Shopping Centre" in place of "Jurong Point". Names were picked from the stalls' own addresses and the
-- other records saved at the same postal code. When unsure of the official name, the street address is
-- used, which is always true. aliases: other records at the same postal code that are the same place;
-- their stalls fold into the renamed record so the place shows as one card.
create temp table name_map (postal_code text, generic text, new_name text, aliases text[]) on commit drop;
insert into name_map values
 ('648886','Shopping Centre','Jurong Point', array['Jurong Point','Jurong Point 1','Jurong Point Shopping Centre','Jurong Point (JP1)','Singapore 648886 Jurong Point','1 Jurong West Central 2 Jurong Point']),
 ('179105','Mall','Funan', array['Funan','Funan Mall']),
 ('168898','Market','Tiong Bahru Market', array['30 Seng Poh Road','Tiong Bahru Market']),
 ('151115','Market','Bukit Merah View Market & Hawker Centre', array['115 Bukit Merah View']),
 ('540339','Hawker Centre','Anchorvale Village Hawker Centre', array['Anchorvale Village','Anchorvale Village Hawker Centre','339 Anchorvale Road Anchorvale Village Hawker Centre','Singapore 540339 Anchorvale Village Hawker Centre']),
 ('339511','Mall','Aperia Mall', array['Aperia','Aperia Mall','Singapore 339511 Aperia']),
 ('090011','Hawker Centre','Telok Blangah Crescent Market & Food Centre', array['11 Telok Blangah Crescent']),
 ('370079','Hawker Centre','Circuit Road Hawker Centre', array['79 Circuit Road','Circuit Road Hawker Centre']),
 ('270044','Hawker Center','Holland Drive Market & Food Centre', array['44 Holland Drive']),
 ('260007','Market','Empress Road Market & Food Centre', array['7 Empress Road']),
 ('560409','Hawker Centre','409 Ang Mo Kio Ave 10 Market & Food Centre', array['409 Ang Mo Kio Avenue 10']),
 ('142038','Hawker Centre','Margaret Drive Hawker Centre', array['38A Margaret Dr','Margaret Drive Hawker Centre']),
 ('680624','Square','Yew Tee Square', array['Yew Tee Square','Yew Tee Shopping Centre','(MR1) Yew Tee Shopping Centre']),
 ('432004','Hawker Centre','4A Jalan Batu Hawker Centre', array['4A Jalan Batu']),
 ('159971','Mall','Alexandra Central Mall', array['Alexandra Central','Alexandra Central Mall']),
 ('090036','Market','Telok Blangah Rise Market & Food Centre', array['36 Telok Blangah Rise']),
 ('534013','Mall','BreadTalk IHQ', array['Breadtalk','Breadtalk Ihq']),
 ('120353','Market','353 Clementi Ave 2 Market & Food Centre', array['353 Clementi Avenue 2']),
 ('397972','Market','17 Old Airport Road', array[]::text[]),
 ('188306','Mall','GR.iD', array['Gr.id']),
 ('310211','Hawker Centre','Lorong 8 Toa Payoh Market & Food Centre', array['211 Lorong 8 Toa Payoh']),
 ('048618','MRT Station','Raffles Place MRT Station', array['Raffles Place Mrt Station','Raffles Place Mrt Station (EW14 / NS26)']),
 ('659083','MRT Station','Bukit Gombak MRT Station', array['Bukit Gombak Mrt Station']),
 ('689810','MRT Station','Choa Chu Kang MRT Station', array['Choa Chu Kang Mrt Station','Choa Chu Kang Mrt Station (NS4)']),
 ('531435','Food Centre','435A Hougang Avenue 8 Food Centre', array['435A Hougang Avenue 8']),
 ('278995','MRT Station','Holland Village MRT Station', array['Holland Village Mrt Station (CC21)']),
 ('119976','The Hub','Alexandra Technopark', array['Alexandra Technopark']),
 ('659958','MRT Station','Bukit Batok MRT Station', array['Bukit Batok Mrt Station','Bukit Batok Mrt Station (NS2)']),
 ('730021','Market','Marsiling Lane Market & Food Centre', array['21 Marsiling Lane']),
 ('469661','Mall','Djitsun Mall Bedok', array['Djitsun Mall Bedok']),
 ('069119','MRT Station','Tanjong Pagar MRT Station', array['Tanjong Pagar Mrt Station','Tanjong Pagar Mrt Station (EW15)']),
 ('140117','Hawker Centre','117 Commonwealth Drive', array['117 Commonwealth Drive']),
 ('189771','Market','Guoco Midtown', array['Guoco Midtown']),
 ('519634','MRT Station','Pasir Ris MRT Station', array['Pasir Ris Mrt Station']),
 ('738620','Hawker Centre','Marsiling Mall Hawker Centre', array[]::text[]),
 ('520503','Block','503 Tampines Central 1', array['503 Tampines Central 1']),
 ('310530','Bus Interchange','HDB Hub', array['New H D B Centre','Hdb Hub Centre']),
 ('689688','Bus Interchange','Choa Chu Kang Bus Interchange', array['Cck Bus Interchange','70 Choa Chu Kang Loop']),
 ('526201','Community Centre','201G Tampines Street 21', array[]::text[]),
 ('680622','Market','622 Choa Chu Kang Street 62', array['622 Choa Chu Kang Street 62']),
 ('098943','Restaurant','110 Tanjong Beach Walk', array['110 Tanjong Beach Walk']),
 ('569811','MRT Station','Ang Mo Kio MRT Station', array['2450 Ang Mo Kio Avenue 8']),
 ('550267','Market','267 Serangoon Avenue 3', array[]::text[]),
 ('567751','Bus Interchange','Ang Mo Kio Bus Interchange', array[]::text[]),
 ('449971','MRT Station','101 Marine Parade Road', array[]::text[]),
 ('409075','Community Centre','Kampong Ubi Community Centre', array['Kampong Ubi Community Centre']),
 ('799467','B1','243 Jalan Kayu', array['243 Jalan Kayu']);

-- nk(): name key, letters and digits only, lower case
create or replace function pg_temp.nk(t text) returns text language sql immutable
as $$ select lower(regexp_replace(coalesce(t, ''), '[^a-zA-Z0-9]', '', 'g')) $$;

-- The record to rename at each postal code: the generic one, or a launch zone place among the group.
create temp table grp on commit drop as
select m.new_name, m.postal_code, b.id building_id, b.name old_name, b.address old_address,
       (pg_temp.nk(b.name) = pg_temp.nk(m.generic)) is_generic,
       exists (select 1 from public.launch_zone_places l where l.building_id = b.id) lz,
       (select count(*) from public.venues v where v.building_id = b.id) stalls
from name_map m
join public.buildings b on b.postal_code = m.postal_code
 and (pg_temp.nk(b.name) = pg_temp.nk(m.generic)
      or pg_temp.nk(b.name) = pg_temp.nk(m.new_name)
      or pg_temp.nk(b.name) in (select pg_temp.nk(a) from unnest(m.aliases) a))
where exists (select 1 from public.buildings g where g.postal_code = m.postal_code and pg_temp.nk(g.name) = pg_temp.nk(m.generic));

create temp table keeper on commit drop as
select distinct on (postal_code) postal_code, new_name, building_id keep_id
from grp order by postal_code, lz desc, is_generic desc, stalls desc, building_id;
