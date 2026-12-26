# System design

One manager talks to one co-pilot. Behind it there are three agents, one planner and one language model, and each of them has one job

```
goal in plain words
   |
language model      reads the message, gives topics, audience and changes as JSON
   |
rules               check it: the budget must be an amount the manager typed, topics and creators must exist
   |
Trend Scout         out of the topics that fit, keeps those expected to do well in the next four weeks
   |
Influencer Intel    low, likely and high views for one post of each creator on each topic
   |
Campaign Auditor    holds back creators whose numbers need a check, and content a brand may not want
   |
planner             buys the post that adds the most views for each rupee, till the budget is over
   |
plan, reasons, what was given up, what would prove it wrong
```

## What each part uses

| Part | Method | Where |
|---|---|---|
| Topics | TF-IDF on titles and tags, SVD, then 300 k-means clusters, learnt on posts before May 2019 | `pipeline/09_topics.py` |
| Influencer Intel | LightGBM quantile models (10, 50, 90) and a Tweedie model for average views, 31 features | `pipeline/11_model_topics.py` |
| Trend Scout | LightGBM on weekly topic shares, 4 weeks ahead | `pipeline/12_trend.py` |
| Campaign Auditor | six signs compared with creators of the same size, and an isolation forest for the whole picture | `pipeline/13_audit.py` |
| Planner | greedy choice under the budget, at most 25% on one creator and three posts each | `app/lib/planner.js` |
| Language | any OpenAI-style endpoint, we use qwen3.5 9B on our own PC | `app/lib/llm.js` |

## When the agents disagree

- If the prediction likes a creator but two signs look wrong, or one sign and the whole picture, the audit wins. The creator is held back, the manager is told why and what it cost, and can still add them
- If only one sign looks wrong, the creator gets one test post, and we count only the likely views
- If a topic is losing pace but the creator does well on it against their own usual, the creator stays and the manager is told
- The audit never says that a creator cheated. It only says what to check

## How we stop the language model from inventing numbers

- It reads the message and returns ids and words. A budget is accepted only if the manager typed that amount
- When it writes a sentence it has to write `{likely_views}` and not a figure. The code fills the slot. A sentence with any digit, or a word like "double" or "ten", is thrown away and a fixed sentence is used
- If the model is slow or down, simple rules read the message, so the app keeps working

## Asking only when it matters

After every plan the planner runs again for each open question, like viewers in India or small creators only. It asks only if at least 40% of the creators would change

## Data in the app

`app/data` has one file for each planning day with what was known on that day, and a separate file with what happened later. The planner never opens the second one. Only the "See what really happened" button does
