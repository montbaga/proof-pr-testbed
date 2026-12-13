import { loadConfig } from './config.mjs';

// Talks to any AI model, with no packages:
// - "anthropic": Anthropic's Messages API (Claude).
// - "openai": any OpenAI-style chat API. That covers OpenAI, Azure OpenAI, Google Gemini (its OpenAI-style
//   address), Mistral, Groq, OpenRouter, Ollama and LM Studio on your own computer, and most company gateways.

export const PROVIDERS = {
  anthropic: { url: 'https://api.anthropic.com', model: 'claude-opus-5-5', keyEnv: 'ANTHROPIC_API_KEY' },
  openai: { url: 'https://api.openai.com/v1', model: null, keyEnv: 'OPENAI_API_KEY' },
};

/** Which model to use, from .proof-pr.json "ai" and the environment. Returns null when the AI is off. */
export function aiSettings(root, env = process.env) {
  const cfg = loadConfig(root).ai ?? {};
  let provider = env.PROOF_PR_AI_PROVIDER || cfg.provider;
  if (!provider) {
    if (env.PROOF_PR_AI_URL || cfg.url) provider = 'openai';
    else if (!env.PROOF_PR_AI_KEY && !env.ANTHROPIC_API_KEY && env.OPENAI_API_KEY) provider = 'openai';
    else provider = 'anthropic';
  }
  if (!PROVIDERS[provider]) throw new Error(`Unknown AI provider "${provider}". Use "anthropic" or "openai" (for any OpenAI-style API).`);
  const base = PROVIDERS[provider];
  const key = [env.PROOF_PR_AI_KEY, cfg.keyEnv && env[cfg.keyEnv], env[base.keyEnv]].find((k) => k?.trim())?.trim() ?? '';
  if (!key && cfg.keyless !== true) return null;
  const model = env.PROOF_PR_AI_MODEL || cfg.model || base.model;
  if (!model) throw new Error('Say which AI model to use: "ai": { "model": "..." } in .proof-pr.json, or PROOF_PR_AI_MODEL.');
  return {
    provider,
    url: (env.PROOF_PR_AI_URL || cfg.url || base.url).replace(/\/+$/, ''),
    model,
    key,
    keyHeader: cfg.keyHeader ?? null,
    maxTokens: Number(cfg.maxTokens ?? 16000),
  };
}

function endpoint(url, path) {
  const [base, query] = url.split('?');
  const full = base.endsWith(path) ? base : `${base.replace(/\/+$/, '')}${path}`;
  return query ? `${full}?${query}` : full;
}

async function readError(res) {
  const text = await res.text();
  try {
    const j = JSON.parse(text);
    return j.error?.message ?? j.message ?? text.slice(0, 300);
  } catch {
    return text.slice(0, 300);
  }
}

/** One question, one text answer. The key is only sent to the address in the settings. */
export async function complete(settings, { system, user }, fetchImpl = globalThis.fetch) {
  const signal = AbortSignal.timeout(5 * 60 * 1000);
  if (settings.provider === 'anthropic') {
    const path = /\/v1$/.test(settings.url) ? '/messages' : '/v1/messages';
    const res = await fetchImpl(endpoint(settings.url, path), {
      method: 'POST',
      signal,
      headers: {
        'x-api-key': settings.key,
        'anthropic-version': '2026-10-21',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: settings.model,
        max_tokens: settings.maxTokens,
        system,
        messages: [{ role: 'user', content: user }],
      }),
    });
    if (!res.ok) throw new Error(`The AI service said ${res.status}: ${await readError(res)}`);
    const json = await res.json();
    if (json.stop_reason === 'refusal') throw new Error('The AI model declined to write this note.');
    const text = (json.content ?? [])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('');
    if (!text.trim()) throw new Error(`The AI model gave no text (stop reason: ${json.stop_reason}).`);
    return text;
  }

  const headers = { 'content-type': 'application/json' };
  if (settings.key) {
    if (settings.keyHeader) headers[settings.keyHeader] = settings.key;
    else headers.Authorization = `Bearer ${settings.key}`;
  }
  const res = await fetchImpl(endpoint(settings.url, '/chat/completions'), {
    method: 'POST',
    signal,
    headers,
    body: JSON.stringify({
      model: settings.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`The AI service said ${res.status}: ${await readError(res)}`);
  const json = await res.json();
  const content = json.choices?.[0]?.message?.content;
  const text = Array.isArray(content) ? content.map((p) => p.text ?? '').join('') : (content ?? '');
  if (!text.trim()) throw new Error('The AI model gave no text.');
  return text;
}
