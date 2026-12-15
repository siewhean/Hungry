"""Local phone pilot. Run separately from the HTTP worker, with the wallet env loaded."""
from collections import Counter
import datetime as dt
import json
import os
from pathlib import Path
import subprocess
import time
import oracledb

root = Path.home() / ".hungry-phone-pilot"
axes = "sweet spicy sour salty rich aromatic".split()
query = """
select f.sfa_licence, f.postal_code, f.fb_name, f.latitude, f.longitude,
       m.dish_name,m.price_sgd,m.sweet,m.spicy,m.sour,m.salty,m.rich,m.aromatic,
       m.last_verified_date
from admin.food_directory f join admin.menu_items m
on f.sfa_licence=m.outlet_sfa_licence and f.postal_code=m.postal_code
where f.latitude between 1.285 and 1.395 and f.longitude between 103.63 and 103.765
and m.price_sgd>0 and m.menu_source_url is not null
and lower(trim(f.fb_name))=lower(trim(m.fb_venue_name))
"""
def key(lic, postal, outlet, dish, price):
    return (lic,postal,outlet.strip().casefold(),dish.strip().casefold(),round(float(price),2))

def refresh():
    approval = root / "approved.jsonl"
    if not approval.exists() or time.time()-approval.stat().st_mtime>240:
        with open(Path(__file__).with_name("approved.sql"),"rb") as sql, approval.with_suffix(".new").open("wb") as out:
            subprocess.run([root/"approved.sh"],stdin=sql,stdout=out,timeout=240,check=True,env={"HOME":str(Path.home()),"PATH":"/usr/bin:/bin"})
        approval.with_suffix(".new").replace(approval)
    approved = {}
    for line in approval.open():
        row=json.loads(line)
        k=key(row.pop("licence"),row.pop("postal"),row["venue_name"],row["name"],row["price"])
        approved[k]=None if k in approved else row
    e=os.environ
    with oracledb.connect(user=e["ORACLE_USER"],password=e["ORACLE_PASSWORD"],
        dsn=e["ORACLE_DSN"],config_dir=e["ORACLE_WALLET_DIR"],wallet_location=e["ORACLE_WALLET_DIR"],
        wallet_password=e["ORACLE_WALLET_PASSWORD"]) as conn:
        conn.call_timeout=15000
        cur=conn.cursor()
        cur.arraysize=1500
        cur.execute("set transaction read only")
        if not cur.execute("select sys_context('USERENV','DB_NAME') from dual").fetchone()[0].endswith("HUNGRYDB"):
            raise ValueError("Unexpected database")
        items={}
        for licence,postal,venue,lat,lng,dish,price,*values in cur.execute("select * from admin.hungry_phone_feed" if e["ORACLE_USER"] == "HUNGRY_PHONE_READER" else query):
            k=key(licence,postal,venue,dish,price)
            row=approved.get(k)
            if not row: continue
            if k in items:
                items[k]=None
                continue
            vector=values[:6]
            row.update(name=dish,venue_name=venue,price=float(price),lat=float(lat),lng=float(lng))
            if all(x is not None and 0<=x<=10 for x in vector):
                row.update(taste_vector=dict(zip(axes,vector)))
            try:
                verified=dt.datetime.strptime(values[6] or "", "%d-%m-%Y").date()
                if verified > dt.date.today(): raise ValueError()
                row["price_checked_at"]=verified.isoformat()
            except ValueError:
                row["price_checked_at"]=None
            items[k]=row
    rows=[r for r in items.values() if r]
    if not rows: raise RuntimeError("No matched dishes")
    stage=root/"feed.new"
    stage.write_text(json.dumps(dict(source="HUNGRYDB",asOf=int(time.time()),items=rows),ensure_ascii=False))
    stage.replace(root/"feed.json")
    print(len(rows),len({r["venue_id"] for r in rows}),Counter(r["price_basis"] for r in rows),flush=True)

if __name__=="__main__":
    os.umask(0o077)
    refresh()
