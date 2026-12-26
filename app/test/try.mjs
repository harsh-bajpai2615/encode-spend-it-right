import { handle } from '../lib/handler.js';
const show = (t, r) => { console.log('\n>', t, '\n<', r.reply, `[${r.by}]`); const p = r.plan; if (p) console.log('  ', p.total.creators, 'creators', p.total.posts, 'posts', p.spent, 'mid', p.total.mid, 'range', p.total.low, p.total.high, 'topics', p.topics.map(t => t.label).join(' | '), '| left', p.leftTopics.map(t => t.label).join(' | '), '| ask', p.question?.ask, p.question?.note, '| agents', JSON.stringify(p.agents)); };
let brief = null, last;
const go = async t => { const s = Date.now(); const [code, r] = await handle('/api/turn', { brief, text: t }); if (r.brief) brief = r.brief; last = r.plan ?? last; show(`${t} (${Date.now() - s} ms, ${code})`, r); return r; };
await go(process.argv[2] ?? 'We are launching a sunscreen for college students and we have ₹10 lakh');
if (last) {
  for (const p of last.picks) console.log('    ', p.id, p.topic, p.posts, p.cost, p.lo, p.mid, p.hi, 'usual', p.usual, '|', p.why, '|', p.doubt);
  console.log('   talk', last.talk, '\n   wrong', last.wrong, '\n   given up', last.givenUp);
  await go(`Why not creator ${last.givenUp[0].id} ?`); await go('Cut the budget to ₹6,00,000'); await go('Viewers should be in India'); await go('How sure are you ?'); await go('Is this safe for a brand that parents also watch ?'); await go('Can we also be on Instagram ?'); await go(`remove creator ${last.picks[0].id}`);
  const [, r] = await handle('/api/reality', { brief }); console.log(r);
}
