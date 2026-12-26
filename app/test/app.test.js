import test from 'node:test';
import assert from 'node:assert/strict';
process.env.LLM_OFF = '1';
const { fill, amounts, creatorIds } = await import('../lib/words.js');
const { makePlan, options, whyNot, influence } = await import('../lib/planner.js');
const { handle } = await import('../lib/handler.js');
import { readFileSync } from 'node:fs';
const { book, view } = await import('../lib/copilot.js');
const snap = JSON.parse(readFileSync(new URL('../data/snap_2019-07-01.json', import.meta.url)));
const shelf = book(snap, JSON.parse(readFileSync(new URL('../data/topics.json', import.meta.url))), { campaigns: 1, inside_range: .8 });
const busy = [...snap.creators.reduce((m, c) => { for (const t of c.topics) m.set(t[0], (m.get(t[0]) ?? 0) + 1); return m; }, new Map())].sort((a, b) => b[1] - a[1]).slice(0, 40).map(x => x[0]);
const brief = { topics: busy.slice(0, 3).map(id => ({ id, w: 1 })), budget: 1e6 };

test('a sentence with any figure from the language model is refused', () => {
  const f = { cost: '₹9,00,000' };
  assert.equal(fill('The plan costs {cost}', f), 'The plan costs ₹9,00,000');
  for (const bad of ['It costs {cost} and gets 5 lakh views', 'This doubles the views', 'About twenty percent more', 'I like {name}', '', 'Two creators fit', 7]) assert.equal(fill(bad, f), null, String(bad));
});
test('amounts are read the Indian way', () => {
  assert.deepEqual(amounts('we have ₹10 lakh'), [1e6]); assert.deepEqual(amounts('Cut the budget to ₹6,00,000'), [6e5]);
  assert.deepEqual(amounts('1.5 crore'), [1.5e7]); assert.deepEqual(amounts('Rs 50k'), [5e4]); assert.deepEqual(amounts('for class 12 students, 18 to 24 years'), []);
  assert.deepEqual(creatorIds('Why not creator 4821 ?'), [4821]);
});
test('the plan stays inside every limit', () => {
  for (const id of busy) for (const budget of [3e4, 6e5, 1e6, 5e6]) {
    const p = makePlan(snap, { topics: [{ id, w: 1 }], budget });
    assert.ok(p.spent <= budget); assert.equal(p.spent, p.picks.reduce((s, x) => s + x.posts * x.price, 0));
    for (const x of p.picks) { assert.ok(x.cost <= budget * .25 + 1 && x.posts <= 3 && x.creator.trust < 2); if (x.creator.trust === 1) assert.equal(x.posts, 1); }
    assert.ok(!p.picks.length || (p.total.low <= p.total.mid && p.total.mid <= p.total.high));
  }
});
test('the plan changes when the predictions change', () => {
  const a = makePlan(snap, brief), top = a.picks[0].id, worse = structuredClone(snap);
  for (const t of worse.creators.find(c => c.id === top).topics) for (const k of [4, 5, 6, 7]) t[k] = 1;
  assert.ok(!makePlan(worse, brief).picks.some(p => p.id === top));
});
test('a creator whose numbers need a check is held back, and the manager can still insist', () => {
  const bad = options(snap, brief).find(o => o.stop[0] === 'numbers_to_check' && o.price < 2e5); assert.ok(bad);
  assert.ok(!makePlan(snap, brief).picks.some(p => p.id === bad.id));
  assert.equal(whyNot(snap, brief, bad.id).reason, 'numbers_to_check');
  assert.ok(makePlan(snap, { ...brief, force: [bad.id] }).picks.some(p => p.id === bad.id));
});
test('leaving out and fixed posts are respected', () => {
  const a = makePlan(snap, brief), id = a.picks.at(-1).id;
  assert.ok(!makePlan(snap, { ...brief, exclude: [id] }).picks.some(p => p.id === id));
  assert.equal(makePlan(snap, { ...brief, postsFor: { [id]: 2 } }).picks.find(p => p.id === id).posts, 2);
  assert.ok(influence(snap, brief).intel);
});
test('a disagreement is shown only when the audit really changed the plan', () => {
  let shown = 0;
  for (const id of busy) {
    const q = { topics: [{ id, w: 1 }], topicsBeforeTrend: [{ id, w: 1 }], budget: 1e6, exclude: [], force: [] }, v = view(shelf, q), free = makePlan(snap, { ...q, noAudit: true }).picks.map(p => p.id);
    for (const t of v.talk.filter(t => /audit/i.test(t.text) || /^The same happened/.test(t.text))) { shown++; assert.ok(free.includes(t.id) && !v.picks.some(p => p.id === t.id), t.text); }
  }
  assert.ok(shown > 0, `only ${shown} disagreements seen`);
});
test('a whole conversation', async () => {
  const say = (text, b) => handle('/api/turn', { text, brief: b }).then(r => r[1]);
  assert.equal((await handle('/api/turn', { text: ' ' }))[0], 400);
  assert.equal((await say('hello')).plan ?? null, null);
  const no = await say('makeup for college students'); assert.equal(no.needs, 'budget');
  const a = await say('makeup for college students, 10 lakh'); assert.ok(a.plan.picks.length > 2 && a.reply);
  const c = await say('Cut the budget to ₹6,00,000', a.brief); assert.equal(c.brief.budget, 6e5); assert.ok(c.plan.spent <= 6e5 && c.reply);
  for (const g of [...a.plan.givenUp, ...a.plan.picks.slice(0, 2)]) { const w = await say(`Why not creator ${g.id} ?`, a.brief); assert.ok(w.reply && !/null|undefined|NaN|\{/.test(w.reply), w.reply); assert.equal(w.plan.spent, a.plan.spent); }
  assert.match((await say('Is it safe for families ?', a.brief)).reply, /titles and tags/);
  assert.match((await say('Where do the fees come from ?', a.brief)).reply, /assumed/);
  const near = await say('Viewers should be in India', a.brief); assert.equal(near.brief.india, 0.3); assert.equal(near.brief.budget, 1e6); assert.equal((await say('Viewers can be from anywhere', near.brief)).brief.india, 0);
  assert.match((await say('Why not creator 99999 ?', a.brief)).reply, /do not have/);
  const s = (await handle('/api/set', { brief: a.brief, id: a.plan.picks[0].id, posts: 0 }))[1]; assert.ok(!s.plan.picks.some(p => p.id === a.plan.picks[0].id));
  const r = (await handle('/api/reality', { brief: a.brief }))[1]; assert.equal(r.planned, a.plan.total.posts);
  assert.equal((await handle('/api/set', {}))[0], 400);
});
