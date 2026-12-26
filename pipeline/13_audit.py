"""Campaign Auditor: how unusual are a creator's numbers on the planning day, against creators of the same size ? Unusual is a reason to check, never an accusation."""
import json
import duckdb, numpy as np, pandas as pd
from sklearn.ensemble import IsolationForest


def audit(c, D, weekly="y.ts"):
    d = c.sql(f"""with w as (select * from m.p where up<timestamp '{D}'-interval 30 day and up>=timestamp '{D}'-interval 240 day),
     a as (select channel,count(*) n,median(views) med,quantile_cont(views,.9) hi,avg(react) react,stddev(y) sd,avg(liked) liked,sum(views) tot from w group by 1 having count(*)>=8),
     g as (select channel,datetime dt,subs,views,delta_subs ds,delta_views dv from {weekly} where datetime<timestamp '{D}' and datetime>=timestamp '{D}'-interval 190 day and channel in (select channel from a)),
     h as (select channel,max(ds)/greatest(sum(greatest(ds,0)),1) spike,arg_max(subs,dt) subs,arg_max(subs,dt)-arg_min(subs,dt) gain,sum(dv) dv,count(*) n_weeks,sum((ds<0)::int) falls,
       max(ds) max_week, arg_max(dv,ds) views_that_week, median(dv) usual_week_views from g group by 1)
     select a.*,h.* exclude(channel) from a join h using(channel) where n_weeks>=15 and subs>0""").df()
    L = np.log1p
    d["v_sub"] = L(d.med) - L(d.subs)                      # views for each follower
    d["sub_view"] = L(d.gain.clip(lower=0)) - L(d.dv.clip(lower=0))  # new followers for each view
    d["l_react"] = np.log(d.react + 1e-4)
    d["spike_quiet"] = d.spike * (d.views_that_week < 1.2 * d.usual_week_views)
    d["big"] = pd.qcut(d.subs, 8, labels=False)
    F = ["v_sub", "sub_view", "l_react", "sd", "liked"]
    for f in F:
        g = d.groupby("big")[f]
        d["z_" + f] = ((d[f] - g.transform("median")) / (1.4826 * (d[f] - g.transform("median")).abs().groupby(d.big).transform("median") + 1e-6)).clip(-8, 8)
    Z = d[["z_" + f for f in F] + ["spike_quiet"]]
    d["odd"] = pd.Series(-IsolationForest(n_estimators=300, random_state=7, n_jobs=6).fit(Z).score_samples(Z), d.index).rank(pct=True)
    r = {"few_views": d.z_v_sub < -2.5, "followers_without_views": (d.z_sub_view > 2.5) & (d.gain > 1000), "few_reactions": d.z_l_react < -2.5, "too_many_reactions": d.z_l_react > 3.5, "follower_jump": (d.spike_quiet > .45) & (d.max_week > 2000), "losing_followers": d.gain < -.02 * d.subs}
    for k, v in r.items(): d["r_" + k] = v.astype(int)
    n = d[["r_" + k for k in r]].sum(axis=1)
    # two independent signs, or one sign on a creator that also looks odd as a whole
    d["level"] = np.where((n >= 2) | ((n == 1) & (d.odd > .95)), 2, np.where((n == 1) | (d.odd > .97), 1, 0))
    return d


if __name__ == "__main__":
    c = duckdb.connect(); c.execute("set memory_limit='4GB'; set threads=4; attach 'work/model.duckdb' as m (read_only); attach 'work/yt.duckdb' as y (read_only)")
    D = "2019-07-01"; d = audit(c, D); R = [k for k in d if k.startswith("r_")]
    print(len(d), d.level.value_counts(normalize=True).round(3).to_dict(), d[R].mean().round(4).to_dict())
    # known bad input: give 300 clean creators bought followers, then see if the same rules notice
    base = d[d.level == 0].sample(300, random_state=1)[["channel"]]; res = {}
    c.register("bought", base)
    for extra in (.25, .5, 1, 3):
        # the same week of followers added to the raw weekly counts, then the whole audit runs again
        c.execute(f"""create or replace temp table fake as select channel,datetime,views,delta_views,
          subs+if(b.channel is not null and datetime>=timestamp '2019-04-01',{extra}*first(subs) over(partition by channel order by datetime),0) subs,
          delta_subs+if(b.channel is not null and datetime>=timestamp '2019-04-01' and datetime<timestamp '2019-04-08',{extra}*first(subs) over(partition by channel order by datetime),0) delta_subs
          from (select * from y.ts where datetime>=timestamp '2018-12-01' and channel in (select channel from y.picked)) t left join bought b using(channel)""")
        q = audit(c, D, "fake"); q = q[q.channel.isin(base.channel)]
        res[f"{extra:.0%} more followers in one week"] = dict(noticed=round(float((q.level > 0).mean()), 3), serious=round(float((q.level == 2).mean()), 3))
    # does the flag say anything about what happened next ?
    f = c.sql(f"select channel,avg(y) next,count(*) k from m.p where up>=timestamp '{D}' and up<timestamp '{D}'+interval 31 day group by 1 having count(*)>=2").df()
    o = d.merge(f, on="channel"); o["gap"] = o.next - np.log1p(o.med)
    out = dict(creators=len(d), levels={int(k): int(v) for k, v in d.level.value_counts().items()}, reasons={k[2:]: int(d[k].sum()) for k in R}, planted=res, next_month_vs_usual={int(k): round(float(np.exp(v)), 3) for k, v in o.groupby("level").gap.median().items()})
    json.dump(out, open("work/score_audit.json", "w"), indent=1); print(json.dumps(out, indent=1))
