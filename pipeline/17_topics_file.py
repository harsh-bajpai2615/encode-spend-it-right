"""Joins topic names with their words for the app."""
import json, re
KEEP = set("Mario Smash Bros Disney Fortnite Roblox Minecraft Pokemon Honda Ford Thailand WhatsApp YouTube Instagram TikTok Spanish English Bollywood Android Halloween Christian Mercedes-Benz Reddit Yu-Gi-Oh! Dragon Ball Zelda Lego Indian India American Tree Dollar Tesla".split())


def tidy(s):
    w = s.strip().split()
    return " ".join([w[0]] + [x.lower() if re.fullmatch(r"[A-Z][a-z]+", x) and x not in KEEP else x for x in w[1:]])


info, names = json.load(open("work/topics.json")), json.load(open("work/topic_names.json"))
out = {}
for i in info:
    n = names.get(str(i["topic"]))
    out[i["topic"]] = dict(label=tidy(n["label"]) if n else " ".join(i["words"][:2]).capitalize(), about=n["about"] if n else "", flag=n["flag"] if n else "none", clear=bool(n["clear"]) if n else True, creators=i["creators"])
json.dump(out, open("app/data/topics.json", "w"), indent=0); print(len(out), "topics,", len(names), "named")
