import { readFileSync } from 'node:fs';
import { book, turn, view, whatHappened } from './copilot.js';
import { name } from './words.js';
const load = f => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const DAY = '2019-07-01';
const b = book(load(`snap_${DAY}.json`), load('topics.json'), load('backtest.json').test);
let real;
const okBrief = x => x && Array.isArray(x.topics) && Number(x.budget) > 0;

export async function handle(path, body) {
  if (path === '/api/turn') {
    const text = String(body.text ?? '').trim().slice(0, 600);
    if (!text) return [400, { error: 'Write a sentence first' }];
    return [200, await turn(b, body.brief, text)];
  }
  if (path === '/api/set') {
    // the buttons in the table: number of posts, or remove
    if (!okBrief(body.brief)) return [400, { error: 'There is no plan yet' }];
    const id = Number(body.id), n = Math.max(0, Math.min(6, Number(body.posts) | 0)), q = structuredClone(body.brief);
    if (!b.snap.creators.some(c => c.id === id)) return [400, { error: 'I do not have that creator' }];
    q.postsFor = { ...q.postsFor }; q.exclude = (q.exclude ?? []).filter(i => i !== id); q.force = (q.force ?? []).filter(i => i !== id);
    if (n) q.postsFor[id] = n; else { delete q.postsFor[id]; q.exclude.push(id); }
    const old = view(b, body.brief), plan = view(b, q), views = plan.total.mid - old.total.mid;
    const got = plan.picks.find(p => p.id === id)?.posts ?? 0;
    return [200, { brief: q, plan, focus: id, change: views, reply: n && got < n ? `${name(id)} fits only ${got} times in this budget` : n ? `${name(id)} now has ${n} ${n === 1 ? 'post' : 'posts'}. I moved the rest of the money around them` : `${name(id)} is out. I gave their money to the next best creators`, by: 'rules' }];
  }
  if (path === '/api/plan') return okBrief(body.brief) ? [200, { brief: body.brief, plan: view(b, body.brief) }] : [400, { error: 'There is no plan yet' }];
  if (path === '/api/reality') {
    if (!okBrief(body.brief)) return [400, { error: 'There is no plan yet' }];
    real ??= load(`real_${DAY}.json`);
    return [200, whatHappened(b, real, view(b, body.brief).picks)];
  }
  return [404, { error: 'Not found' }];
}
