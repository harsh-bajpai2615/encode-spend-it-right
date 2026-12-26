# Spend it right

A co-pilot that turns one sentence, like "We are launching a sunscreen for college students and we have ₹10 lakh", into a spending plan for creators. The manager can question it, change it and approve it, and then check it against what really happened

Made by team Vagabonds for EnCode 2027, IIT Guwahati, on the problem statement by Live2.ai

**Live app:** https://spend.ramyaventures.in

**Report:** [docs/report.pdf](docs/report.pdf), 4 pages

## What it does

- Reads the goal in plain words, without forms or filters, and gives a plan straight away
- Predicts a low, likely and high number of views for each creator on each topic, from a model that we trained on real posts
- Says who to back, how many posts, what each one costs and what to expect in total
- Shows where its own checks disagreed, what it gave up and what would prove it wrong
- Changes the plan when you say "Cut the budget to ₹6,00,000", and answers "Why not creator 7605 ?"
- Asks a question only when the answer would change at least 40% of the creators

The app treats 1 July 2019 as today. So after you approve a plan, one button shows what those creators' next posts really got

## Results on later posts

The models learnt from posts till March 2019, all choices were made on April, and May to July is the test

| One post, 4,26,065 later posts | Typical error | Within 2 times |
|---|---|---|
| Our model | 1.78 times | 57.1% |
| Creator's own recent median | 1.88 times | 53.7% |

| Same 392 later posts | Typical error | Within 2 times |
|---|---|---|
| Our model | 1.72 times | 57.9% |
| Creator's own recent median | 1.85 times | 55.4% |
| Language model guessing from the same facts (qwen3.5 9B) | 2.34 times | 43.1% |

| 847 campaigns of ₹10,00,000, same assumed fees | Result |
|---|---|
| Against the most followed creators | 3.71 times the views, better in 96% |
| Against picking by the creator's own average | 1.08 times the views, better in 61% |
| Real views against what we had said | 90%, and it is 56% if you trust own averages |
| Campaigns that landed inside their 80% range | 81% |
| Posts that landed inside their 80% range | 79.7% |

- **Trend Scout:** out of the 20 topics it called to grow most, 66% did. Out of the 20 that grew most in the last month, only 26% grew again
- **Campaign Auditor:** it leaves 93% of creators alone. When we added fake followers to 300 clean creators, it noticed 51% of them at 25% more followers, and 88% at 300% more

## Where it fails

- It cannot see a hit coming. When a post got more than 5 times the usual views, our likely number was 8 times too low
- Against own averages the gain in views is small. The bigger gain is that the promise is honest
- The trend and audit checks do not add views in our test. They protect the manager from fading topics and doubtful numbers, and we show them for that reason
- View counts were collected in October and November 2019, some months after the posts, so they are final counts. The recent average of a creator uses only posts that were at least 30 days old on the planning day, but the counts themselves are from later
- A campaign can be tested only on creators who posted on the topic three times afterwards, and those were their normal posts and not paid ones
- After the first test run we added three rules to the planner (recent posts on the topic, a cap on wild ranges, and at most 60% of the money on one topic). We chose their values on April, but by then we had already seen the test months
- The fees are simulated with one formula, 40 x followers^0.6. "Viewers in India" is guessed from words in titles and tags, because the data has no country

## Run the app

Node 22 or newer, nothing to install

```
cd app
node server.js            # http://localhost:4319
```

It looks for a language model at `LLM_URL` (any OpenAI-style endpoint, by default Ollama on the same computer with `qwen3.5:9b`). `LLM_MODEL` and `LLM_KEY` change it. Without a model the app still works, with simple rules reading the message (`LLM_OFF=1`)

```
node --test test/app.test.js     # checks of the planner and the conversation
node test/backtest.js            # the 847 campaigns, about a minute and a half
```

## Reproduce the models

Python 3.13, about 20 GB of free disk, and a few hours, mostly for one download

```
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
sh pipeline/run.sh
```

`pipeline/run.sh` downloads the data, trains everything and writes the files in `app/data`. The scores land in `work/`, and ours are in `results/`. `pipeline/first_try` has our first model without topics, kept for honesty

## Data

YouNiverse, by Manoel Horta Ribeiro and Robert West, https://zenodo.org/records/4650046, licence CC BY 4.0. We took 11 categories, up to 1,500 creators in each, between 10,000 and 20 lakh followers, picked only from what was known by March 2019. Creators appear as numbers here, and no name or channel link is in this repository

The design is in [docs/design.md](docs/design.md). The font is Anek Latin by Ek Type, under the Open Font Licence. AI tools helped us to write the code and the text
