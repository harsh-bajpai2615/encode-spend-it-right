"""Trend Scout: will posts on a topic take a bigger share of uploads, and do better than usual, in the next four weeks ?"""
import json
import duckdb, lightgbm as lgb, numpy as np, pandas as pd
c = duckdb.connect("work/topic.duckdb", read_only=True)
# one row per topic and week start. Everything on the left was known on day d, next_* is the answer
t = c.sql("""select a.*, ly.next_posts ly_next, ly.next_all ly_all, ly.p28 ly_p28, ly.a28 ly_a28 from td a
 left join td ly on ly.topic=a.topic and ly.d=a.d-364 where dayofweek(a.d)=1 and a.d between date '2018-06-01' and date '2019-07-01'""").df()
s = lambda p, a: np.log((p + 5) / (a + 1500))
t["now"] = s(t.p28, t.a28); t["g1"] = t.now - s(t.p56, t.a56); t["g2"] = s(t.p56, t.a56) - s(t.p84, t.a84)
t["season"] = (s(t.ly_next, t.ly_all) - s(t.ly_p28, t.ly_a28)).where(t.ly_p28 > 0)
t["grow"] = s(t.next_posts, t.next_all) - t.now
t["dl"] = t.l1 - t.l2
t = t[t.p28 >= 30]
X = ["now", "g1", "g2", "season", "l1", "l2", "dl"]
D = pd.to_datetime(t.d)
tr, ap, te = t[D < "2019-03-04"], t[(D >= "2019-04-01") & (D < "2019-05-01")], t[D >= "2019-05-01"]
P = dict(objective="l1", learning_rate=.04, num_leaves=15, min_data_in_leaf=60, feature_fraction=.8, bagging_fraction=.8, bagging_freq=1, verbose=-1, seed=7, num_threads=6)
out = {}
for y in ("grow", "next_lift"):
    b = lgb.train(P, lgb.Dataset(tr[X], tr[y]), 200); b.save_model(f"work/trend_{y}.txt")
    for n, z in (("april", ap), ("test", te)):
        p = pd.Series(b.predict(z[X]), z.index)
        rank = lambda q: round(float(np.mean([g[y].corr(q[g.index], method="spearman") for _, g in z.groupby("d") if q[g.index].nunique() > 1])), 3)
        # of the 20 topics called to grow most, how many really grew
        hit = lambda q: round(float(np.mean([(g.loc[q[g.index].nlargest(20).index, y] > (0 if y == "grow" else g[y].median())).mean() for _, g in z.groupby("d")])), 3)
        out[f"{y} {n}"] = dict(n=len(z), model_rank=rank(p), same_as_last_month=rank(z.g1 if y == "grow" else z.l1), last_year=rank(z.season.fillna(0)) if y == "grow" else None, top20_model=hit(p), top20_last_month=hit(z.g1 if y == "grow" else z.l1), any_topic=round(float((z[y] > (0 if y == "grow" else z[y].median())).mean()), 3),
                                    mae=round(float((z[y] - p).abs().mean()), 4), mae_no_change=round(float((z[y] - (0 if y == "grow" else z.l1)).abs().mean()), 4))
json.dump(out, open("work/score_trend.json", "w"), indent=1); print(json.dumps(out, indent=1))
