"""Baseline the brief asks for: a language model guesses views from the same information our model gets."""
import importlib, json, sys, time
import duckdb, lightgbm as lgb, numpy as np, pandas as pd
sys.path.insert(0, "pipeline"); ask = importlib.import_module("15_names").ask
t0 = time.time(); names = json.load(open("work/topic_names.json"))
c = duckdb.connect("work/topic.duckdb", read_only=True)
d = c.sql("select * from ff where up>=timestamp '2019-05-01' and topic is not null order by md5(display_id||'guess') limit 400").df()
M = lgb.Booster(model_file="work/t50.txt")
cats = sorted(x[0] for x in c.execute("select distinct cat from ff").fetchall())
z = d.copy(); z["cat"] = pd.Categorical(z.cat, categories=cats)
for k in ("subs", "sub4", "view4", "videos"): z["l_" + k] = np.sign(z[k]) * np.log1p(z[k].abs())
z["l_dur"] = np.log1p(z.dur); z["dur_gap"] = z.l_dur - np.log1p(z.dur_past); z["vps"] = z.med - z.l_subs
d["model"] = M.predict(z[M.feature_name()]); d["llm"] = np.nan
e = lambda v: int(round(np.expm1(v)))
for a in range(0, len(d), 8):
    rows = []
    for i, r in d.iloc[a:a + 8].iterrows():
        rows.append(f'P{i}: category {r["cat"]}; topic {names.get(str(int(r.topic)), {}).get("label", "?")}; followers {int(r.subs)}, change in 4 weeks {0 if pd.isna(r.sub4) else int(r.sub4)}; last 8 months: {int(r.n_past)} posts, median views {e(r.med)}, best {e(r.best)}, worst {e(r.worst)}, average {e(r.lavg)}; last 3 months median {e(r.med60) if r.med60==r.med60 else "unknown"}; posts in last month {int(r.posts30)}; on this topic before: {int(r.tn)} posts, {np.exp(r.tlift):.2f} times the usual views; this post {int(r.dur)} seconds, usual {int(r.dur_past)}')
    try:
        for g in ask('Guess how many views each YouTube post will have about four months after upload. Use only the information given. Answer as JSON {"guesses":[{"id":"P0","views":0}]}\n\n' + "\n".join(rows), 600)["guesses"]:
            i = int(str(g["id"]).lstrip("P")) if str(g["id"]).startswith("P") else -1
            if i in range(a, a + 8) and float(g["views"]) >= 0: d.loc[i, "llm"] = np.log1p(float(g["views"]))
    except Exception as x: print(a, repr(x)[:160], flush=True)
    if a % 80 == 0: print(a, int(d.llm.notna().sum()), f"{time.time()-t0:.0f}s", flush=True)
q = d.dropna(subset=["llm"]); f = lambda p: dict(mae_log=round(float((q.y - p).abs().mean()), 3), typical_times_off=round(float(np.exp((q.y - p).abs().median())), 2), within2x=round(float(((q.y - p).abs() < np.log(2)).mean()), 3))
rng = np.random.default_rng(3); gap = ((q.y - q.llm).abs() - (q.y - q.model).abs()).values; b = [rng.choice(gap, len(gap)).mean() for _ in range(4000)]
o = dict(posts=len(q), llm="qwen3.5:9b, run on our own PC, temperature 0", model=f(q.model), llm_guess=f(q.llm), own_median=f(q.med), llm_worse_by=[round(float(v), 3) for v in np.quantile(b, [.025, .5, .975])])
json.dump(o, open("work/score_llm.json", "w"), indent=1); print(json.dumps(o, indent=1))
