"""Streams YouNiverse's 13.6 GB metadata file from Zenodo and keeps titles and tags of the picked channels only."""
import json
import re
import subprocess
import sys
import time
import zlib

URL = "https://zenodo.org/records/4650046/files/yt_metadata_en.jsonl.gz"
SIZE = 13636127630
keep = {l.strip().encode() for l in open("work/channels.txt")}
rx = re.compile(rb'"channel_id": "([^"]+)"')
limit = int(sys.argv[1]) if len(sys.argv) > 1 else SIZE


def chunks():
    at, fails = 0, 0
    while at < limit:
        got = at
        p = subprocess.Popen(["curl", "-sfL", "--speed-limit", "1000", "--speed-time", "60", "-r", f"{at}-", URL], stdout=subprocess.PIPE)
        while at < limit and (b := p.stdout.read(1 << 20)):
            at += len(b)
            yield at, b
        p.kill()
        if at < limit:
            fails = 0 if at > got else fails + 1
            print("retry", fails, at, "curl exit", p.wait(), flush=True)
            if fails > 8:
                raise SystemExit("gave up")
            time.sleep(10 * (fails + 1))


seen = kept = 0
start = said = time.time()
gz, tail = zlib.decompressobj(31), b""
with open("work/titles.jsonl" if limit == SIZE else "work/titles_try.jsonl", "w") as out:
    for at, b in chunks():
        data = b""
        while b:
            data += gz.decompress(b)
            b = gz.unused_data
            if gz.eof:
                gz = zlib.decompressobj(31)
        lines = (tail + data).split(b"\n")
        tail = lines.pop()
        for line in lines:
            seen += 1
            m = rx.search(line)
            if m and m[1] in keep:
                d = json.loads(line)
                if d["upload_date"] >= "2018":
                    kept += 1
                    out.write(json.dumps([d["display_id"], d["title"], d["tags"][:300], d["crawl_date"][:10]]) + "\n")
        if time.time() - said > 60:
            said = time.time()
            print(f"{at / SIZE:.1%} seen {seen:,} kept {kept:,} {at / 1e6 / (said - start):.1f} MB/s", flush=True)
print("done", seen, kept, f"{time.time() - start:.0f}s")
