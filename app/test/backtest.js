// Plans campaigns on a past day with the same planner the app uses, then adds up what those creators' next posts on the topic really got.
import { readFileSync, writeFileSync } from 'node:fs';
import { makePlan, totals, options, RULES } from '../lib/planner.js';
const load = (k, d) => JSON.parse(readFileSync(new URL(`../data/${k}_${d}.json`, import.meta.url)));
const med = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
const share = a => a.filter(Boolean).length / a.length;

export function run(day, rules, B = 1_000_000) {
  const snap = load('snap', day), real = load('real', day), rows = [];
  const count = new Map(), pair = new Map();
  for (const c of snap.creators) for (const t of c.topics) {
    count.set(t[0], (count.get(t[0]) ?? 0) + 1);
    if (!pair.has(t[0])) pair.set(t[0], new Map());
    for (const u of c.topics) if (u !== t) pair.get(t[0]).set(u[0], (pair.get(t[0]).get(u[0]) ?? 0) + 1);
  }
  for (const [id, n] of count) {
    if (n < 40) continue;
    // a campaign = one topic and the two that its creators most often make as well
    const near = [...pair.get(id)].sort((a, b) => b[1] / Math.sqrt(count.get(b[0])) - a[1] / Math.sqrt(count.get(a[0]))).slice(0, 2).map(x => x[0]);
    const want = new Set([id, ...near]);
    // only topics on which the creator posted three times afterwards can be scored, and that holds for every method
    const pool = { ...snap, creators: snap.creators.map(c => ({ ...c, topics: c.topics.filter(t => want.has(t[0]) && (real[c.id]?.[t[0]]?.length ?? 0) >= 3) })).filter(c => c.topics.length) };
    if (pool.creators.length < 40) continue;
    const brief = { topics: [...want].map(i => ({ id: i, w: 1 })), budget: B, allowRisky: true, kids: true };
    const got = list => list.reduce((s, p) => s + real[p.id][p.topic].slice(0, p.posts).reduce((a, b) => a + b, 0), 0);
    const plan = makePlan(pool, brief, rules), avg = makePlan(pool, { ...brief, useAverage: true, noAudit: true, noTrend: true }, rules);
    const flat = makePlan(pool, { ...brief, noAudit: true }, rules), still = makePlan(pool, { ...brief, noTrend: true }, rules);
    // the usual way: most followed first, two posts each, same budget, same prices, same cap
    let left = B; const fol = [];
    for (const o of options(pool, { ...brief, noAudit: true }, rules).sort((a, b) => b.creator.subs - a.creator.subs)) if (2 * o.price <= Math.min(left, 0.25 * B)) { fol.push({ ...o, posts: 2 }); left -= 2 * o.price; }
    const r = { id, plan: got(plan.picks), low: plan.total.low, high: plan.total.high, expected: plan.total.expected, mid: plan.total.mid, avg: got(avg.picks), avgSaid: avg.picks.reduce((s, p) => s + p.creator.avg * p.posts, 0), followed: got(fol), noAudit: got(flat.picks), noTrend: got(still.picks), creators: plan.picks.length, used: plan.spent / B, usedF: 1 - left / B };
    r.inside = r.plan >= r.low && r.plan <= r.high; rows.push(r);
  }
  return rows;
}
export function sum(rows) {
  const x = k => med(rows.map(r => r.plan / r[k])), w = k => share(rows.map(r => r.plan > r[k])), f = v => +v.toFixed(3);
  return { campaigns: rows.length, x_followed: f(x('followed')), wins_followed: f(w('followed')), x_own_average: f(x('avg')), wins_own_average: f(w('avg')), x_no_audit: f(x('noAudit')), x_no_trend: f(x('noTrend')), got_vs_expected: f(med(rows.map(r => r.plan / r.expected))), own_average_got_vs_said: f(med(rows.map(r => r.avg / r.avgSaid))), off_by: f(Math.exp(med(rows.map(r => Math.abs(Math.log(r.plan / r.mid)))))), own_average_off_by: f(Math.exp(med(rows.map(r => Math.abs(Math.log(r.avg / r.avgSaid)))))), got_vs_mid: f(med(rows.map(r => r.plan / r.mid))), differ_trend: f(share(rows.map(r => r.plan !== r.noTrend))), win_trend: f(share(rows.filter(r => r.plan !== r.noTrend).map(r => r.plan > r.noTrend))), differ_audit: f(share(rows.map(r => r.plan !== r.noAudit))), inside_range: f(share(rows.map(r => r.inside))), below: f(share(rows.map(r => r.plan < r.low))), creators: med(rows.map(r => r.creators)), used: f(med(rows.map(r => r.used))), used_followed: f(med(rows.map(r => r.usedF))) };
}
if (process.argv[1].endsWith('backtest.js')) {
  if (process.argv[2] === 'april') for (const maxTopic of (process.argv[3] ?? '1,0.6').split(',').map(Number)) console.log({ maxTopic }, JSON.stringify(sum(run('2019-04-01', { ...RULES, maxTopic }))));
  else {
    const out = { april: sum(run('2019-04-01', RULES)) }, all = [];
    for (const d of ['2019-05-01', '2019-06-01', '2019-07-01']) { const r = run(d, RULES); all.push(...r); out[d] = sum(r); }
    out.test = sum(all); writeFileSync(new URL('../data/backtest.json', import.meta.url), JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1));
  }
}
