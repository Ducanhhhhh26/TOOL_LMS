/* Rikkei LMS Auto Study - options page */
const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-3-flash-preview'];
const GEMINI_MODELS_FULL = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.1-pro-preview', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemma-4-31b-it'];

const PROVIDER_PRESET = {
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', models: GEMINI_MODELS },
  gemini_full: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', models: GEMINI_MODELS_FULL },
  openai: { baseUrl: 'https://api.openai.com/v1', models: ['gpt-4.1', 'gpt-4.1-mini'] },
  anthropic: { baseUrl: 'https://api.anthropic.com', models: ['claude-3-5-haiku-latest', 'claude-3-5-sonnet-latest'] },
  ollama: { baseUrl: 'http://127.0.0.1:11434', models: ['qwen2.5:7b', 'llama3.1:8b'] },
};

const DEFAULTS = {
  llm: {
    enabled: true,
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4.1',
    models: ['gpt-4.1', 'gpt-4.1-mini'],
    timeoutMs: 25000,
    thinkingOff: true,
    temperature: 0.2,
    maxTokens: 8192,
  },
  run: { doVideo: true, doReading: true, doQuiz: true, watchPercent: 100, skipCompleted: true, stopWhenLocked: true, delayMs: 350, readingTries: 3, quizRetries: 1, oracle: true, harvest: true, dryRun: false },
};

const $ = (id) => document.getElementById(id);

function merge(base, patch) {
  const out = JSON.parse(JSON.stringify(base));
  for (const k of Object.keys(patch || {})) {
    const v = patch[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = merge(out[k] || {}, v);
    else out[k] = v;
  }
  return out;
}

function setStatus(text, cls) {
  for (const id of ['status', 'status2']) {
    const el = $(id);
    el.textContent = text;
    el.className = 'status ' + (cls || '');
  }
}

async function load() {
  const got = await chrome.storage.local.get(['settings']);
  const s = merge(DEFAULTS, got.settings || {});
  $('provider').value = s.llm.provider;
  const list = (Array.isArray(s.llm.models) && s.llm.models.length) ? s.llm.models : (s.llm.model ? [s.llm.model] : []);
  $('models').value = list.join('\n');
  $('baseUrl').value = s.llm.baseUrl || '';
  $('apiKey').value = s.llm.apiKey || '';
  $('temperature').value = s.llm.temperature;
  $('maxTokens').value = s.llm.maxTokens;
  $('timeoutMs').value = s.llm.timeoutMs || 25000;
  $('thinkingOff').checked = s.llm.thinkingOff !== false;
  $('watchPercent').value = s.run.watchPercent;
  $('delayMs').value = s.run.delayMs;
  $('readingTries').value = s.run.readingTries;
  $('quizRetries').value = s.run.quizRetries;
  $('harvestBudget').value = s.run.harvestBudget != null ? s.run.harvestBudget : 12;
  $('prefetchConcurrency').value = s.run.prefetchConcurrency != null ? s.run.prefetchConcurrency : 4;
  $('unlockPlaceholderUrl').value = s.run.unlockPlaceholderUrl != null ? s.run.unlockPlaceholderUrl : '   ';
  $('doVideo').checked = !!s.run.doVideo;
  $('doReading').checked = !!s.run.doReading;
  $('doQuiz').checked = !!s.run.doQuiz;
  $('skipCompleted').checked = !!s.run.skipCompleted;
  $('stopWhenLocked').checked = !!s.run.stopWhenLocked;
  $('oracle').checked = s.run.oracle !== false;
  $('harvest').checked = s.run.harvest !== false;
  $('dryRun').checked = !!s.run.dryRun;
  await refreshBankInfo();
  return s;
}

function collect() {
  return {
    llm: {
      enabled: true,
      provider: $('provider').value,
      model: ($('models').value.split('\n').map((x) => x.trim()).filter(Boolean)[0] || ''),
      models: $('models').value.split('\n').map((x) => x.trim()).filter(Boolean),
      timeoutMs: Number($('timeoutMs').value) || 25000,
      thinkingOff: $('thinkingOff').checked,
      baseUrl: $('baseUrl').value.trim(),
      apiKey: $('apiKey').value.trim(),
      temperature: Number($('temperature').value) || 0.2,
      maxTokens: Number($('maxTokens').value) || 8192,
    },
    run: {
      doVideo: $('doVideo').checked,
      doReading: $('doReading').checked,
      doQuiz: $('doQuiz').checked,
      watchPercent: Number($('watchPercent').value) || 100,
      delayMs: Number($('delayMs').value) || 350,
      readingTries: Number($('readingTries').value) || 3,
      quizRetries: Number($('quizRetries').value) || 1,
      harvestBudget: Number.isFinite(Number($('harvestBudget').value)) ? Number($('harvestBudget').value) : 12,
      prefetchConcurrency: Math.max(1, Math.min(6, Number($('prefetchConcurrency').value) || 4)),
      unlockPlaceholderUrl: $('unlockPlaceholderUrl').value,
      skipCompleted: $('skipCompleted').checked,
      stopWhenLocked: $('stopWhenLocked').checked,
      oracle: $('oracle').checked,
      harvest: $('harvest').checked,
      dryRun: $('dryRun').checked,
    },
  };
}

async function save() {
  const settings = collect();
  try {
    const base = settings.llm.baseUrl || PROVIDER_PRESET[settings.llm.provider].baseUrl;
    const granted = await chrome.permissions.request({ origins: [new URL(base).origin + '/*'] });
    if (!granted) return setStatus('Chưa lưu vì thiếu quyền truy cập API.', 'err');
  } catch (e) {
    return setStatus('Chưa lưu cài đặt. ' + e.message, 'err');
  }
  await chrome.storage.local.set({ settings });
  setStatus('Đã lưu cài đặt (đã cấp quyền gọi API).', 'ok');
}

async function test() {
  setStatus('Đang kiểm tra...', '');
  const settings = collect();
  const res = await chrome.runtime.sendMessage({
    type: 'llm/chat',
    payload: { messages: [{ role: 'user', content: 'Trả lời đúng một từ: OK' }], json: false, llm: settings.llm },
  });
  if (res && res.ok) setStatus('Kết nối OK: "' + String(res.text).trim().slice(0, 40) + '"', 'ok');
  else setStatus('Lỗi: ' + ((res && res.error) || 'không rõ'), 'err');
}

async function askPermission() {
  const settings = collect();
  let origin;
  try {
    origin = new URL(settings.llm.baseUrl || 'https://api.openai.com/v1').origin + '/*';
  } catch (e) {
    setStatus('Base URL không hợp lệ.', 'err');
    return;
  }
  const granted = await chrome.permissions.request({ origins: [origin] });
  setStatus(granted ? 'Đã cấp quyền cho ' + origin : 'Bạn đã từ chối quyền truy cập ' + origin, granted ? 'ok' : 'err');
}

async function readBank(name) {
  const all = await chrome.storage.local.get(null);
  const pre = name + '::';
  const out = {};
  for (const k of Object.keys(all)) if (k.startsWith(pre)) out[k.slice(pre.length)] = all[k];
  return out;
}

async function clearBank(name) {
  const all = await chrome.storage.local.get(null);
  const pre = name + '::';
  const keys = Object.keys(all).filter((k) => k.startsWith(pre));
  if (keys.length) await chrome.storage.local.remove(keys);
  return keys.length;
}

async function writeBank(name, map) {
  const patch = {};
  for (const [k, v] of Object.entries(map || {})) patch[name + '::' + k] = v;
  if (Object.keys(patch).length) await chrome.storage.local.set(patch);
}

async function migrateLegacyBank() {
  const legacy = await chrome.storage.local.get(['cache_quiz', 'cache_video', 'cache_reading']);
  const names = ['cache_quiz', 'cache_video', 'cache_reading'];
  const patch = {};
  const toRemove = [];
  for (const n of names) {
    const old = legacy[n];
    if (!old || typeof old !== 'object') continue;
    for (const [k, v] of Object.entries(old)) {
      patch[n + '::' + k] = { ids: Array.isArray(v) ? v : (v && v.ids) || [], src: 'legacy', at: 0 };
    }
    toRemove.push(n);
  }
  if (Object.keys(patch).length) await chrome.storage.local.set(patch);
  if (toRemove.length) await chrome.storage.local.remove(toRemove);
  return { migrated: Object.keys(patch).length, removed: toRemove.length };
}

async function refreshBankInfo() {
  const [q, v, r] = await Promise.all([readBank('cache_quiz'), readBank('cache_video'), readBank('cache_reading')]);
  const el = $('bankInfo');
  if (el) el.textContent = 'Ngân hàng đáp án: ' + Object.keys(q).length + ' quiz, ' + Object.keys(v).length + ' video, ' + Object.keys(r).length + ' bài đọc.';
}

document.addEventListener('DOMContentLoaded', async () => {
  try { await migrateLegacyBank(); } catch (e) {}
  await load();
  $('btnSave').addEventListener('click', save);
  $('btnSave2').addEventListener('click', save);
  $('btnTest').addEventListener('click', test);
  let availableModels = [];

  function rankModels(ids) {
    const score = (id) => {
      const s = String(id);
      let n = 0;
      const major = s.match(/^gemini-(\d+(?:\.\d+)?)/);
      if (major) n += parseFloat(major[1]) * 100;
      if (/pro/.test(s)) n += 60;
      if (/hydrogen|neon|carbon|argon/.test(s)) n += 55;
      if (/flash/.test(s)) n += 30;
      if (/lite/.test(s)) n -= 60;
      if (/tts|image|transcribe|lyria|robotics|computer-use|deep-research|antigravity|omni/.test(s)) n -= 500;
      return n;
    };
    return ids.slice().sort((a, b) => score(b) - score(a));
  }

  $('btnListModels').addEventListener('click', async () => {
    setStatus('Đang tải danh sách model...', '');
    const settings = collect();
    await chrome.storage.local.set({ settings });
    const res = await chrome.runtime.sendMessage({ type: 'llm/listModels', payload: { llm: settings.llm } });
    if (!res || !res.ok) {
      setStatus('Lỗi: ' + ((res && res.error) || 'không rõ') + ' — nhớ bấm Lưu để cấp quyền trước.', 'err');
      return;
    }
    availableModels = (res.models || []).map((m) => m.id);
    $('modelStatus').textContent = 'Tìm thấy ' + availableModels.length + ' model: ' + availableModels.slice(0, 8).join(', ') + (availableModels.length > 8 ? '...' : '');
    setStatus('Đã tải ' + availableModels.length + ' model. Bấm "Điền thứ tự gợi ý" để xếp hạng.', 'ok');
  });

  $('btnFillModels').addEventListener('click', async () => {
    if (!availableModels.length) {
      const settings = collect();
      const res = await chrome.runtime.sendMessage({ type: 'llm/listModels', payload: { llm: settings.llm } });
      if (!res || !res.ok) { setStatus('Lỗi tải model: ' + ((res && res.error) || '?'), 'err'); return; }
      availableModels = (res.models || []).map((m) => m.id);
    }
    const ranked = rankModels(availableModels).filter((id) => !/embedding|aqa|tts|image|transcribe|lyria|robotics|computer-use|deep-research|antigravity|omni/i.test(id));
    $('models').value = ranked.join('\n');
    setStatus('Đã điền ' + ranked.length + ' model theo thứ tự mạnh → nhẹ. Bấm Lưu.', 'ok');
  });

  $('btnBench').addEventListener('click', async () => {
    const settings = collect();
    if (!settings.llm.models.length) { setStatus('Chưa có model nào trong danh sách.', 'err'); return; }
    setStatus('Đang đo ' + settings.llm.models.length + ' model (có thể mất vài chục giây)...', '');
    const res = await chrome.runtime.sendMessage({ type: 'llm/bench', payload: { llm: settings.llm, models: settings.llm.models } });
    if (!res || !res.ok) { setStatus('Lỗi: ' + ((res && res.error) || '?'), 'err'); return; }
    const okList = rankModels(res.results.filter((r) => r.ok).map((r) => r.model));
    const badList = res.results.filter((r) => !r.ok);
    $('models').value = okList.concat(badList.map((r) => r.model)).join('\n');
    $('modelStatus').replaceChildren();
    for (const r of res.results) {
      const row = document.createElement('div');
      row.textContent = (r.ok ? 'được ' : 'lỗi ') + r.model + ', ' + r.ms + 'ms' + (r.ok ? '' : ' (' + r.code + ')');
      $('modelStatus').appendChild(row);
    }
    setStatus('Xong: ' + okList.length + ' model chạy được, ' + badList.length + ' lỗi. Đã xếp model chạy nhanh lên đầu.', okList.length ? 'ok' : 'err');
  });

  $('btnHealth').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ type: 'llm/health', payload: {} });
    if (!res || !res.ok) { setStatus('Lỗi đọc trạng thái.', 'err'); return; }
    if (!res.items.length) { $('modelStatus').textContent = 'Chưa có dữ liệu model.'; return; }
    $('modelStatus').replaceChildren();
    for (const x of res.items) {
      const row = document.createElement('div');
      row.textContent = x.model + ', ' + (x.coolingMs > 0 ? 'nghỉ ' + Math.ceil(x.coolingMs / 1000) + 's (' + x.reason + ')' : 'sẵn sàng' + (x.latency ? ', ' + x.latency + 'ms' : ''));
      $('modelStatus').appendChild(row);
    }
  });

  $('btnResetHealth').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'llm/resetHealth', payload: {} });
    $('modelStatus').textContent = 'Đã đặt lại trạng thái model.';
    setStatus('Đã đặt lại trạng thái model.', 'ok');
  });

  $('btnPerm').addEventListener('click', askPermission);
  $('btnReset').addEventListener('click', async () => {
    await chrome.storage.local.set({ settings: DEFAULTS });
    await load();
    setStatus('Đã khôi phục mặc định.', 'ok');
  });
  $('btnClearCache').addEventListener('click', async () => {
    await Promise.all(['cache_video', 'cache_quiz', 'cache_reading'].map((n) => clearBank(n)));
    setStatus('Đã xoá cache đáp án.', 'ok');
    await refreshBankInfo();
  });

  $('btnExportPrefetch').addEventListener('click', async () => {
    const got = await chrome.storage.local.get(['prefetch_dump']);
    if (!got.prefetch_dump) { setStatus('Chưa có dữ liệu tải trước. Bấm "Tải trước đề" trên panel trước.', 'err'); return; }
    const blob = new Blob([JSON.stringify(got.prefetch_dump, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'lms-prefetch-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    setStatus('Đã xuất đề đã tải trước (' + (got.prefetch_dump.lessons || []).length + ' bài).', 'ok');
  });

  $('btnExportBank').addEventListener('click', async () => {
    const got = await chrome.storage.local.get(['cache_quiz', 'cache_video']);
    const blob = new Blob([JSON.stringify({ cache_quiz: got.cache_quiz || {}, cache_video: got.cache_video || {}, cache_reading: got.cache_reading || {} }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'lms-answer-bank.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });

  $('btnImportBank').addEventListener('click', () => $('importFile').click());

  $('importFile').addEventListener('change', async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      await Promise.all([
        writeBank('cache_quiz', data.cache_quiz),
        writeBank('cache_video', data.cache_video),
        writeBank('cache_reading', data.cache_reading),
      ]);
      setStatus('Đã nhập ngân hàng đáp án.', 'ok');
      await refreshBankInfo();
    } catch (e) {
      setStatus('File không hợp lệ: ' + e.message, 'err');
    }
  });


  $('btnGPT').addEventListener('click', () => {
    $('provider').value = 'openai';
    $('provider').dispatchEvent(new Event('change'));
    $('apiKey').focus();
  });
  $('provider').addEventListener('change', () => {
    $('apiKey').value = '';
    const p = $('provider').value;
    const preset = PROVIDER_PRESET[p];
    if (!preset) return;
    $('baseUrl').value = preset.baseUrl;
    $('models').value = preset.models.join('\n');
    if (p === 'ollama') $('apiKey').placeholder = 'không cần với Ollama';
    else $('apiKey').placeholder = 'sk-... / AIza...';
    setStatus('Đã chuyển sang ' + p + ': base URL + ' + preset.models.length + ' model điền sẵn. Nhập API key rồi bấm Lưu.', 'ok');
  });
});
