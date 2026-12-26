import { makePlan, influence, whyNot } from './planner.js';
import { askJson } from './llm.js';
import { rupees, count, name, names, amounts, creatorIds, fill, put } from './words.js';

const pct = v => `${Math.abs(Math.round(v * 100))}%`;
const START = { product: '', audience: '', topics: [], budget: 0, goal: 'views', india: 0, exclude: [], force: [], postsFor: {} };

export function book(snap, names, test) {
  const t = new Map(snap.topics.map(x => [x.id, { ...x, ...names[x.id] }]));
  // how much more often than by chance the same creators post on both topics
  const one = new Map(), two = new Map(), key = (a, c) => a < c ? `${a}-${c}` : `${c}-${a}`;
  for (const c of snap.creators) for (const [i, x] of c.topics.entries()) { one.set(x[0], (one.get(x[0]) ?? 0) + 1); for (const y of c.topics.slice(i + 1)) two.set(key(x[0], y[0]), (two.get(key(x[0], y[0])) ?? 0) + 1); }
  const together = (a, c) => (two.get(key(a, c)) ?? 0) * snap.creators.length / ((one.get(a) ?? 1) * (one.get(c) ?? 1));
  return { snap, test, together, topics: t, clear: [...t.values()].filter(x => x.label && x.clear !== false && x.flag !== 'risky' && !/^mixed/i.test(x.label) && x.posts >= 30) };
}

const SYSTEM = b => `You read messages from a brand manager who is planning a campaign with YouTube creators, and turn them into JSON. You never give numbers of your own.
Topics that creators post about:
${[...new Set(b.clear.map(t => t.label))].join('; ')}

JSON keys, leave out what the message does not say:
kind: "goal" for a new campaign, "change" for a change to the plan, "why" for a question, "other" if it is not about the campaign
product: what is being sold, a few words
audience: who it is for, a few words
close: up to 4 topics from the list, copied exactly, where people already talk about this kind of product or use it
near: up to 4 other topics from the list, copied exactly, that this audience watches a lot and where the product could naturally be shown. Leave out anything you would have to explain
drop: topics from the list that the manager does not want
budget: rupees as a plain number, only if the manager gave it
goal: "views" or "engagement"
india: true if the manager wants viewers in India, false if they say it does not matter
size: "small", "large" or "any" if the manager says which creators they prefer
remove: creator numbers the manager does not want
add: creator numbers the manager insists on
ask: for a question about the plan, one of "why_not", "why", "range", "trust", "trend", "price", "general"`;

const COMMON = new Set('the and for with who have has our new are was want wants reach need budget launch launching brand people product plan campaign lakh lakhs crore rupees creators creator please this that from into will can make spend about money their they them you your video videos news game mobile content best top all young'.split(' '));
const words = s => new Set((s.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter(w => !COMMON.has(w)).map(w => w.replace(/(ing|es|s)$/, '')));

// plain reading of the message, used alone when no language model answers, and as a check on it when one does
function plainRead(b, text, brief) {
  const w = words(text), ids = creatorIds(text), r = {}, low = text.toLowerCase();
  const near = b.clear.map(t => { const own = words(t.label), more = words(t.about ?? ''); return { id: t.id, hit: [...w].reduce((h, x) => h + (own.has(x) ? 3 : more.has(x) ? 1 : 0), 0) }; }).filter(x => x.hit).sort((a, c) => c.hit - a.hit);
  r.kind = brief.topics.length ? (/\bwhy\b|\?$/.test(low.trim()) ? 'why' : 'change') : 'goal';
  if (r.kind === 'goal') { r.close = near.slice(0, 4).map(x => x.id); r.product = text.slice(0, 80); }
  if (/why not/.test(low)) r.ask = 'why_not'; else if (r.kind === 'why') r.ask = /fee|price|cost/.test(low) ? 'price' : /trust|suspicious|fake|check/.test(low) ? 'trust' : /trend|topic|grow/.test(low) ? 'trend' : /sure|range|wrong|risk/.test(low) ? 'range' : ids.length ? 'why' : 'general';
  if (r.kind === 'change') { if (/remove|drop|without|don'?t want|not use/.test(low)) r.remove = ids; else if (/add|include|bring|want|use/.test(low)) r.add = ids; if (/small|rising|new creators/.test(low)) r.size = 'small'; else if (/any size/.test(low)) r.size = 'any'; if (/engage|comment|like/.test(low)) r.goal = 'engagement'; if (/india/.test(low)) r.india = !/not|any/.test(low); else if (/from anywhere/.test(low)) r.india = false; }
  return r;
}

const list = (v, ok) => Array.isArray(v) ? [...new Set(v.map(Number))].filter(ok) : [];

export async function read(b, text, brief) {
  const plain = plainRead(b, text, brief), typed = amounts(text), ids = creatorIds(text);
  let r = plain, by = 'rules';
  // short and obvious requests do not need a language model, so they are answered at once
  const clear = brief.topics.length && text.length < 90 && ((ids.length && /why|remove|drop|leave out|add|include|bring/i.test(text)) || (typed.length === 1 && /budget|cut|spend|reduce|increase|raise|only/i.test(text)) || /^how sure|^viewers|creators of any size|^i prefer small|fees come from/i.test(text));
  if (!clear) try {
    const now = brief.topics.length ? `Current campaign: ${brief.product} for ${brief.audience || 'anyone'}, topics ${brief.topics.map(t => b.topics.get(t.id)?.label).join('; ')}.` : 'There is no campaign yet.';
    const m = await askJson(SYSTEM(b), `${now}\nMessage: ${text.slice(0, 600)}`);
    if (['goal', 'change', 'why', 'other'].includes(m.kind)) { r = m; by = 'model'; }
  } catch { /* the plain reading stays */ }
  // names go back to ids. Two clusters can share a name, then both count
  if (by === 'model') for (const k of ['close', 'near', 'drop']) r[k] = (Array.isArray(r[k]) ? r[k] : []).flatMap(x => b.clear.filter(t => t.label.toLowerCase() === String(x).trim().toLowerCase()).map(t => t.id));
  // a condition counts only when the manager's own words mention it
  if (by === 'model') { if (!/indi|desi|hindi|bharat|mumbai|delhi|bengaluru|country/i.test(text)) delete r.india; if (!/engag|like|comment|interact|react|view|reach/i.test(text)) delete r.goal; if (!/small|big|large|size|micro|nano|rising|famous|follower|popular/i.test(text)) delete r.size; }
  const topic = i => b.clear.some(t => t.id === i), known = i => ids.includes(i) && b.snap.creators.some(c => c.id === i);
  const out = { by, kind: r.kind, ask: r.ask, product: by === 'model' && typeof r.product === 'string' ? r.product.slice(0, 90) : '', audience: typeof r.audience === 'string' ? r.audience.slice(0, 90) : '',
    close: list(r.close, topic), near: list(r.near, topic), drop: list(r.drop, topic), remove: list(r.remove, known), add: list(r.add, known), goal: ['views', 'engagement'].includes(r.goal) ? r.goal : undefined,
    india: typeof r.india === 'boolean' ? r.india : undefined, size: ['small', 'large', 'any'].includes(r.size) ? r.size : undefined, ids: ids.filter(known), unknown: ids.filter(i => !known(i)) };
  // the budget is always a figure the manager typed
  out.budget = typed.length ? (typed.includes(Number(r.budget)) ? Number(r.budget) : typed.at(-1)) : undefined;
  if (out.kind === 'goal' && !out.close.length && !out.near.length) out.close = plain.close ?? [];
  if (/why not/i.test(text) && out.ids.length) { out.kind = 'why'; out.ask = 'why_not'; }
  // with a plan on the table, a message is a change unless it names a product and an amount
  if (out.kind === 'goal' && brief.topics.length && !(typed.length && out.product)) out.kind = 'change';
  if (out.kind === 'other' && brief.topics.length && /\?/.test(text)) { out.kind = 'why'; out.ask = 'general'; }
  if (out.kind === 'other' && (out.budget || out.ids.length)) out.kind = 'change';
  return out;
}

// Trend Scout: out of the topics that fit, lean to the ones expected to do well in the next four weeks
export function scout(b, fit) {
  const seen = fit.map(f => ({ ...f, t: b.topics.get(f.id) })).filter(f => f.t);
  const rank = [...seen].sort((x, y) => y.w * Math.exp(y.t.lift + y.t.grow) - x.w * Math.exp(x.t.lift + x.t.grow));
  // at least three topics stay. After that, a topic goes when it is losing pace or doing clearly worse than the best one
  const pull = f => f.t.lift + f.t.grow, top = Math.max(...rank.slice(0, 3).map(pull));
  const keep = rank.filter((f, i) => i < 3 || (i < 5 && f.t.grow > -0.08 && pull(f) > top - 0.3)), out = rank.filter(f => !keep.includes(f));
  return { keep: keep.map(({ id, w }) => ({ id, w })), out: out.map(f => f.id) };
}

// the model proposes topics, the data confirms them: each one must share creators with the main group
export function group(b, close, near) {
  if (close.length + near.length < 3) return { close, near };
  const all = [...close, ...near], sum = i => all.reduce((s, j) => s + (i === j ? 0 : Math.min(b.together(i, j), 8)), 0) + (close.indexOf(i) === 0 ? 6 : 0);
  const kept = [[...close].sort((x, y) => sum(y) - sum(x))[0] ?? all[0]];
  for (let grew = true; grew;) { grew = false; for (const i of all) if (!kept.includes(i) && kept.slice(0, 3).some(k => b.together(i, k) >= 1.8 || b.topics.get(i).label === b.topics.get(k).label)) { kept.push(i); grew = true; } }
  for (const i of [...close].sort((x, y) => b.together(y, kept[0]) - b.together(x, kept[0]))) if (kept.length < 3 && !kept.includes(i) && b.together(i, kept[0]) >= 1.1) kept.push(i);
  return { close: close.filter(i => kept.includes(i)), near: near.filter(i => kept.includes(i)), odd: all.filter(i => !kept.includes(i)) };
}

export function apply(b, brief, r) {
  let n = { ...START, ...structuredClone(brief) };
  if (r.kind === 'goal') {
    r = { ...r, ...group(b, r.close, r.near) };
    n = { ...structuredClone(START), product: r.product, audience: r.audience, budget: r.budget ?? 0, goal: r.goal ?? 'views' };
    n.fit = [...r.close.map(id => ({ id, w: 1 })), ...r.near.filter(i => !r.close.includes(i)).map(id => ({ id, w: 0.75 }))];
  } else {
    const more = [...r.close, ...r.near].filter(i => !(n.fit ?? []).some(f => f.id === i));
    if (r.kind === 'change' && more.length) n.fit = [...(n.fit ?? []), ...more.map(id => ({ id, w: 1 }))];
    if (r.budget && r.kind === 'change') n.budget = r.budget;
    if (r.goal) n.goal = r.goal;
  }
  if (r.drop.length) n.fit = (n.fit ?? []).filter(f => !r.drop.includes(f.id));
  if (r.india !== undefined) { n.india = r.india ? 0.3 : 0; n.indiaSaid = true; }
  if (r.size) { n.maxSubs = r.size === 'small' ? 100000 : undefined; n.minSubs = r.size === 'large' ? 250000 : undefined; n.sizeSaid = true; }
  if (r.kind !== 'why') {
    n.exclude = [...new Set([...n.exclude, ...r.remove])].filter(i => !r.add.includes(i));
    n.force = [...new Set([...n.force, ...r.add])].filter(i => !r.remove.includes(i));
  }
  n.kids = (n.fit ?? []).some(f => f.w === 1 && b.topics.get(f.id).flag === 'kids');
  const s = scout(b, n.fit ?? []);
  n.topics = s.keep; n.topicsBeforeTrend = n.fit ?? []; n.left = s.out;
  return n;
}

const STOP = { gamble: 'their views swing too much, so a normal post may bring very little for the fee', you_removed: 'you asked me to leave them out', numbers_to_check: 'their numbers need a check first', brand_risk: 'too many posts on subjects a brand may not want next to it', kids_content: 'most posts are made for small children', few_indian_posts: 'few of their posts look Indian', too_big: 'they are bigger than the size you asked for', too_small: 'they are smaller than the size you asked for', too_expensive: 'one post would take more than a quarter of the budget', topic_full: 'I keep at most 60% of the money on one topic, and theirs is already full', less_for_the_money: 'the others bring more for each rupee', other_topics: 'they have hardly posted on these topics' };
const SIGN = { few_views: 'very few views for their followers', followers_without_views: 'followers grew without the views growing', few_reactions: 'very few likes and dislikes for the views', too_many_reactions: 'unusually many likes for the views', follower_jump: 'followers jumped in one quiet week', losing_followers: 'they are losing followers', short_history: 'not enough weekly history to check' };

export function explain(b, p) {
  const c = p.creator, t = b.topics.get(p.topic), up = Math.exp(p.lift);
  const why = p.made >= 4 && up >= 1.15 ? `Posts on ${t.label} get ${up.toFixed(1)} times this creator's usual views, over ${p.made} posts`
    : up <= 0.85 && p.made >= 4 ? `Posts on ${t.label} do a little worse than their usual, but still bring enough for the fee`
      : `${p.made} posts on ${t.label} in eight months, which do about as well as the rest of their posts`;
  const doubt = p.watch ? `One thing to check: ${c.why.map(k => SIGN[k]).join(', ') || 'their numbers look unusual as a whole'}. So I kept it to a single post`
    : p.made < 6 ? `I am less sure here, because there are only ${p.made} posts on this topic` : p.hi / Math.max(p.lo, 1) > 25 ? 'Their views swing a lot from post to post' : '';
  return { why, doubt };
}

export function view(b, brief) {
  const inf = influence(b.snap, brief), plan = inf.full, T = i => b.topics.get(i);
  const row = p => ({ id: p.id, topic: T(p.topic).label, posts: p.posts, limit: p.limit, price: p.price, cost: p.cost, lo: p.lo, mid: p.mid, hi: p.hi, exp: p.exp, usual: p.creator.usual, subs: p.creator.subs, up: p.creator.up, cat: p.creator.cat, trust: p.creator.trust, india: p.creator.india, forced: p.forced, ...explain(b, p) });
  const gone = plan.stopped.filter(o => o.stop[0] === 'numbers_to_check').slice(0, 6);
  // a disagreement is shown only if the plan without the audit would really have backed them
  const all = b.snap.creators, better = inf.audit.removed.map(i => plan.stopped.find(o => o.id === i)).filter(o => o?.stop[0] === 'numbers_to_check').sort((x, y) => y.exp - x.exp);
  const talk = [], floor = Math.min(...plan.picks.map(p => p.value));
  for (const [i, o] of better.slice(0, 2).entries()) talk.push({ id: o.id, text: i ? `The same happened with ${name(o.id)}: ${count(o.exp)} views on average for ${rupees(o.price)}, but ${o.creator.why.map(k => SIGN[k]).join(' and ') || 'numbers that look unusual as a whole'}` : `The prediction liked ${name(o.id)}: ${rupees(o.price)} a post for most likely ${count(o.mid)} views, and ${count(o.exp)} on average because a few posts go very far. The audit found ${o.creator.why.map(k => SIGN[k]).join(' and ') || 'numbers that look unusual as a whole'}. I went with the audit, because a wrong number here means money spent on nobody. Ask them for their own analytics, and if it looks fine I can bring them back` });
  for (const p of plan.picks.filter(p => p.watch).slice(0, 2)) talk.push({ id: p.id, text: `${name(p.id)} is worth a try but has one odd sign, so it gets one post and I count only the middle of the prediction` });
  const fading = plan.picks.filter(p => T(p.topic).grow < -0.08 && p.lift > 0.1)[0];
  if (fading) talk.push({ id: fading.id, text: `${T(fading.topic).label} is likely to lose about ${pct(1 - Math.exp(T(fading.topic).grow))} of its share of new posts in the next four weeks, but ${name(fading.id)} does well on it even against their own usual, so I kept them` });
  const heavy = [...plan.picks].sort((x, y) => y.exp * y.posts - x.exp * x.posts)[0];
  const wrong = [];
  if (heavy) wrong.push(`${name(heavy.id)} carries ${pct(heavy.exp * heavy.posts / plan.total.expected)} of the expected views. ${heavy.posts > 1 ? `If their first post stays under ${count(heavy.lo)}, stop there and move the rest of their money` : `Post them first, and if they stay under ${count(heavy.lo)}, ask me to plan the rest again`}`);
  wrong.push(`If all posts together are under ${count(plan.total.low)} views after a month, the plan has failed. I expect that about one time in ten`);
  if (plan.picks.some(p => T(p.topic).grow < -0.03)) wrong.push('Post the topics that are losing pace first, the forecast is only for four weeks');
  return {
    day: b.snap.day, brief, total: plan.total, spent: plan.spent, left: plan.left, considered: plan.considered,
    picks: plan.picks.map(row), topics: brief.topics.filter((t, i, a) => a.findIndex(x => T(x.id).label === T(t.id).label) === i).map(t => ({ id: t.id, label: T(t.id).label, about: T(t.id).about, grow: Math.exp(T(t.id).grow) - 1, lift: Math.exp(T(t.id).lift) - 1, posts: T(t.id).posts })),
    leftTopics: (brief.left ?? []).map(i => ({ id: i, label: T(i).label, grow: Math.exp(T(i).grow) - 1, lift: Math.exp(T(i).lift) - 1 })),
    givenUp: [...plan.next.slice(0, 3).map(o => ({ id: o.id, topic: T(o.topic).label, exp: o.exp, price: o.price, why: `${count(o.mid)} likely views for ${rupees(o.price)}, ${o.price > 0.25 * brief.budget ? 'but one post would take more than a quarter of the budget' : o.full ? 'but I keep at most 60% of the money on one topic' : o.value >= floor ? 'a fair price, but the money ran out before a full post' : 'less for each rupee than the ones I took'}` })), ...gone.filter(o => !better.slice(0, 2).includes(o)).slice(0, 1).map(o => ({ id: o.id, topic: T(o.topic).label, exp: o.exp, price: o.price, why: STOP.numbers_to_check }))],
    talk, wrong, agents: { trend: { changed: inf.trend.removed.length, dropped: brief.left?.length ?? 0 }, intel: { changed: inf.intel.removed.length, simple: inf.intel.expected }, audit: { changed: inf.audit.removed.length, stopped: plan.stopped.filter(o => o.stop.includes('numbers_to_check')).length } }, question: question(b, brief, plan), pool: all.length };
}

// ask only when the answer would really change the plan
export function question(b, brief, plan) {
  const ids = new Set(plan.picks.map(p => p.id)), tries = [];
  const diff = x => { const q = makePlan(b.snap, { ...brief, ...x }); return q.picks.length < 2 ? null : { moved: q.picks.filter(p => !ids.has(p.id)).length, of: q.picks.length }; };
  if (!brief.indiaSaid) { const d = diff({ india: 0.3 }); if (d) tries.push({ ...d, ask: 'Should most of the viewers be in India ?', yes: 'Yes, mostly India', no: 'It does not matter', yesSay: 'Viewers should be in India', noSay: 'Viewers can be from anywhere' }); }
  if (!brief.sizeSaid) { const d = diff({ maxSubs: 100000 }); if (d) tries.push({ ...d, ask: 'Would you rather back small creators under 1 lakh followers ?', yes: 'Yes, small ones', no: 'Any size is fine', yesSay: 'I prefer small creators', noSay: 'Creators of any size are fine' }); }
  const best = tries.filter(t => t.moved / t.of >= 0.4)[0];
  return best ? { ...best, note: `${best.moved} of ${best.of} creators would change` } : null;
}

function compare(a, z) {
  if (!a) return null;
  const x = new Set(a.picks.map(p => p.id)), y = new Set(z.picks.map(p => p.id));
  return { out: [...x].filter(i => !y.has(i)), in: [...y].filter(i => !x.has(i)), spent: z.spent - a.spent, views: z.total.mid - a.total.mid, before: a.total.mid };
}

const STYLE = 'You are the planning colleague of a brand manager. Write one or two short, plain sentences in the first person, no greeting, no bullet points. You must not write any figure or number word. Where a figure or a name belongs, write its slot in curly brackets, exactly as given. Use only what the slots say. Answer as JSON {"say":""}.';
async function phrase(facts, task, backup) {
  try {
    const m = await askJson(STYLE, `${task}\nSlots:\n${Object.entries(facts).map(([k, v]) => `{${k}} = ${v}`).join('\n')}`, { tokens: 220, wait: 15000 });
    const t = fill(m.say, facts); if (t) return { text: t, by: 'model' };
  } catch { /* the backup sentence is used */ }
  return { text: put(backup, facts), by: 'rules' };
}

export async function turn(b, before, text) {
  const brief0 = { ...START, ...(before ?? {}) }, had = brief0.topics.length > 0, r = await read(b, text, brief0);
  if (r.kind === 'other' || (!had && r.kind !== 'goal')) return { brief: had ? brief0 : null, plan: had ? view(b, brief0) : null, reply: had ? 'I can only help with this campaign. Ask me why a creator is in or out, or change the budget, the topics or the creators' : 'Tell me what you are launching, who it is for and how much you can spend, in one or two sentences', by: 'rules' };
  if (r.kind === 'why') {
    const p = view(b, brief0), id = r.ids[0];
    if (r.unknown.length && !id) return { brief: brief0, plan: p, reply: `I do not have a creator with the number ${r.unknown[0]}`, by: 'rules' };
    if (id) {
      const w = whyNot(b.snap, brief0, id);
      if (w.inPlan) { const e = explain(b, w.pick), q = p.picks.find(x => x.id === id); return { brief: brief0, plan: p, focus: id, reply: `${name(id)} is in the plan. ${e.why}. ${e.doubt ? e.doubt + '. ' : ''}One post costs ${rupees(q.price)} and should get between ${count(q.lo)} and ${count(q.hi)} views, most likely about ${count(q.mid)}`, by: 'rules' }; }
      if (w.reason === 'other_topics') return { brief: brief0, plan: p, focus: id, reply: `${name(id)} is not in the plan because ${STOP.other_topics}. They mostly post about ${w.creator.topics.slice(0, 2).map(t => b.topics.get(t[0]).label).join(' and ')}`, by: 'rules' };
      const sign = w.creator.why.map(k => SIGN[k]).join(' and ') || 'their numbers look unusual as a whole', o = w.option;
      const tie = w.reason === 'less_for_the_money' && w.change > -0.03 * p.total.expected;
      const leave = w.moved.length ? `, and ${names(w.moved)} would leave the plan` : '';
      const effect = o.price > brief0.budget ? '' : tie ? ` Adding them would change the average result by only ${count(Math.abs(w.change))} views${leave}, so it is your call` : ` Adding them would mean ${count(Math.abs(w.change))} ${w.change < 0 ? 'fewer' : 'more'} views on average${leave}`;
      const reply = `${name(id)} is out because ${tie ? 'it was nearly a tie and the money ran out' : STOP[w.reason]}${w.reason === 'numbers_to_check' ? `: ${sign}. It is something to check, not an accusation` : ''}. One post costs ${rupees(o.price)} and most likely gets ${count(o.mid)} views.${effect}`;
      return { brief: brief0, plan: p, focus: id, offer: { say: `Add creator ${id}`, label: `Add ${name(id)} anyway` }, reply, by: 'rules' };
    }
    const t = p.total, A = {
      range: `I am not certain, and the range says how much. Eight times out of ten a plan like this lands between ${count(t.low)} and ${count(t.high)} views. When I planned ${b.test.campaigns} past campaigns this way, ${pct(b.test.inside_range)} of them landed inside their range`,
      trust: p.agents.audit.stopped ? `${p.agents.audit.stopped} creators who fit these topics were held back, because their numbers need a check first. It is a reason to look, not an accusation` : 'None of the creators who fit these topics had numbers that worried me',
      trend: p.topics.map(x => `${x.label}: ${x.grow >= 0 ? 'gaining' : 'losing'} about ${pct(x.grow)} of its share of new posts`).join('. '),
      price: 'The fees are assumed, not quoted. I use one formula on the follower count for everybody, so please replace them with real quotes before you pay',
    };
    if (/safe|famil|parent|abus|vulgar|controvers|brand image/i.test(text)) {
      const most = [...b.snap.creators].filter(c => p.picks.some(x => x.id === c.id)).sort((x, y) => y.risky - x.risky)[0];
      return { brief: brief0, plan: p, focus: most.id, reply: `I checked the titles and tags for subjects like gambling, weapons, drugs and adult content. ${most.risky < 0.01 ? 'None of the creators in this plan really touch them' : `The highest in this plan is ${name(most.id)}, where about ${pct(most.risky)} of the posts mention one`}. I leave out anybody above 15%. I have not watched the videos, so please see a few before you pay`, by: 'rules' };
    }
    if (!A[r.ask]) {
      const f = { creators: `${t.creators} creators`, posts: `${t.posts} posts`, cost: rupees(p.spent), budget: rupees(brief0.budget), likely_views: `${count(t.mid)} views`, lowest_views: `${count(t.low)} views`, highest_views: `${count(t.high)} views`, main_creator: name(p.picks[0].id), held_back: `${p.agents.audit.stopped} creators`, topics: p.topics.map(x => x.label).join(', '), best_topic: [...p.topics].sort((x, y) => y.lift - x.lift)[0].label };
      const m = await phrase(f, `The manager asks: "${text.slice(0, 300)}". Answer from the slots. If the slots do not answer it, tell the manager plainly that this plan does not cover it, and what they can change here: the budget, topics, creators, viewers in India or creator size. held_back means creators whose numbers need a check. The fees are assumed. The plan is only for YouTube.`, '');
      if (m.text) return { brief: brief0, plan: p, reply: m.text, by: m.by };
    }
    return { brief: brief0, plan: p, reply: A[r.ask] ?? `${p.picks.length} creators give the most expected views for ${rupees(brief0.budget)} on these topics, after leaving out ${p.agents.audit.stopped} whose numbers need a check. ${p.wrong[0]}`, by: 'rules' };
  }
  const brief = apply(b, brief0, r);
  if (!brief.topics.length) return { brief: null, plan: null, reply: 'I could not match this to any topic that creators post about. Can you say what the product is and who will use it ?', by: r.by };
  if (!brief.budget) return { brief, plan: null, needs: 'budget', reply: 'How much can you spend on this campaign ? An amount like ₹10,00,000 is enough', by: r.by };
  const old = had && brief0.budget && r.kind !== 'goal' ? view(b, brief0) : null, p = view(b, brief), t = p.total;
  if (!p.picks.length) return { brief: had ? brief0 : brief, plan: old, reply: `Nobody fits all of this within ${rupees(brief.budget)}. A larger budget or fewer conditions would help`, by: 'rules' };
  const d = compare(old, p);
  const facts = { creators: `${t.creators} creators`, posts: `${t.posts} posts`, cost: rupees(p.spent), likely_views: `about ${count(t.mid)} views`, range: `${count(t.low)} to ${count(t.high)} views` };
  let reply;
  if (d) {
    const same = !d.out.length && !d.in.length && Math.abs(d.views) < 1;
    reply = same ? 'That does not change the plan. The same creators are still the best ones for this money' : `Done. The plan is now ${facts.creators} and ${facts.posts} for ${facts.cost}, and it should get ${facts.likely_views} instead of ${count(d.before)}.${d.out.length ? ` ${names(d.out)} went out.` : ''}${d.in.length ? ` ${names(d.in)} came in.` : ''}`;
  } else reply = `I would back ${facts.creators} with ${facts.posts} for ${facts.cost}, on ${[...new Set(p.picks.map(x => x.topic))].slice(0, 3).join(', ')}. Expect ${facts.likely_views}, and anything from ${facts.range} is possible.${p.leftTopics.length ? ` I left out ${p.leftTopics.map(x => x.label).slice(0, 2).join(' and ')}, because other topics look stronger for the next four weeks.` : ''}`;
  return { brief, plan: p, change: d, reply, by: r.by };
}

export function whatHappened(b, real, picks) {
  const T = i => b.topics.get(i), rows = picks.map(p => { const o = b.snap.creators.find(c => c.id === p.id), t = o.topics.find(x => T(x[0]).label === p.topic); const v = (real[p.id]?.[t[0]] ?? []).slice(0, p.posts); return { id: p.id, posts: p.posts, found: v.length, views: v.reduce((a, c) => a + c, 0), mid: p.mid * v.length, lo: p.lo, hi: p.hi, inside: v.filter(x => x >= p.lo && x <= p.hi).length }; });
  return { rows, planned: picks.reduce((a, p) => a + p.posts, 0), found: rows.reduce((a, r) => a + r.found, 0), views: rows.reduce((a, r) => a + r.views, 0), expected: rows.reduce((a, r) => a + r.mid, 0), inside: rows.reduce((a, r) => a + r.inside, 0) };
}
