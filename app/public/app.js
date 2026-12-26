const $ = s => document.querySelector(s), log = $('#log'), sheet = $('#plan'), box = $('#text');
let brief = null, plan = null, approved = false, busy = false;

const rs = n => '₹' + Math.round(n).toLocaleString('en-IN');
function count(n) {
  if (n >= 1e7) return `${+(n / 1e7).toFixed(1)} crore`;
  if (n >= 1e5) return `${+(n / 1e5).toFixed(n >= 1e6 ? 0 : 1)} lakh`;
  const s = n >= 1e4 ? 1000 : n >= 1000 ? 100 : 1;
  return (Math.round(n / s) * s).toLocaleString('en-IN');
}
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// everything from the server goes in as text, never as markup
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'on') e.addEventListener('click', v); else if (k === 'style') Object.assign(e.style, v); else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== '' && x !== false)); return e;
}

async function post(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? 'I could not reach the planner, please send it again');
  return j;
}
// the plan survives a refresh, only in this tab
let said = [];
function keep() { try { sessionStorage.setItem('spend', JSON.stringify({ brief: plan ? brief : null, approved, said: said.slice(-40) })); } catch { /* private window */ } }
function speak(text, who = 'it', offer) {
  if (!who.includes('wait')) { said.push([text, who]); keep(); }
  const li = el('li', { className: who }, text, offer && el('button', { type: 'button', on: () => send(offer.say) }, offer.label));
  log.append(li); log.scrollTop = log.scrollHeight; return li;
}

const picked = p => p.picks.map(q => `${q.id}:${q.posts}`).join();
async function work(job, note) {
  if (busy) return; busy = true; $('#send').disabled = true; sheet.classList.add('busy');
  const w = speak(note, 'it wait');
  try {
    const r = await job(); w.remove();
    if (r.reply) speak(r.reply, 'it', r.offer);
    if (r.brief) brief = r.brief;
    if (r.plan) {
      // a question alone does not take the approval back
      const same = approved && picked(r.plan) === picked(plan);
      plan = r.plan; if (!same) { approved = false; draw(r.focus); }
    }
  } catch (e) { w.remove(); speak(e.message); } finally { busy = false; $('#send').disabled = false; sheet.classList.remove('busy'); chips(); }
}
function send(text) {
  text = text.trim(); if (!text || busy) return;
  // a first message without an amount is kept, so that the answer can be just the amount
  const pending = brief && !plan ? `${brief.said} We have ${text}` : text;
  speak(text, 'me'); box.value = '';
  work(async () => { const r = await post('/api/turn', { brief: plan ? brief : null, text: pending }); if (r.brief && !r.plan) r.brief.said = pending; return r; }, plan ? 'Working it out' : 'Looking for creators who fit this');
}
const set = (id, posts) => work(() => post('/api/set', { brief, id, posts }), 'Moving the money around');

function chips() {
  const c = $('#chips'); c.replaceChildren();
  const s = !plan ? ['We are launching a sunscreen for college students and we have ₹10 lakh', 'A budget phone for people who play mobile games, ₹10,00,000']
    : [...plan.givenUp.map(g => `Why not creator ${g.id} ?`).filter(t => !said.some(s => s[0] === t)).slice(0, 1), brief.budget > 600000 && 'Cut the budget to ₹6,00,000', 'How sure are you ?', 'Where do the fees come from ?'].filter(Boolean).slice(0, 3);
  for (const t of s) c.append(el('button', { type: 'button', on: () => send(t) }, t));
  $('#again').hidden = !plan;
  if (plan) box.placeholder = 'Question it or change it, in your own words';
  log.scrollTop = log.scrollHeight;
}

const lg = v => Math.log10(Math.max(v, 1));
function scale(t) {
  const a = lg(Math.min(t.low, t.usual) * .6), z = lg(Math.max(t.high, t.usual) * 1.6), x = v => `${Math.max(5, Math.min(95, (lg(v) - a) / (z - a) * 100))}%`;
  const s = el('div', { className: 'scale', role: 'img', ariaLabel: `Between ${count(t.low)} and ${count(t.high)} views, most likely ${count(t.mid)}` });
  s.append(el('i', { className: 'axis' }), el('i', { className: 'span', style: { left: x(t.low), width: `calc(${x(t.high)} - ${x(t.low)})` } }), el('i', { className: 'mid', style: { left: x(t.mid) } }),
    el('span', { className: 't', style: { left: x(t.mid) } }, `${count(t.mid)} views`), el('span', { className: 'b', style: { left: x(t.low) } }, count(t.low)), el('span', { className: 'b', style: { left: x(t.high) } }, count(t.high)));
  return s;
}
function mini(p, a, z) {
  const x = v => `${Math.max(0, Math.min(100, (lg(v) - a) / (z - a) * 100))}%`;
  return el('div', { className: 'mini', ariaHidden: 'true' }, el('i'), el('i', { className: 's', style: { left: x(p.lo), width: `calc(${x(p.hi)} - ${x(p.lo)})` } }), el('i', { className: 'u', style: { left: x(p.usual) } }), el('i', { className: 'm', style: { left: x(p.mid) } }));
}
const grow = v => Math.abs(v) < .01 ? 'holding steady' : `${v > 0 ? 'gaining' : 'losing'} about ${Math.round(Math.abs(v) * 100)}%`;

function draw(focus) {
  document.body.classList.remove('empty');
  const p = plan, t = p.total, a = lg(Math.min(...p.picks.map(q => q.lo)) * .8), z = lg(Math.max(...p.picks.map(q => q.hi)) * 1.1);
  const s = el('div', { className: 'sheet' });
  s.append(el('h2', {}, `${approved ? 'Approved: back' : 'Back'} ${many(t.creators, 'creator')} with ${many(t.posts, 'post')} for ${rs(p.spent)}`),
    el('p', { className: 'said' }, `${brief.product ? `For ${brief.product}${brief.audience ? `, aimed at ${brief.audience}` : ''}. ` : ''}${p.left >= 1 ? `${rs(p.left)} of ${rs(brief.budget)} is left, too little for another good post.` : ''}`),
    scale(t), el('p', { className: 'said' }, `Eight times out of ten I expect the total to land inside this bar. The same creators' usual posts would get about ${count(t.usual)}.`));
  if (p.question && !approved) s.append(el('div', { className: 'ask' }, el('p', {}, p.question.ask, el('small', {}, `I ask because ${p.question.note}`)), el('button', { type: 'button', on: () => send(p.question.yesSay) }, p.question.yes), el('button', { type: 'button', on: () => send(p.question.noSay) }, p.question.no)));

  s.append(el('h3', {}, 'Who to back'));
  const ul = el('ul', { className: 'rows' });
  for (const q of p.picks) ul.append(el('li', { id: `c${q.id}`, className: q.id === focus ? 'hit' : '' },
    el('div', { className: 'who' }, el('b', {}, `Creator ${q.id}`), el('span', {}, `${q.topic}, ${count(q.subs)} followers`), el('p', {}, q.why), q.doubt && el('p', { className: q.trust ? 'check' : 'doubt' }, q.doubt)),
    el('div', { className: 'views' }, mini(q, a, z), el('small', {}, `${count(q.lo)} to ${count(q.hi)}, likely ${count(q.mid)} a post`)),
    el('div', { className: 'count' }, el('div', { className: 'step' }, approved ? el('b', { style: { padding: '5px 12px' } }, q.posts) : [el('button', { type: 'button', ariaLabel: `One post less for creator ${q.id}`, on: () => set(q.id, q.posts - 1) }, '−'), el('b', {}, q.posts), el('button', { type: 'button', ariaLabel: `One post more for creator ${q.id}`, on: () => set(q.id, q.posts + 1) }, '+')]), el('small', {}, q.posts === 1 ? 'post' : 'posts')),
    el('div', { className: 'fee' }, el('b', {}, rs(q.cost)), el('small', {}, `${rs(q.price)} a post`), !approved && el('button', { type: 'button', className: 'link', on: () => set(q.id, 0) }, 'Leave out'))));
  const dot = (w, bg) => el('i', { style: { width: w, height: '12px', background: bg, borderRadius: '2px' } });
  s.append(ul, el('p', { className: 'key' }, el('span', {}, dot('22px', 'var(--green2)'), 'range for one post'), el('span', {}, dot('5px', 'var(--mark)'), 'most likely'), el('span', {}, dot('2px', 'var(--soft)'), 'their usual post'), el('span', {}, 'Fees are assumed from the follower count, not quoted')));

  if (p.talk.length) s.append(el('h3', {}, 'Where my checks disagreed'), el('ul', { className: 'plain' }, p.talk.map(x => el('li', {}, x.text + '.'))));
  s.append(el('div', { className: 'pair' },
    el('div', {}, el('h3', {}, 'Topics for the next four weeks'), el('ul', { className: 'topics' }, p.topics.map(x => el('li', {}, el('span', {}, x.label), el('em', {}, grow(x.grow)))), p.leftTopics.map(x => el('li', { className: 'off' }, el('span', {}, `${x.label}, left out`), el('em', {}, grow(x.grow)))))),
    el('div', {}, el('h3', {}, 'What I gave up'), el('ul', { className: 'plain' }, p.givenUp.map(x => el('li', {}, el('b', {}, `Creator ${x.id}`), `, ${x.topic}: ${x.why}. `, !approved && el('button', { type: 'button', className: 'link', on: () => send(`Why not creator ${x.id} ?`) }, 'Why not ?')))))),
    el('h3', {}, 'What would prove me wrong'), el('ul', { className: 'plain' }, p.wrong.map(x => el('li', {}, x + '.'))));

  const go = el('div', { className: 'go' });
  if (approved) go.append(el('button', { type: 'button', className: 'main', on: reality }, 'See what really happened'), el('button', { type: 'button', className: 'second', on: file }, 'Download the plan'), el('button', { type: 'button', className: 'second', on: () => { approved = false; draw(); } }, 'Change it'));
  else go.append(el('button', { type: 'button', className: 'main', on: () => { approved = true; draw(); speak('The plan is approved. These posts are from the past, so you can now check what they really got'); $('.go').scrollIntoView({ block: 'center' }); } }, 'Approve this plan'), el('p', {}, 'Nothing is sent to anyone. You get a file to work from.'));
  s.append(go); sheet.replaceChildren(s);
  keep();
  if (focus) $(`#c${focus}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

async function reality(e) {
  e.target.disabled = true; $('#real')?.remove();
  const d = el('div', { id: 'real' }); $('.sheet').append(d);
  try {
    const r = await post('/api/reality', { brief }), t = plan.total, full = r.found === r.planned;
    const where = r.views < t.low ? 'below my range' : r.views > t.high ? 'above my range' : 'inside my range';
    d.append(el('h3', {}, 'What really happened'), el('p', { className: 'said' }, r.found ? `These creators' next ${many(r.found, 'post')} on the same topics got ${count(r.views)} views.${full ? ` That is ${where}, and I had said about ${count(t.mid)}.` : ` I had planned ${many(r.planned, 'post')}, and the other ${r.planned - r.found} did not come within 45 days, so for the ones that did I had said about ${count(r.expected)}.`} These were their normal posts, not paid ones.` : 'None of them posted on these topics within 45 days, so this plan cannot be checked.'));
    const tb = el('table', {}, el('tr', {}, ['Creator', 'Posts found', 'I said', 'They got'].map(x => el('th', { scope: 'col' }, x))));
    for (const x of r.rows) tb.append(el('tr', {}, el('td', {}, `Creator ${x.id}`), el('td', {}, `${x.found} of ${x.posts}`), el('td', {}, x.found ? count(x.mid) : ''), el('td', {}, x.found ? count(x.views) : 'no post on this topic')));
    d.append(tb); d.scrollIntoView({ block: 'start', behavior: 'smooth' });
  } catch (x) { d.append(el('p', { className: 'err' }, x.message)); }
  e.target.disabled = false;
}
function file() {
  const q = v => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [['Creator', 'Topic', 'Posts', 'Assumed fee per post (Rs)', 'Total (Rs)', 'Low views per post', 'Likely views per post', 'High views per post', 'Why', 'To check'], ...plan.picks.map(p => [p.id, p.topic, p.posts, p.price, p.cost, p.lo, p.mid, p.hi, p.why, p.doubt])];
  const a = el('a', { href: URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' })), download: 'creator plan.csv' }); a.click(); URL.revokeObjectURL(a.href);
}

$('#say').addEventListener('submit', e => { e.preventDefault(); send(box.value); });
box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(box.value); } });
$('#again').addEventListener('click', () => { sessionStorage.removeItem('spend'); location.reload(); });
chips();
try {
  const o = JSON.parse(sessionStorage.getItem('spend'));
  if (o?.brief) {
    const r = await post('/api/plan', { brief: o.brief });
    for (const [t, w] of o.said) speak(t, w);
    brief = r.brief; plan = r.plan; approved = o.approved; draw(); chips();
  }
} catch { sessionStorage.removeItem('spend'); }
