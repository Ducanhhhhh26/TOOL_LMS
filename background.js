/* Rikkei LMS Auto Study - service worker (LLM proxy + model rotation) */

const trimSlash = (u) => String(u || '').replace(/\/+$/, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DEFAULT_TIMEOUT = 25000;
const THINKING_RE = /^gemini-(4|3\.[89]|3\.1-pro)/;

class LlmError extends Error {
  constructor(message, opts) {
    super(message);
    const o = opts || {};
    this.name = 'LlmError';
    this.status = o.status || 0;
    this.code = o.code || 'LLM_ERROR';
    this.retryAfterMs = o.retryAfterMs || 0;
    this.dailyQuota = !!o.dailyQuota;
    this.model = o.model || '';
  }
}

function parseRetryAfterMs(body, headers) {
  try {
    const d = body && body.error && body.error.details;
    if (Array.isArray(d)) {
      for (const x of d) {
        if (x && x.retryDelay) {
          const m = String(x.retryDelay).match(/^([0-9.]+)s$/);
          if (m) return Math.ceil(parseFloat(m[1]) * 1000);
        }
      }
    }
  } catch (e) {}
  const h = headers && headers.get ? headers.get('retry-after') : null;
  if (!h) return 0;
  // Retry-After có thể là số giây HOẶC HTTP-date (RFC 7231)
  const asNumber = Number(h);
  if (!Number.isNaN(asNumber) && String(h).trim() !== '') return Math.max(0, Math.ceil(asNumber * 1000));
  const t = Date.parse(h);
  if (!Number.isNaN(t)) return Math.max(0, t - Date.now());
  return 0;
}

function quotaIsDaily(body) {
  try {
    const d = body && body.error && body.error.details;
    for (const x of d || []) {
      if (x && x.violations) {
        for (const v of x.violations) {
          if (String(v.quotaId || '').toLowerCase().indexOf('perday') !== -1) return true;
        }
      }
    }
  } catch (e) {}
  return false;
}

/* ---------------- model health (cooldown) ---------------- */

let health = null;

async function loadHealth() {
  if (health) return health;
  try {
    const got = await chrome.storage.local.get(['modelHealth']);
    health = got.modelHealth || {};
    // prune entries đã hết hạn từ lâu để object không phình
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const k of Object.keys(health)) {
      if ((health[k].until || 0) < cutoff && health[k].fails === 0) delete health[k];
    }
  } catch (e) {
    health = {};
  }
  return health;
}

let healthFlushTimer = 0;
async function saveHealth() {
  if (healthFlushTimer) return;
  healthFlushTimer = setTimeout(async () => {
    healthFlushTimer = 0;
    try { await chrome.storage.local.set({ modelHealth: health || {} }); } catch (e) {}
  }, 500);
}

async function markDown(model, ms, reason) {
  await loadHealth();
  const until = Date.now() + ms;
  health[model] = { until, reason: reason || '', fails: ((health[model] && health[model].fails) || 0) + 1 };
  await saveHealth();
}

async function markUp(model, latency) {
  await loadHealth();
  health[model] = { until: 0, reason: 'ok', fails: 0, latency: latency || 0, at: Date.now() };
  await saveHealth();
}

function isCoolingDown(model) {
  const h = health && health[model];
  return !!(h && h.until && h.until > Date.now());
}

/* ---------- structured output ---------- */

const SCHEMA_ANSWERS = {
  type: 'object',
  properties: {
    answers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          questionId: { type: 'string' },
          optionIds: { type: 'array', items: { type: 'string' } },
        },
        required: ['questionId', 'optionIds'],
      },
    },
  },
  required: ['answers'],
};

const SCHEMA_READING = {
  type: 'object',
  properties: {
    answers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          questionId: { type: 'string' },
          answer: { type: 'string' },
        },
        required: ['questionId', 'answer'],
      },
    },
  },
  required: ['answers'],
};

function schemaFor(payload) {
  if (!payload || !payload.json) return null;
  return payload.schema === 'reading' ? SCHEMA_READING : SCHEMA_ANSWERS;
}

/* ---------------- providers ---------------- */

function providerBase(llm) {
  let p = llm.provider || 'gemini';
  if (p === 'gemini_full') p = 'gemini';
  if (p === 'gemini') {
    const raw = trimSlash(llm.baseUrl || 'https://generativelanguage.googleapis.com/v1beta');
    return /\/v1(beta)?[0-9]*$/.test(raw) ? raw : raw + '/v1beta';
  }
  if (p === 'anthropic') return trimSlash(llm.baseUrl || 'https://api.anthropic.com');
  if (p === 'ollama') return trimSlash(llm.baseUrl || 'http://127.0.0.1:11434');
  return trimSlash(llm.baseUrl || 'https://api.openai.com/v1');
}

async function readJson(res) {
  const text = await res.text();
  try { return text ? JSON.parse(text) : null; } catch (e) { return { raw: text.slice(0, 400) }; }
}

/** Fetch + ĐỌC BODY trong cùng một ngân sách thời gian (trước đây timeout chỉ phủ TTFB). */
async function fetchTextWithTimeout(url, init, timeoutMs) {
  const ac = new AbortController();
  const budget = timeoutMs || DEFAULT_TIMEOUT;
  const timer = setTimeout(() => ac.abort(), budget);
  try {
    const res = await fetch(url, Object.assign({}, init, { signal: ac.signal }));
    const text = await res.text();
    return { res, text };
  } catch (e) {
    if (e && (e.name === 'AbortError' || String(e.message).toLowerCase().includes('abort'))) {
      throw new LlmError('Hết thời gian chờ (' + Math.round(budget / 1000) + 's)', { code: 'TIMEOUT' });
    }
    throw new LlmError('Không kết nối được: ' + e.message, { code: 'NETWORK' });
  } finally {
    clearTimeout(timer);
  }
}

function parseText(text) {
  try { return text ? JSON.parse(text) : null; } catch (e) { return { raw: String(text).slice(0, 400) }; }
}

async function callGemini(llm, messages, json, model, timeoutMs, schema) {
  const base = providerBase(llm);
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const contents = messages.filter((m) => m.role !== 'system').map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const send = async (opts) => {
    const generationConfig = {
      temperature: typeof llm.temperature === 'number' ? llm.temperature : 0.2,
      maxOutputTokens: opts.maxTokens,
    };
    if (opts.jsonMode) generationConfig.responseMimeType = 'application/json';
    if (opts.jsonMode && schema) generationConfig.responseSchema = schema;
    if (opts.thinking && THINKING_RE.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    const body = { contents, generationConfig };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    const url = base + '/models/' + encodeURIComponent(model) + ':generateContent';
    const { res, text: rawText } = await fetchTextWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': llm.apiKey },
      body: JSON.stringify(body),
    }, timeoutMs);
    const data = parseText(rawText);
    return { res, data };
  };

  const wantsThinkingOff = llm.thinkingOff !== false;
  let state = { jsonMode: !!json, maxTokens: llm.maxTokens || 8192, thinking: wantsThinkingOff };
  let out = await send(state);

  // model không hỗ trợ responseMimeType / thinkingConfig -> bỏ các tuỳ chọn đó
  for (let i = 0; i < 2 && !out.res.ok && out.res.status === 400; i++) {
    if (state.thinking) { state.thinking = false; out = await send(state); continue; }
    if (state.jsonMode) { state.jsonMode = false; out = await send(state); continue; }
    break;
  }

  if (!out.res.ok) {
    const err = (out.data && out.data.error) || {};
    const status = err.status || '';
    const daily = quotaIsDaily(out.data);
    let code = 'HTTP_' + out.res.status;
    if (status === 'RESOURCE_EXHAUSTED' || out.res.status === 429) code = 'QUOTA';
    if (status === 'UNAVAILABLE' || out.res.status === 503) code = 'BUSY';
    if (status === 'NOT_FOUND' || out.res.status === 404) code = 'NOT_FOUND';
    throw new LlmError(err.message || ('HTTP ' + out.res.status), {
      status: out.res.status, code, model,
      retryAfterMs: parseRetryAfterMs(out.data, out.res.headers),
      dailyQuota: daily,
    });
  }

  let cand = out.data && out.data.candidates && out.data.candidates[0];
  if (!cand) {
    const block = out.data && out.data.promptFeedback && out.data.promptFeedback.blockReason;
    throw new LlmError('Gemini không trả về nội dung' + (block ? ' (blockReason=' + block + ')' : ''), { status: out.res.status, code: 'EMPTY', model });
  }
  let text = ((cand.content && cand.content.parts) || []).map((p) => p.text || '').join('');

  if ((!text || cand.finishReason === 'MAX_TOKENS') && state.maxTokens < 32768) {
    state.maxTokens = Math.min(32768, state.maxTokens * 2);
    out = await send(state);
    cand = out.data && out.data.candidates && out.data.candidates[0];
    if (cand) text = ((cand.content && cand.content.parts) || []).map((p) => p.text || '').join('');
  }

  if (!text) throw new LlmError('Model trả về rỗng' + (cand && cand.finishReason ? ' (' + cand.finishReason + ')' : ''), { code: 'EMPTY', model });
  return text;
}

async function callOpenAI(llm, messages, json, model, timeoutMs) {
  const base = providerBase(llm);
  const body = {
    model,
    messages,
    temperature: typeof llm.temperature === 'number' ? llm.temperature : 0.2,
    max_tokens: llm.maxTokens || 8192,
    stream: false,
  };
  if (json) body.response_format = { type: 'json_object' };
  const { res, text: rawText } = await fetchTextWithTimeout(base + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + llm.apiKey },
    body: JSON.stringify(body),
  }, timeoutMs);
  const data = parseText(rawText);
  if (!res.ok) {
    const msg = (data && data.error && (data.error.message || data.error)) || ('HTTP ' + res.status);
    const code = res.status === 429 ? 'QUOTA' : (res.status === 404 ? 'NOT_FOUND' : 'HTTP_' + res.status);
    throw new LlmError(typeof msg === 'string' ? msg : JSON.stringify(msg), { status: res.status, code, model, retryAfterMs: parseRetryAfterMs(data, res.headers) });
  }
  const choice = data && data.choices && data.choices[0];
  return (choice && choice.message && choice.message.content) || '';
}

async function callOllama(llm, messages, model, timeoutMs) {
  const base = providerBase(llm);
  const { res, text: rawText } = await fetchTextWithTimeout(base + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages, stream: false, options: { temperature: typeof llm.temperature === 'number' ? llm.temperature : 0.2 } }),
  }, timeoutMs);
  const data = parseText(rawText);
  if (!res.ok || !data) throw new LlmError('Ollama HTTP ' + res.status, { status: res.status, code: 'HTTP_' + res.status, model });
  return (data.message && data.message.content) || '';
}

async function callAnthropic(llm, messages, model, timeoutMs) {
  const base = providerBase(llm);
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const rest = messages.filter((m) => m.role !== 'system').map((m) => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: m.content,
  }));
  const { res, text: rawText } = await fetchTextWithTimeout(base + '/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': llm.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model,
      max_tokens: llm.maxTokens || 8192,
      temperature: typeof llm.temperature === 'number' ? llm.temperature : 0.2,
      system: system || undefined,
      messages: rest,
    }),
  }, timeoutMs);
  const data = parseText(rawText);
  if (!res.ok) {
    const msg = (data && data.error && data.error.message) || ('HTTP ' + res.status);
    throw new LlmError(String(msg), { status: res.status, code: res.status === 429 ? 'QUOTA' : 'HTTP_' + res.status, model });
  }
  return ((data && data.content) || []).map((b) => b.text || '').join('');
}

/* ---------------- rotation ---------------- */

const FAST_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-3-flash-preview'];
const FALLBACK_MODELS = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.1-pro-preview', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemma-4-31b-it'];

function modelQueue(llm) {
  const raw = Array.isArray(llm.models) && llm.models.length
    ? llm.models
    : (llm.model ? [llm.model] : (['gemini', 'gemini_full'].indexOf(llm.provider || 'gemini') !== -1
      ? ((llm.provider === 'gemini_full') ? FALLBACK_MODELS : FAST_MODELS)
      : []));
  const seen = new Set();
  const out = [];
  for (const m of raw) {
    const id = String(m || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function cooldownFor(err) {
  if (err.dailyQuota) return 24 * 60 * 60 * 1000;      // hết quota NGÀY: đánh dấu chết 1 ngày
  if (err.code === 'QUOTA') return Math.max(err.retryAfterMs || 0, 60000);
  if (err.code === 'BUSY') return 90000;
  if (err.code === 'TIMEOUT') return 15 * 60000;
  if (err.code === 'NETWORK') return 30000;
  if (err.code === 'EMPTY') return 5 * 60000;
  if (err.code === 'NOT_FOUND' || err.code === 'HTTP_404') return 24 * 60 * 60 * 1000;
  if (err.code === 'HTTP_400' || err.code === 'HTTP_401' || err.code === 'HTTP_403') return 6 * 60 * 60 * 1000;
  return 5 * 60000;
}

/** Lỗi mà xoay sang model khác cũng không cứu được (sai key/quyền/tên model). */
function isTerminal(err) {
  return ['NOT_FOUND', 'HTTP_404', 'HTTP_400', 'HTTP_401', 'HTTP_403'].indexOf(err && err.code) !== -1;
}

async function handleChat(payload) {
  const llm = payload.llm || {};
  const messages = payload.messages || [];
  const provider = llm.provider || 'gemini';
  const timeoutMs = Number(llm.timeoutMs) || DEFAULT_TIMEOUT;

  try {
    const base = providerBase(llm);
    const origin = new URL(base).origin + '/*';
    const allowed = await chrome.permissions.contains({ origins: [origin] }).catch(() => true);
    if (!allowed) {
      return { ok: false, code: 'NEED_PERMISSION', error: 'Chưa cấp quyền truy cập ' + new URL(base).origin + '. Mở Cài đặt, bấm Lưu để cấp quyền.' };
    }

    await loadHealth();
    const queue = modelQueue(llm);
    const skipped = [];
    const attempts = [];

    for (const model of queue) {
      if (isCoolingDown(model)) { skipped.push(model); continue; }
      const t0 = Date.now();
      try {
        const run = () => {
          if (provider === 'gemini' || provider === 'gemini_full') return callGemini(llm, messages, !!payload.json, model, timeoutMs, schemaFor(payload));
          if (provider === 'anthropic') return callAnthropic(llm, messages, model, timeoutMs);
          if (provider === 'ollama') return callOllama(llm, messages, model, timeoutMs);
          return callOpenAI(llm, messages, !!payload.json, model, timeoutMs);
        };
        const text = await run();
        if (!text) throw new LlmError('Model trả về rỗng', { code: 'EMPTY', model });
        await markUp(model, Date.now() - t0);
        return { ok: true, text, model, attempts, skipped };
      } catch (e) {
        const err = e instanceof LlmError ? e : new LlmError(e.message || String(e), { model });
        attempts.push({ model, code: err.code, status: err.status, ms: Date.now() - t0, message: String(err.message).slice(0, 160) });
        await markDown(model, cooldownFor(err), err.code);
        if (isTerminal(err)) {
          return { ok: false, code: err.code, terminal: true, attempts, skipped, error: (err.message || 'Lỗi cấu hình AI') + ' — kiểm tra API key, Base URL và tên model trong Cài đặt.' };
        }
        // 429 hết quota ngày của model này -> thử model kế tiếp ngay
      }
    }

    const last = attempts[attempts.length - 1] || {};
    const allQuota = attempts.length > 0 && attempts.every((a) => a.code === 'QUOTA');
    return {
      ok: false,
      code: allQuota ? 'QUOTA_ALL' : (last.code || 'LLM_ERROR'),
      error: attempts.length
        ? 'Tất cả model đều lỗi. Cuối cùng: ' + (last.model || '') + ' — ' + (last.message || '')
        : 'Không còn model nào khả dụng (đang tạm nghỉ). Mở Cài đặt để xem/đặt lại.',
      attempts,
      skipped,
    };
  } catch (e) {
    return { ok: false, code: 'LLM_ERROR', error: (e && e.message) || String(e) };
  }
}

async function listGeminiModels(llm) {
  const base = providerBase(llm);
  const { res, text: rawText } = await fetchTextWithTimeout(base + '/models?pageSize=200', { headers: { 'x-goog-api-key': llm.apiKey } }, 20000);
  const data = parseText(rawText);
  if (!res.ok) {
    const err = (data && data.error) || {};
    throw new LlmError(err.message || ('HTTP ' + res.status), { status: res.status });
  }
  return ((data && data.models) || [])
    .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.indexOf('generateContent') !== -1)
    .map((m) => ({
      id: String(m.name || '').replace(/^models\//, ''),
      label: m.displayName || String(m.name || '').replace(/^models\//, ''),
      in: m.inputTokenLimit || null,
      out: m.outputTokenLimit || null,
    }));
}

async function handleListModels(payload) {
  const llm = (payload && payload.llm) || {};
  try {
    const base = providerBase(llm);
    const origin = new URL(base).origin + '/*';
    const allowed = await chrome.permissions.contains({ origins: [origin] }).catch(() => true);
    if (!allowed) return { ok: false, error: 'Chưa cấp quyền truy cập ' + new URL(base).origin + '.' };
    const models = await listGeminiModels(llm);
    return { ok: true, models };
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
}

async function handleBench(payload) {
  const llm = (payload && payload.llm) || {};
  const provider = (llm.provider || 'gemini') === 'gemini_full' ? 'gemini' : (llm.provider || 'gemini');
  const models = (payload && payload.models) || modelQueue(llm);
  const timeoutMs = Number(llm.timeoutMs) || 25000;
  const out = [];
  for (const model of models) {
    const t0 = Date.now();
    try {
      const msg = [{ role: 'user', content: 'Reply with the single word: OK' }];
      const text = provider === 'gemini'
        ? await callGemini(llm, msg, false, model, timeoutMs)
        : (provider === 'anthropic' ? await callAnthropic(llm, msg, model, timeoutMs)
          : (provider === 'ollama' ? await callOllama(llm, msg, model, timeoutMs) : await callOpenAI(llm, msg, false, model, timeoutMs)));
      out.push({ model, ok: !!text, ms: Date.now() - t0, code: 'OK' });
    } catch (e) {
      const err = e instanceof LlmError ? e : new LlmError(e.message || String(e), { model });
      out.push({ model, ok: false, ms: Date.now() - t0, code: err.code, message: String(err.message).slice(0, 140) });
    }
  }
  out.sort((a, b) => (Number(b.ok) - Number(a.ok)) || (a.ms - b.ms));
  return { ok: true, results: out };
}

async function handleHealth(payload) {
  await loadHealth();
  const now = Date.now();
  const items = Object.keys(health || {}).map((m) => ({
    model: m,
    coolingMs: Math.max(0, (health[m].until || 0) - now),
    reason: health[m].reason || '',
    fails: health[m].fails || 0,
    latency: health[m].latency || 0,
  })).sort((a, b) => b.coolingMs - a.coolingMs);
  return { ok: true, items, now };
}

async function handleResetHealth() {
  health = {};
  await saveHealth();
  return { ok: true };
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.type) return;
    const t = msg.type;
    if (t === 'llm/chat') { handleChat(msg.payload || {}).then(sendResponse); return true; }
    if (t === 'llm/listModels') { handleListModels(msg.payload || {}).then(sendResponse); return true; }
    if (t === 'llm/bench') { handleBench(msg.payload || {}).then(sendResponse); return true; }
    if (t === 'llm/health') { handleHealth(msg.payload || {}).then(sendResponse); return true; }
    if (t === 'llm/resetHealth') { handleResetHealth().then(sendResponse); return true; }
    if (t === 'openOptions') { chrome.runtime.openOptionsPage(); sendResponse({ ok: true }); return true; }
    if (t === 'ping') { sendResponse({ ok: true, version: chrome.runtime.getManifest().version }); return true; }
  });

  chrome.runtime.onInstalled.addListener((details) => {
    if (details.reason === 'install') chrome.runtime.openOptionsPage();
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { handleChat, handleListModels, handleBench, handleHealth, handleResetHealth, providerBase, modelQueue };
}
