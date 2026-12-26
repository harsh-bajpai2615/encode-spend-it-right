// Turns a brief and one frozen snapshot into a spending plan. No language model in here, so every figure can be traced.
const T = { id: 0, made: 1, seen: 2, lift: 3, lo: 4, mid: 5, hi: 6, exp: 7, rec: 8 };
export const RULES = { maxShare: 0.25, maxPosts: 3, minMade: 3, minRecent: 1, sure: 0.3, swing: 25, maxTopic: 0.6, again: 0.92, trend: 1, spread: 1, watchPosts: 1 };

const clip = (v, a, b) => Math.max(a, Math.min(b, v));

export function options(snap, brief, rules = RULES) {
  const want = new Map(brief.topics.map(t => [t.id, t.w ?? 1]));
  const trend = new Map(snap.topics.map(t => [t.id, t]));
  const skip = new Set(brief.exclude ?? []), must = new Set(brief.force ?? []);
  const out = [];
  for (const c of snap.creators) {
    let best = null;
    for (const t of c.topics) {
      const w = want.get(t[T.id]);
      if (!w || t[T.made] < rules.minMade || (t[T.rec] ?? 1) < rules.minRecent) continue;
      const tr = trend.get(t[T.id]);
      const push = brief.noTrend || !tr ? 1 : Math.exp(clip(rules.trend * (tr.lift - tr.lift_now), -0.25, 0.25));
      // expected views decide, pulled a little towards the likely views, so that one lucky post does not carry a creator
      const base = brief.useAverage ? c.avg : t[T.exp] ** (1 - rules.sure) * t[T.mid] ** rules.sure;
      const views = brief.goal === 'engagement' ? base * c.react : base;
      const score = views * w * push;
      if (!best || score > best.score) best = { c, t, w, push, score, trend: tr };
    }
    if (!best) continue;
    const wild = best.t[T.hi] > rules.swing * Math.max(best.t[T.mid], 1);
    const o = { id: c.id, creator: c, topic: best.t[T.id], made: best.t[T.made], lift: best.t[T.lift], lo: best.t[T.lo], mid: best.t[T.mid], hi: best.t[T.hi], exp: best.t[T.exp], price: c.price, push: best.push, trend: best.trend, weight: best.w, score: best.score, stop: [], limit: Math.min(rules.maxPosts, brief.maxPosts ?? rules.maxPosts) };
    if (skip.has(c.id)) o.stop.push('you_removed');
    if (!brief.noAudit && c.trust === 2) o.stop.push('numbers_to_check');
    // one past hit can lift the average while the likely views stay poor, so that is a gamble and not a plan
    if (wild && !brief.useAverage) o.stop.push('gamble');
    if (c.risky > 0.15 && !brief.allowRisky) o.stop.push('brand_risk');
    if (c.kids > 0.3 && !brief.kids) o.stop.push('kids_content');
    if (brief.india && c.india < brief.india) o.stop.push('few_indian_posts');
    if (brief.maxSubs && c.subs > brief.maxSubs) o.stop.push('too_big');
    if (brief.minSubs && c.subs < brief.minSubs) o.stop.push('too_small');
    // one odd sign: back with a single test post and plan on the lower half of the range
    if (!brief.noAudit && c.trust === 1) { o.limit = rules.watchPosts; o.watch = true; o.exp = Math.min(o.exp, o.mid); o.score *= Math.min(1, o.mid / best.t[T.exp]); }
    if (must.has(c.id)) { o.stop = []; o.forced = true; }
    const fixed = brief.postsFor?.[c.id];
    if (fixed) { o.stop = []; o.forced = true; o.fixed = fixed; }
    o.value = o.score / o.price;
    out.push(o);
  }
  return out.sort((a, b) => b.value - a.value);
}

export function makePlan(snap, brief, rules = RULES) {
  const all = options(snap, brief, rules), open = all.filter(o => !o.stop.length);
  const cap = Math.max((brief.maxShare ?? rules.maxShare) * brief.budget, 0);
  const picks = new Map(), onTopic = new Map(); let left = brief.budget;
  // the money is spread over at least two topics when the brief has them
  const topicCap = new Set(open.map(o => o.topic)).size > 1 ? rules.maxTopic * brief.budget : brief.budget;
  const add = o => {
    const p = picks.get(o.id) ?? { ...o, posts: 0, cost: 0 };
    p.posts++; p.cost += o.price; left -= o.price; picks.set(o.id, p); onTopic.set(o.topic, (onTopic.get(o.topic) ?? 0) + o.price);
  };
  for (const o of open) if (o.forced) for (let k = 0; k < (o.fixed ?? 1) && o.price <= left; k++) add(o);
  // every step buys the post that adds the most for each rupee, and a repeat post counts a little less
  for (;;) {
    let best = null, top = 0;
    for (const o of open) {
      if (o.value <= top) break;
      const p = picks.get(o.id), n = p?.posts ?? 0;
      if (n >= (o.fixed ?? o.limit) || o.price > left || (n + 1) * o.price > cap || (onTopic.get(o.topic) ?? 0) + o.price > topicCap) continue;
      if (!p && brief.maxCreators && picks.size >= brief.maxCreators) continue;
      const v = o.value * rules.again ** n;
      if (v > top) { top = v; best = o; }
    }
    if (!best) break;
    add(best);
  }
  const list = [...picks.values()].sort((a, b) => b.cost - a.cost);
  const total = totals(list, rules);
  return { picks: list, spent: brief.budget - left, left, total, considered: all.length, open: open.length, next: open.filter(o => !picks.has(o.id)).slice(0, 5).map(o => ({ ...o, full: (onTopic.get(o.topic) ?? 0) + o.price > topicCap && o.price <= brief.budget * rules.maxTopic })), stopped: all.filter(o => o.stop.length).sort((a, b) => b.value - a.value) };
}

// small seeded generator, so the same plan always shows the same range
function noise(seed) {
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(u() || 1e-9)) * Math.cos(2 * Math.PI * u());
}

export function totals(list, rules = RULES, runs = 2000) {
  const g = noise(11), sums = new Float64Array(runs);
  let exp = 0;
  for (const p of list) exp += p.exp * p.posts;
  for (let i = 0; i < runs; i++) {
    let s = 0;
    for (const p of list) {
      const own = g(), up = Math.log((p.hi + 1) / (p.mid + 1)) / 1.2816, down = Math.log((p.mid + 1) / (p.lo + 1)) / 1.2816;
      for (let k = 0; k < p.posts; k++) { const z = clip(0.6 * own + 0.8 * g(), -2.6, 2.6) * rules.spread; s += (p.mid + 1) * Math.exp(z * (z > 0 ? up : down)); }
    }
    sums[i] = s;
  }
  sums.sort();
  const posts = list.reduce((s, p) => s + p.posts, 0), react = list.reduce((s, p) => s + p.exp * p.posts * p.creator.react, 0);
  return { expected: Math.round(exp), low: Math.round(sums[runs * 0.1 | 0]), mid: Math.round(sums[runs / 2 | 0]), high: Math.round(sums[runs * 0.9 | 0]), posts, creators: list.length, reactions: Math.round(react), usual: Math.round(list.reduce((s, p) => s + p.creator.usual * p.posts, 0)) };
}

// why is this creator not in the plan, or what does the plan lose if they come in
export function whyNot(snap, brief, id, rules = RULES) {
  const now = makePlan(snap, brief, rules), c = snap.creators.find(x => x.id === id);
  if (!c) return { found: false };
  if (now.picks.some(p => p.id === id)) return { found: true, inPlan: true, pick: now.picks.find(p => p.id === id) };
  const o = options(snap, brief, rules).find(x => x.id === id);
  if (!o) return { found: true, creator: c, reason: 'other_topics' };
  const spentOn = now.picks.filter(p => p.topic === o.topic).reduce((s, p) => s + p.cost, 0), topics = new Set(now.picks.map(p => p.topic));
  const fullTopic = topics.size > 1 && spentOn + o.price > rules.maxTopic * brief.budget && o.value >= Math.min(...now.picks.map(p => p.value));
  const withThem = makePlan(snap, { ...brief, exclude: (brief.exclude ?? []).filter(x => x !== id), force: [...(brief.force ?? []), id] }, rules);
  return { found: true, creator: c, option: o, reason: o.stop[0] ?? (o.price > (brief.maxShare ?? rules.maxShare) * brief.budget ? 'too_expensive' : fullTopic ? 'topic_full' : 'less_for_the_money'), change: withThem.total.expected - now.total.expected, moved: now.picks.filter(p => !withThem.picks.some(q => q.id === p.id)).map(p => p.id) };
}

// what each agent changed: the same plan again with that agent switched off
export function influence(snap, brief, rules = RULES) {
  const full = makePlan(snap, brief, rules), ids = p => new Set(p.picks.map(x => x.id));
  const cmp = (o, extra) => { const q = makePlan(snap, { ...brief, ...extra }, rules), a = ids(full), b = ids(q); return { removed: [...b].filter(x => !a.has(x)), added: [...a].filter(x => !b.has(x)), expected: q.total.expected }; };
  return { full, trend: cmp(full, { noTrend: true, topics: brief.topicsBeforeTrend ?? brief.topics }), audit: cmp(full, { noAudit: true }), intel: cmp(full, { useAverage: true }) };
}
