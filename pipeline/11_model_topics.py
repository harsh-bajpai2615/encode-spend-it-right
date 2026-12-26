"""Same split and settings as 04 and 06, now with the topic features. April decides, May to July is only reported."""
import json, sys, time
import duckdb, lightgbm as lgb, numpy as np
t0 = time.time()
c = duckdb.connect("work/topic.duckdb", read_only=True)
d = c.sql("select * from ff order by display_id").df()
d["cat"] = d.cat.astype("category"); d["topic"] = d.topic.fillna(-1).astype(int).astype("category")
for k in ("subs", "sub4", "view4", "videos"): d["l_" + k] = np.sign(d[k]) * np.log1p(d[k].abs())
d["l_dur"] = np.log1p(d.dur); d["dur_gap"] = d.l_dur - np.log1p(d.dur_past); d["vps"] = d.med - d.l_subs
base = ["med", "mean", "sd", "best", "worst", "lavg", "lavg60", "med60", "n60", "n_past", "posts30", "react_past", "liked_past", "l_dur", "dur_gap", "l_subs", "l_sub4", "l_view4", "view12", "l_videos", "age", "hr", "dow", "cat", "vps"]
topic = ["tn", "tlift", "l1", "l2", "tgrow", "sim"]
fit, va = d[d.up < "2019-03-01"], d[(d.up >= "2019-03-01") & (d.up < "2019-04-01")]
ca, te = d[(d.up >= "2019-04-01") & (d.up < "2019-05-01")], d[d.up >= "2019-05-01"]
fit = fit.sample(min(len(fit), 500000), random_state=1); va = va.sample(min(len(va), 60000), random_state=1)
P = dict(learning_rate=.06, num_leaves=95, min_data_in_leaf=200, feature_fraction=.7, bagging_fraction=.7, bagging_freq=1, num_threads=8, verbose=-1, seed=7)


def train(X, y, name, **o):
    D = lgb.Dataset(fit[X], y(fit))
    b = lgb.train({**P, **o}, D, 600, [lgb.Dataset(va[X], y(va), reference=D)], callbacks=[lgb.early_stopping(30, verbose=False)])
    b.save_model(f"work/{name}.txt"); print(name, b.best_iteration, f"{time.time()-t0:.0f}s", flush=True)
    return b


def score(z, p):
    e = np.abs(z.y - p)
    return dict(mae_log=round(float(e.mean()), 4), typical_times_off=round(float(np.exp(np.median(e))), 3), r2=round(float(1 - ((z.y - p) ** 2).sum() / ((z.y - z.y.mean()) ** 2).sum()), 4), within2x=round(float((e < np.log(2)).mean()), 3))


log = lambda z: z.y
B = train(base, log, "b50", objective="quantile", alpha=.5)
M = {q: train(base + topic, log, f"t{q}", objective="quantile", alpha=q / 100) for q in (10, 50, 90)}
R = train(base + topic, lambda z: np.minimum(z.views / np.exp(z.lavg), 30), "t_ratio", objective="tweedie", tweedie_variance_power=1.6, num_leaves=63, min_data_in_leaf=400, learning_rate=.05)
X = base + topic
pc = {q: M[q].predict(ca[X]) for q in M}
pad = float(np.quantile(np.maximum(pc[10] - ca.y, ca.y - pc[90]), .8))
pt = {q: M[q].predict(te[X]) for q in M}
lo, hi = pt[10] - pad, pt[90] + pad
inside = (te.y >= lo) & (te.y <= hi)
o = dict(rows=[len(fit), len(ca), len(te)], pad=round(pad, 4),
         april=dict(with_topics=score(ca, pc[50]), without=score(ca, B.predict(ca[base])), own_median=score(ca, ca.med)),
         test=dict(with_topics=score(te, pt[50]), without=score(te, B.predict(te[base])), own_median=score(te, te.med)),
         cover80=round(float(inside.mean()), 4), width_times=round(float(np.exp(np.median(hi - lo))), 1),
         cover_by_month={int(m): round(float(inside[te.up.dt.month == m].mean()), 3) for m in (5, 6, 7)},
         cover_by_cat={k: round(float(inside[te.cat == k].mean()), 3) for k in te.cat.cat.categories})
# where it fails: posts that beat the usual level a lot, and creators with few posts
o["test_by_result"] = {n: score(te[k], pt[50][k]) for n, k in (("flop below half", (te.y - te.med < -np.log(2)).values), ("usual", ((te.y - te.med).abs() <= np.log(2)).values), ("hit above 5x", (te.y - te.med > np.log(5)).values))}
g = M[50].feature_importance("gain"); o["top"] = [(X[i], round(float(g[i] / g.sum()), 4)) for i in np.argsort(-g)[:14]]
json.dump(o, open("work/score_topics.json", "w"), indent=1); print(json.dumps(o, indent=1)); print(f"{time.time()-t0:.0f}s")
