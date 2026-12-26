"""Asks a local language model to name each topic from its words and titles. Names only, no numbers come from here."""
import json, os, time, urllib.request
MODEL = "qwen3.5:9b"
def ask(prompt, tokens=1500):
    q = dict(model=MODEL, stream=False, think=False, format="json", options=dict(temperature=0, seed=7, num_predict=tokens, num_ctx=8192), messages=[dict(role="user", content=prompt)])
    r = urllib.request.urlopen(urllib.request.Request(os.environ.get("OLLAMA", "http://127.0.0.1:11434") + "/api/chat", json.dumps(q).encode(), {"Content-Type": "application/json"}), timeout=240)
    return json.loads(json.load(r)["message"]["content"])
if __name__ == "__main__":
    t0 = time.time(); info = json.load(open("work/topics.json"))
    try: out = {int(k): v for k, v in json.load(open("work/topic_names.json")).items()}
    except FileNotFoundError: out = {}
    todo = [i for i in info if i["topic"] not in out]
    for a in range(0, len(todo), 8):
        part = todo[a:a + 8]
        text = "\n".join(f'T{i["topic"]}: words: {", ".join(i["words"])} | titles: {" / ".join(t[:70] for t in i["examples"][:5])}' for i in part)
        p = f"""These are topics found in YouTube posts. For each one give:
label: 1 to 4 plain English words a brand manager would understand, like "Skincare routines" or "Budget phones". Never use a person's or channel's name.
about: up to 12 words on what the posts show.
flag: "kids" if made for small children, "risky" if gambling, sexual, drugs, weapons, violence or conspiracy, else "none".
clear: false if the words do not belong to one subject.
Answer as JSON: {{"topics":[{{"id":"T{part[0]["topic"]}","label":"","about":"","flag":"none","clear":true}}]}}

{text}"""
        try:
            got = {str(r["id"]): r for r in ask(p)["topics"]}
            lost = [i["topic"] for i in part if f'T{i["topic"]}' not in got]
            if lost: print("no name for", lost, flush=True)
            for i in part:
                r = got.get(f'T{i["topic"]}')
                if r: out[i["topic"]] = {k: r[k] for k in ("label", "about", "flag", "clear")}
        except Exception as e: print("batch", a, repr(e)[:200], flush=True)
        json.dump(out, open("work/topic_names.json", "w"), indent=1)
        if a % 40 == 0: print(a, len(out), f"{time.time()-t0:.0f}s", flush=True)
    print("done", len(out), "of", len(info), f"{time.time()-t0:.0f}s")
