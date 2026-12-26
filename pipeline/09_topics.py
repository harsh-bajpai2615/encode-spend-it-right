"""Learns topics from titles and tags of posts before May 2019, then gives every post its closest topic."""
import json, re, sys, time
import duckdb, joblib, numpy as np, pandas as pd
from sklearn.cluster import MiniBatchKMeans
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer
from sklearn.preprocessing import normalize

TRY = "try" in sys.argv
K = 300
t0 = time.time()
c = duckdb.connect()
c.execute("set memory_limit='6GB'; set threads=6; attach 'work/model.duckdb' as m (read_only); attach 'work/yt.duckdb' as y (read_only)")
c.execute("""create table t as select j->>0 id, j->>1 title, j->>2 tags from (
  select try_cast(column0 as json) j from read_csv('work/titles.jsonl', header=false, sep='\x01', quote='', escape='', columns={'column0':'varchar'}, ignore_errors=true, max_line_size=4000000)) """)
d = c.sql("select p.display_id id, p.channel, p.up, t.title, t.tags, ch.name_cc from m.p p join t on t.id=p.display_id join y.channels ch using(channel) order by p.display_id").df()
print(len(d), f"{time.time()-t0:.0f}s", flush=True)

junk = re.compile(r"https?://\S+|#|\b(official|video|videos|youtube|youtuber|channel|subscribe|new|full|hd|4k|1080p|episode|ep|part|2017|2018|2019|vlog|vlogs|live|stream|best|top|how|what|why|day|my|the|you|your)\b", re.I)
word = re.compile(r"[a-z][a-z']+")
stop = set(ENGLISH_STOP_WORDS) | set("free funny vs old year years make making made work works working high hot good bad big little really just like dont don't it's i'm th st nd rd review reviews ideas idea tutorial tutorials beginners easy simple quick amazing cool awesome crazy epic real life time home vol season latest update today week month january february march april may june july august september october november december ka ki ke hai ko se kya aur quality yt english hindi india american usa uk com www http man men woman women girl girls boy boys guy people person thing things need know want get got going world".split())


def clean(title, tags, name):
    # the creator's own name must not become a topic
    own = set(word.findall(name.lower())) if isinstance(name, str) else set()
    parts = [title] + (tags or "").split(",")
    return "|".join(" ".join(w for w in word.findall(junk.sub(" ", p.lower())) if w not in own) for p in parts)


def terms(text):
    parts = [[w for w in p.split() if w not in stop] for p in text.split("|")]
    out = parts[0] * 2
    for p in parts:
        out += p + [f"{a} {b}" for a, b in zip(p, p[1:]) if a != b]
    return out


d["text"] = [clean(*r) for r in zip(d.title, d.tags, d.name_cc)]
train = d[(d.up < "2019-05-01") & (d.text.str.len() > 15)]
# at most 40 posts of one creator, so that big uploaders do not define the topics
fit = train.sample(frac=1, random_state=3).groupby("channel").head(40)
fit = fit.sample(min(len(fit), 60000 if TRY else 350000), random_state=3)
v = TfidfVectorizer(analyzer=terms, min_df=60 if not TRY else 15, max_df=0.08, max_features=60000, sublinear_tf=True, dtype=np.float32)
A = v.fit_transform(fit.text)
keep = np.asarray((A > 0).sum(0)).ravel()
svd = TruncatedSVD(120, random_state=3, n_iter=4).fit(A)
Z = normalize(svd.transform(A)).astype(np.float32)
km = MiniBatchKMeans(K, random_state=3, batch_size=8192, n_init=3, max_iter=60).fit(Z)
C = normalize(km.cluster_centers_)
print("fitted", A.shape, f"{time.time()-t0:.0f}s", flush=True)

topic, sim = np.zeros(len(d), np.int16), np.zeros(len(d), np.float32)
for i in range(0, len(d), 200000):
    S = normalize(svd.transform(v.transform(d.text[i:i + 200000]))) @ C.T
    topic[i:i + 200000], sim[i:i + 200000] = S.argmax(1), S.max(1)
d["topic"], d["sim"] = topic, sim
names = np.array(v.get_feature_names_out())
g = (km.labels_[:, None] == np.arange(K)).astype(np.float32)
M = np.asarray((A.T @ g).T) / g.sum(0)[:, None]
lift = M * np.log((M + 1e-5) / (M.mean(0) + 1e-5))
info = []
for k in range(K):
    q = d[(d.topic == k) & (d.sim > .45)]
    ex = q.sort_values("sim", ascending=False).drop_duplicates("channel").title.head(6).tolist()
    info.append(dict(topic=k, posts=len(q), creators=int(q.channel.nunique()), words=names[lift[k].argsort()[::-1][:10]].tolist(), examples=ex))
s = "_try" if TRY else ""
json.dump(info, open(f"work/topics{s}.json", "w"), indent=1)
d[["id", "channel", "up", "topic", "sim"]].to_parquet(f"work/post_topic{s}.parquet")
joblib.dump((v, svd, C), f"work/topic_model{s}.joblib")
print("share with a clear topic", round(float((sim > .45).mean()), 3), f"{time.time()-t0:.0f}s")
for i in sorted(info, key=lambda i: -i["posts"])[:: 1 if K < 60 else 5]:
    print(i["topic"], i["posts"], i["creators"], ", ".join(i["words"][:7]))
