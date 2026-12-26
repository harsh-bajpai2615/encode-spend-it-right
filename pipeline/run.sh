#!/bin/sh
# run from the top folder of the repository
set -e
mkdir -p data/raw work/tmp app/data
Z=https://zenodo.org/records/4650046/files
for f in df_channels_en.tsv.gz df_timeseries_en.tsv.gz yt_metadata_helper.feather; do
  [ -f data/raw/$f ] || curl -fL -C - -o data/raw/$f "$Z/$f"
done
P=.venv/bin/python
$P pipeline/00_load.py              # channels and weekly counts
$P pipeline/01_pick.py              # which creators, only from data till March 2019
[ -f work/titles.jsonl ] || $P pipeline/02_titles.py    # streams 13.6 GB, keeps only our creators
$P pipeline/03_features.py          # what was known on the day of each post
$P pipeline/09_topics.py            # 300 topics from titles and tags
$P pipeline/10_topic_features.py    # how each topic, and each creator on it, was doing
$P pipeline/11_model_topics.py      # Influencer Intel
$P pipeline/12_trend.py             # Trend Scout
$P pipeline/13_audit.py             # Campaign Auditor
$P pipeline/14_snapshot.py          # freezes four planning days for the app
$P pipeline/15_names.py             # topic names from a local language model
$P pipeline/17_topics_file.py
$P pipeline/16_llm_guess.py         # the language model baseline
(cd app && node test/backtest.js)
