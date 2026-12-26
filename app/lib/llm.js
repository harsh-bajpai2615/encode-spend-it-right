// Any OpenAI-style chat endpoint works. Locally this is Ollama, so running it costs nothing.
const URL_ = process.env.LLM_URL ?? 'http://127.0.0.1:11434/v1/chat/completions';
const MODEL = process.env.LLM_MODEL ?? 'qwen3.5:9b';
const KEY = process.env.LLM_KEY ?? 'none';

export async function askJson(system, user, { tokens = 500, wait = 25000 } = {}) {
  if (process.env.LLM_OFF) throw new Error('off');
  const r = await fetch(URL_, {
    method: 'POST', signal: AbortSignal.timeout(wait), headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: MODEL, temperature: 0, max_tokens: tokens, reasoning_effort: 'none', response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
  });
  if (!r.ok) throw new Error(`model answered ${r.status}`);
  return JSON.parse((await r.json()).choices[0].message.content);
}
