"""Freezes everything the co-pilot may know on a planning day into one file, and what really happened later into another."""
import importlib, json, sys, time
import duckdb, lightgbm as lgb, numpy as np, pandas as pd
sys.path.insert(0, "pipeline")
audit = importlib.import_module("13_audit").audit
t0 = time.time()
c = duckdb.connect("work/topic.duckdb", read_only=True)
c.execute("set memory_limit='7GB'; set threads=6; attach 'work/model.duckdb' as m (read_only); attach 'work/yt.duckdb' as y (read_only)")
S = json.load(open("work/score_topics.json")); PAD = S["pad"]
M = {q: lgb.Booster(model_file=f"work/t{q}.txt") for q in (10, 50, 90)}; R = lgb.Booster(model_file="work/t_ratio.txt")
T = {n: lgb.Booster(model_file=f"work/trend_{n}.txt") for n in ("grow", "next_lift")}
cats = sorted(x[0] for x in c.sql("select distinct cat from m.f").fetchall())
IN = r"\b(hindi|india|indian|desi|delhi|mumbai|kolkata|chennai|bangalore|hyderabad|kerala|punjab|punjabi|gujarati|marathi|tamil|telugu|malayalam|kannada|bengali|bangla|urdu|bollywood|tollywood|ipl|rupees|rs|paytm|jio|flipkart|diwali|upsc|ssc|jee|neet|cbse)\b"
BAD = r"\b(gambling|casino|slots|betting|vape|vaping|weed|marijuana|cannabis|beer|whiskey|vodka|drunk|sexy|nsfw|nude|gun|guns|rifle|pistol|ammo|killer|murder|gore|conspiracy|illuminati|flat earth|prank gone wrong)\b"
KID = r"\b(nursery rhymes?|kids songs?|toys?|surprise eggs?|play doh|peppa|cocomelon|for kids|for children|baby songs?|slime|lol surprise|barbie)\b"
c.execute(f"""create temp table marks as select channel,p.up, regexp_matches(s,'{IN}')::int ind, regexp_matches(s,'{BAD}')::int bad, regexp_matches(s,'{KID}')::int kid from (
 select j->>0 id, lower(coalesce(j->>1,'')||' '||coalesce(j->>2,'')) s from (select try_cast(column0 as json) j from read_csv('work/titles.jsonl',header=false,sep='\x01',quote='',escape='',columns={{'column0':'varchar'}},ignore_errors=true,max_line_size=4000000)) where j is not null) t
 join m.p p on p.display_id=t.id""")
print("marks", f"{time.time()-t0:.0f}s", flush=True)
code = {ch: i + 1 for i, (ch,) in enumerate(c.sql("select channel from y.picked order by md5(channel||'copilot')").fetchall())}


def snap(D):
    d = c.sql(f"""with w as (select * from m.p where up<timestamp '{D}'-interval 30 day and up>=timestamp '{D}'-interval 240 day),
     a as (select channel,count(*) n_past,median(y) med,avg(y) mean,stddev(y) sd,max(y) best,min(y) worst,avg(react) react_past,avg(liked) liked_past,median(dur) dur_past,avg(views) avgv,ln(1+avg(views)) lavg,ln(1+avg(views) filter(up>=timestamp '{D}'-interval 90 day)) lavg60,
       median(y) filter(up>=timestamp '{D}'-interval 90 day) med60,count(*) filter(up>=timestamp '{D}'-interval 90 day) n60,mode(hour(up)) hr,mode(dayofweek(up)) dow from w group by 1 having count(*)>=8),
     p3 as (select channel,count(*) posts30 from m.p where up<timestamp '{D}' and up>=timestamp '{D}'-interval 30 day group by 1),
     s as (select channel,arg_max(subs,dt) subs,arg_max(sub4,dt) sub4,arg_max(view4,dt) view4,arg_max(view12,dt) view12,arg_max(videos,dt) videos from m.wk where dt<timestamp '{D}' and dt>timestamp '{D}'-interval 21 day group by 1),
     k3 as (select channel,avg(ind) ind,avg(bad) bad,avg(kid) kid from marks where up<timestamp '{D}' and up>=timestamp '{D}'-interval 240 day group by 1)
     select a.*,p3.posts30,s.* exclude(channel),k.cat,date_diff('day',ch.join_date,timestamp '{D}') age,k3.ind,k3.bad,k3.kid
     from a join p3 using(channel) join s using(channel) join y.picked k using(channel) join y.channels ch using(channel) left join k3 using(channel) where s.subs>0""").df()
    au = audit(c, D)
    d = d.merge(au[["channel", "level", "odd", "max_week", "gain"] + [k for k in au if k.startswith("r_")]], on="channel", how="left")
    t = c.sql(f"""with n as (select channel,topic,count(*) made,count(*) filter(up>=timestamp '{D}'-interval 60 day) rec,avg(sim) sim,median(dur) dur from pt where up<timestamp '{D}' and up>=timestamp '{D}'-interval 240 day group by 1,2 having count(*)>=3),
     l as (select channel,topic,count(*) tn,avg(lift) tl from lifted where up<timestamp '{D}'-interval 30 day and up>=timestamp '{D}'-interval 240 day group by 1,2)
     select n.*,coalesce(l.tn,0) tn,coalesce(l.tl*l.tn/(l.tn+4),0) tlift,td.l1,td.l2,ln((td.p28+5)/(td.a28+5)*(td.a84+5)/(td.p84+5)) tgrow
     from n left join l using(channel,topic) left join td on td.topic=n.topic and td.d=date '{D}'""").df()
    z = t.merge(d.drop(columns=["hr"]).assign(hr=d.hr), on="channel")
    z["cat"] = pd.Categorical(z.cat, categories=cats)
    for k in ("subs", "sub4", "view4", "videos"): z["l_" + k] = np.sign(z[k]) * np.log1p(z[k].abs())
    z["l_dur"] = np.log1p(z.dur); z["dur_gap"] = z.l_dur - np.log1p(z.dur_past); z["vps"] = z.med - z.l_subs
    X = M[50].feature_name(); p = {q: M[q].predict(z[X]) for q in M}
    z["lo"], z["mid"], z["hi"] = np.expm1(np.minimum(p[10], p[50]) - PAD), np.expm1(p[50]), np.expm1(np.maximum(p[90], p[50]) + PAD)
    z["exp"] = R.predict(z[R.feature_name()]) * np.exp(z.lavg)
    tr = c.sql(f"select a.*,ly.next_posts ly_next,ly.next_all ly_all,ly.p28 ly_p28,ly.a28 ly_a28 from td a left join td ly on ly.topic=a.topic and ly.d=a.d-364 where a.d=date '{D}'").df()
    s = lambda p, a: np.log((p + 5) / (a + 1500))
    tr["now"] = s(tr.p28, tr.a28); tr["g1"] = tr.now - s(tr.p56, tr.a56); tr["g2"] = s(tr.p56, tr.a56) - s(tr.p84, tr.a84); tr["dl"] = tr.l1 - tr.l2
    tr["season"] = (s(tr.ly_next, tr.ly_all) - s(tr.ly_p28, tr.ly_a28)).where(tr.ly_p28 > 0)
    for n in T: tr["f_" + n] = T[n].predict(tr[T[n].feature_name()])
    real = c.sql(f"""with q as (select channel,topic,views,row_number() over(partition by channel,topic order by up) k from pt where up>=timestamp '{D}' and up<timestamp '{D}'+interval 45 day),
      n as (select channel,views,row_number() over(partition by channel order by up) k from m.p where up>=timestamp '{D}' and up<timestamp '{D}'+interval 45 day)
      select channel,topic,list(views order by k) v from q where k<=3 group by 1,2 union all select channel,-1,list(views order by k) from n where k<=3 group by 1""").df()
    return d, z, tr, real


f = lambda v, n=0: None if pd.isna(v) else (int(round(v)) if n == 0 else round(float(v), n))
RS = ["few_views", "followers_without_views", "few_reactions", "too_many_reactions", "follower_jump", "losing_followers"]
for D in sys.argv[1:] or ("2019-04-01", "2019-05-01", "2019-06-01", "2019-07-01"):
    d, z, tr, real = snap(D)
    by = dict(tuple(z.groupby("channel")))
    # price is our own assumption, not a market figure
    C = [dict(id=code[r.channel], cat=r['cat'], subs=f(r.subs), usual=f(np.expm1(r.med)), avg=f(r.avgv), posts=f(r.n_past), month=f(r.posts30), react=f(r.react_past, 4), up=f(r.sub4), price=int(round(40 * r.subs ** .6, -2)), india=f(r.ind, 2), risky=f(r.bad, 2), kids=f(r.kid, 2),
              trust=int(r.level) if r.level == r.level else 1, why=[k for k in RS if r["r_" + k] == 1] if r.level == r.level else ["short_history"],
              topics=[[int(q.topic), int(q.made), int(q.tn), f(q.tlift, 2), f(q.lo), f(q.mid), f(q.hi), f(q.exp), int(q.rec)] for q in by[r.channel].sort_values("made", ascending=False).head(8).itertuples()]) for _, r in d.iterrows() if r.channel in by]
    X = [dict(id=int(r.topic), posts=f(r.p28), before=f(r.p56), grow=f(r.f_grow, 3), lift=f(r.f_next_lift, 3), lift_now=f(r.l1, 3)) for r in tr.itertuples()]
    json.dump(dict(day=D, creators=C, topics=X), open(f"app/data/snap_{D}.json", "w"), separators=(",", ":"))
    keep = {x["id"] for x in C}; rr = {}
    for r in real.itertuples():
        if code[r.channel] in keep: rr.setdefault(code[r.channel], {})[int(r.topic)] = [int(v) for v in r.v]
    json.dump(rr, open(f"app/data/real_{D}.json", "w"), separators=(",", ":"))
    print(D, len(C), "creators", sum(len(x["topics"]) for x in C), "creator topics", f"{time.time()-t0:.0f}s", flush=True)
