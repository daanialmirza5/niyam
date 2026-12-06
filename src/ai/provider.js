// AI layer (Strategy pattern + circuit breaker).
// - OfflineStrategy: deterministic context heuristics; always available.
// - OpenAICompatStrategy: any OpenAI-compatible chat endpoint. Free options:
//   Groq (free tier), Google Gemini (free tier via its OpenAI-compatible
//   endpoint), OpenRouter ":free" models, or a local Ollama (no key, no cost).
// Privacy: only field NAMES and container names are ever sent, never values.
// Grounding: the model may only cite ids that exist in the legal corpus.
import { CATEGORIES } from '../detect/lexicon.js';
import { verifyCitations, cite } from '../legal/corpus.js';

export const PRESETS = {
  groq:       { baseURL: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', needsKey: true },
  gemini:     { baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash', needsKey: true },
  openrouter: { baseURL: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.3-70b-instruct:free', needsKey: true },
  ollama:     { baseURL: 'http://localhost:11434/v1', model: 'llama3.2', needsKey: false },
};

const PERSON_TABLE = /(user|student|customer|client|tutor|teacher|employee|member|patient|parent|guardian|account|profile|contact|person|people|applicant|driver|rider|lead|subscriber|candidate|learner|staff|kyc)/i;

export class OfflineStrategy {
  id = 'offline';
  label = 'Offline rules (no AI)';
  async classifyFields(items) {
    return items.map(it => {
      const personTable = PERSON_TABLE.test(it.container || '');
      let { category, confidence } = it.guess || {};
      if (category === 'name') confidence = personTable ? 0.8 : 0.3;
      else if (category === 'phone' && /contact|mob/i.test(it.name)) confidence = personTable ? 0.7 : 0.45;
      else if (category === 'email' && /mail/i.test(it.name)) confidence = personTable ? 0.75 : 0.4;
      else if (category === 'biometric' && /photo|avatar|face/i.test(it.name)) confidence = personTable ? 0.7 : 0.35;
      else if (category === 'location') confidence = personTable ? 0.7 : 0.45;
      else confidence = personTable ? Math.max(confidence, 0.65) : confidence;
      return { id: it.id, category, confidence, by: 'offline' };
    });
  }
  async explain(finding, rule) {
    const cites = (rule.cite || []).map(cite).filter(Boolean);
    return {
      by: 'offline',
      summary: `${rule.title}. ${rule.why || ''}`.trim(),
      steps: rule.steps || [],
      citations: cites.map(c => c.id),
    };
  }
}

class CircuitBreaker {
  constructor({ threshold = 3, cooldownMs = 60_000 } = {}) { Object.assign(this, { threshold, cooldownMs, failures: 0, openedAt: 0 }); }
  get state() { return this.failures < this.threshold ? 'closed' : (Date.now() - this.openedAt > this.cooldownMs ? 'half-open' : 'open'); }
  async run(fn) {
    if (this.state === 'open') throw new Error('circuit open');
    try { const r = await fn(); this.failures = 0; return r; }
    catch (e) { this.failures++; if (this.failures >= this.threshold) this.openedAt = Date.now(); throw e; }
  }
}

export class OpenAICompatStrategy {
  constructor({ provider, baseURL, model, apiKey }) {
    this.id = provider; this.label = `${provider} · ${model}`;
    Object.assign(this, { baseURL, model, apiKey });
    this.breaker = new CircuitBreaker();
  }
  async chat(system, user, { maxTokens = 900 } = {}) {
    return this.breaker.run(async () => {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 15_000);
      try {
        const res = await fetch(`${this.baseURL}/chat/completions`, {
          method: 'POST', signal: ctrl.signal,
          headers: { 'content-type': 'application/json', ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}) },
          body: JSON.stringify({ model: this.model, temperature: 0, max_tokens: maxTokens,
            response_format: { type: 'json_object' },
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
        });
        if (!res.ok) throw new Error(`AI ${res.status}: ${(await res.text()).slice(0, 200)}`);
        const j = await res.json();
        const txt = j.choices?.[0]?.message?.content || '{}';
        return JSON.parse(txt.replace(/^```(json)?|```$/g, '').trim());
      } finally { clearTimeout(t); }
    });
  }
  async classifyFields(items) {
    const cats = Object.keys(CATEGORIES).filter(c => c !== 'child_context');
    const payload = items.map(it => ({ id: it.id, field: it.name, container: it.container, siblings: (it.siblings || []).slice(0, 12) }));
    const out = await this.chat(
      `You classify database and API field NAMES for India's DPDP Act. You never see values. ` +
      `For each item return {"id", "category", "confidence"} where category is one of ${cats.join(', ')} or "none". ` +
      `Use the container and sibling fields as context. Reply as JSON: {"items":[...]}.`,
      JSON.stringify({ items: payload }));
    const byId = new Map((out.items || []).map(x => [x.id, x]));
    return items.map(it => {
      const r = byId.get(it.id);
      if (!r || !cats.concat('none').includes(r.category)) return { id: it.id, ...it.guess, by: 'offline' };
      return { id: it.id, category: r.category === 'none' ? null : r.category, confidence: Math.max(0, Math.min(1, Number(r.confidence) || 0.5)), by: this.id };
    });
  }
  async explain(finding, rule) {
    const allowed = (rule.cite || []).map(cite).filter(Boolean);
    const out = await this.chat(
      `You are a privacy engineer explaining a DPDP Act compliance finding to a software developer in India. ` +
      `Be concrete and short. Cite ONLY from these ids: ${allowed.map(c => c.id).join(', ')}. ` +
      `Reply as JSON: {"summary": "2-3 sentences", "steps": ["3-5 concrete fix steps"], "citations": ["ids"]}.`,
      JSON.stringify({ finding: { title: finding.title, file: finding.file, line: finding.line, evidence: finding.evidence, detail: finding.detail },
        law: allowed.map(c => ({ id: c.id, title: c.title, text: c.text })) }));
    const { ok, dropped } = verifyCitations(out.citations);
    return { by: this.id, summary: String(out.summary || '').slice(0, 800), steps: (out.steps || []).map(String).slice(0, 6),
      citations: ok.filter(id => allowed.some(a => a.id === id)), droppedCitations: dropped };
  }
}

// Strategy wrapper: tries the AI, falls back to offline on any failure.
export class Classifier {
  constructor(primary) { this.primary = primary; this.offline = new OfflineStrategy(); }
  get label() { return this.primary ? this.primary.label : this.offline.label; }
  get id() { return this.primary ? this.primary.id : 'offline'; }
  async classifyFields(items) {
    if (!items.length) return [];
    if (this.primary) {
      try { return await this.primary.classifyFields(items); } catch (e) { this.lastError = e.message; }
    }
    return this.offline.classifyFields(items);
  }
  async explain(finding, rule) {
    if (this.primary) {
      try { return await this.primary.explain(finding, rule); } catch (e) { this.lastError = e.message; }
    }
    return this.offline.explain(finding, rule);
  }
  status() {
    return { provider: this.id, label: this.label, breaker: this.primary?.breaker?.state || 'n/a', lastError: this.lastError || null };
  }
}

export function makeClassifier(env = process.env) {
  const provider = (env.AI_PROVIDER || 'none').toLowerCase();
  const preset = PRESETS[provider];
  if (!preset) return new Classifier(null);
  if (preset.needsKey && !env.AI_API_KEY) return new Classifier(null);
  return new Classifier(new OpenAICompatStrategy({
    provider, baseURL: env.AI_BASE_URL || preset.baseURL, model: env.AI_MODEL || preset.model, apiKey: env.AI_API_KEY,
  }));
}
