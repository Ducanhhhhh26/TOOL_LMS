/* Rikkei LMS Auto Study - content script UI (panel) */
(function () {
  const LOAD_FLAG = '__lmsx_loaded_' + (chrome.runtime && chrome.runtime.id ? chrome.runtime.id : 'x');
  if (window[LOAD_FLAG]) return;
  window[LOAD_FLAG] = true;

  const Api = window.LmsApi;
  const AI = window.LmsAI;
  const Solver = window.LmsSolver;

  const host = document.createElement('div');
  host.id = 'lms-auto-host';
  try { host.dataset.extId = chrome.runtime.id; } catch (e) {}
  (document.body || document.documentElement).appendChild(host);
  const root = host.attachShadow({ mode: 'open' });

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = chrome.runtime.getURL('panel.css');
  root.appendChild(link);

  const wrap = document.createElement('div');
  wrap.className = 'lmsx';
  wrap.innerHTML = [
    '<button class="lmsx-launcher" id="launcher" title="LMS Auto Study" aria-label="Mở bảng điều khiển">',
    '  <svg class="lmsx-launcher-glyph" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
    '    <path d="M2.5 12.5h11"/><path d="M4.5 12.5V8.5"/><path d="M8 12.5V4"/><path d="M11.5 12.5V6.5"/>',
    '  </svg>',
    '  <svg class="lmsx-launcher-tick" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
    '    <path d="M3.5 8.5l3 3 6-7"/>',
    '  </svg>',
    '</button>',
    '<div class="lmsx-panel" id="panel" hidden>',
    '  <div class="lmsx-head">',
    '    <span class="lmsx-dot off" id="dot"></span>',
    '    <span class="lmsx-title">LMS Auto Study</span>',
    '    <span class="lmsx-spacer"></span>',
    '    <span class="lmsx-badge" id="llmBadge">AI</span>',
    '    <button class="lmsx-icon-btn" id="btnSettings" title="Cài đặt">&#9881;</button>',
    '    <button class="lmsx-icon-btn" id="btnClose" title="Đóng">&#10005;</button>',
    '  </div>',
    '  <div class="lmsx-body">',
    '    <div class="lmsx-col">',
    '      <span class="lmsx-label">Khóa học</span>',
    '      <select class="lmsx-select" id="courseSelect"><option value="">Đang tải danh sách khóa</option></select>',
    '    </div>',
    '    <div class="lmsx-row">',
    '      <button class="lmsx-btn primary" id="btnAll">Hoàn thành tất cả</button>',
    '      <button class="lmsx-btn" id="btnCourse">Khóa này</button>',
    '    </div>',
    '    <div class="lmsx-row">',
    '      <button class="lmsx-btn" id="btnLesson">Bài này</button>',
    '      <button class="lmsx-btn" id="btnSession">Session này</button>',
    '      <button class="lmsx-btn danger" id="btnStop" disabled>Dừng</button>',
    '    </div>',
    '    <div class="lmsx-row">',
    '      <button class="lmsx-btn primary" id="btnVideo">Chỉ video</button>',
    '      <select class="lmsx-select" id="videoScope" style="flex:1;height:32px">',
    '        <option value="auto">Phạm vi: tự động</option>',
    '        <option value="lesson">chỉ bài đang mở</option>',
    '        <option value="session">session đang mở</option>',
    '        <option value="course">cả khoá này</option>',
    '      </select>',
    '    </div>',
    '    <div class="lmsx-row">',
    '      <button class="lmsx-btn" id="btnPrefetch">Tải trước đề</button>',
    '      <button class="lmsx-btn" id="btnPreanswer">Giải trước</button>',
    '    </div>',
    '    <div class="lmsx-row">',
    '      <button class="lmsx-btn danger" id="btnUnlock">Mở khoá thực hành</button>',
    '    </div>',
    '    <div class="lmsx-activity" id="activity">Sẵn sàng.</div>',
    '    <div class="lmsx-stats" id="stats"></div>',
    '    <div class="lmsx-stats" id="modelStats" style="cursor:pointer" title="Chi tiết model"></div>',
    '    <div class="lmsx-log" id="log"></div>',
    '    <div class="lmsx-note" id="note">Video tự đánh dấu đã xem và tự dò đáp án. Bài đọc và quiz cần API key AI (Cài đặt).</div>',
    '  </div>',
    '</div>',
  ].join('\n');
  root.appendChild(wrap);

  const q = (sel) => wrap.querySelector(sel);

  /** Gắn listener an toàn: nếu element không tồn tại thì cảnh báo thay vì crash toàn bộ panel. */
  function on(el2, ev, fn) {
    if (!el2) { console.warn('[LMS-AUTO] thiếu element cho event', ev); return; }
    el2.addEventListener(ev, fn);
  }

  const el = {
    launcher: q('#launcher'),
    panel: q('#panel'),
    dot: q('#dot'),
    badge: q('#llmBadge'),
    btnSettings: q('#btnSettings'),
    btnClose: q('#btnClose'),
    courseSelect: q('#courseSelect'),
    btnAll: q('#btnAll'),
    btnCourse: q('#btnCourse'),
    btnLesson: q('#btnLesson'),
    btnSession: q('#btnSession'),
    btnPrefetch: q('#btnPrefetch'),
    btnPreanswer: q('#btnPreanswer'),
    btnVideo: q('#btnVideo'),
    videoScope: q('#videoScope'),
    btnUnlock: q('#btnUnlock'),
    btnStop: q('#btnStop'),
    activity: q('#activity'),
    stats: q('#stats'),
    modelStats: q('#modelStats'),
    log: q('#log'),
  };

  function setActivity(text) {
    if (el.activity) el.activity.textContent = text || '';
  }

  function logLine(level, text) {
    const div = document.createElement('div');
    div.className = 'lmsx-line ' + (level || 'info');
    const t = new Date();
    const ts = String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0') + ':' + String(t.getSeconds()).padStart(2, '0');
    div.textContent = '[' + ts + '] ' + text;
    el.log.appendChild(div);
    while (el.log.childElementCount > 500) el.log.removeChild(el.log.firstElementChild);
    el.log.scrollTop = el.log.scrollHeight;
    if (level === 'info' || level === 'ok' || level === 'warn' || level === 'error') setActivity(text);
  }

  let statNodes = null;
  function buildStats() {
    el.stats.replaceChildren();
    statNodes = {};
    for (const key of ['lessonsDone', 'video', 'reading', 'quiz', 'failed']) {
      const chip = document.createElement('span');
      chip.className = 'lmsx-chip';
      chip.append(document.createTextNode(({ lessonsDone: 'bài', video: 'video', reading: 'đọc', quiz: 'quiz', failed: 'lỗi' })[key] + ' '));
      const b = document.createElement('b');
      b.textContent = '0';
      chip.appendChild(b);
      el.stats.appendChild(chip);
      statNodes[key] = b;
    }
  }

  function renderStats(st) {
    if (!statNodes) buildStats();
    const s = (st && st.stats) || {};
    for (const key of Object.keys(statNodes)) {
      const next = String(s[key] || 0);
      if (statNodes[key].textContent !== next) statNodes[key].textContent = next;
    }
  }

  function setRunning(running) {
    el.btnAll.disabled = running;
    el.btnCourse.disabled = running;
    el.btnLesson.disabled = running;
    el.btnStop.disabled = !running;
    el.launcher.classList.toggle('busy', !!running);
    el.dot.classList.toggle('off', !running);
  }

  async function refreshLLMBadge() {
    const s = await AI.getSettings();
    const ok = AI.hasKey(s);
    el.badge.textContent = ok ? 'AI ' + (s.llm.model || 'ok') : 'AI chưa cấu hình';
    el.badge.className = 'lmsx-badge' + (ok ? ' ok' : '');
    el.badge.title = ok ? 'Nhà cung cấp: ' + s.llm.provider : 'Mở Cài đặt để nhập API key';
  }

  let coursesLoaded = false;
  async function loadCourses(force) {
    if (coursesLoaded && !force) return;
    try {
      const list = await Api.courses();
      el.courseSelect.replaceChildren(new Option('Chọn khóa học', ''));
      for (const c of list) {
        const label = (c.courseCode ? '[' + c.courseCode + '] ' : '') + String(c.name || '');
        el.courseSelect.add(new Option(label, String(c.id)));
      }
      coursesLoaded = true;
      const ctx = Solver.getContextFromUrl();
      if (ctx && ctx.courseId) el.courseSelect.value = ctx.courseId;
      logLine('info', 'Đã tải ' + list.length + ' khóa học.');
    } catch (e) {
      el.courseSelect.replaceChildren(new Option('Lỗi tải khóa học', ''));
      logLine('error', 'Không tải được danh sách khóa: ' + e.message);
    }
  }

  Solver.onLog = (level, text) => logLine(level, text);
  Solver.onState = (st) => {
    renderStats(st);
    setRunning(!!st.running);
    if (!st.running) setActivity('Sẵn sàng.');
  };

  on(el.launcher, 'click', () => {
    el.panel.hidden = !el.panel.hidden;
    if (!el.panel.hidden) {
      loadCourses(false);
      refreshLLMBadge().catch(() => {});
      startHealthPoll();
      renderStats(Solver.state());
      setRunning(Solver.running);
    }
  });

  on(el.btnClose, 'click', () => { el.panel.hidden = true; stopHealthPoll(); });

  on(el.btnSettings, 'click', () => {
    chrome.runtime.sendMessage({ type: 'openOptions' });
  });

  on(el.btnAll, 'click', () => {
    Solver.start({ type: 'all' }).catch((e) => logLine('error', e.message));
  });

  on(el.btnCourse, 'click', () => {
    const courseId = el.courseSelect.value || (Solver.getContextFromUrl() || {}).courseId;
    if (!courseId) { logLine('warn', 'Hãy chọn một khóa học trước.'); return; }
    Solver.start({ type: 'course', courseId }).catch((e) => logLine('error', e.message));
  });

  on(el.btnLesson, 'click', () => {
    const ctx = Solver.getContextFromUrl();
    if (!ctx || !ctx.lessonId) { logLine('warn', 'Hãy mở một bài học (URL dạng /courses/<id>/lessons/<id>) rồi bấm lại.'); return; }
    Solver.start({ type: 'lesson', lessonId: ctx.lessonId }).catch((e) => logLine('error', e.message));
  });

  on(el.btnPrefetch, 'click', () => {
    const courseId = el.courseSelect.value || (Solver.getContextFromUrl() || {}).courseId;
    if (!courseId) { logLine('warn', 'Hãy chọn một khoá học trước.'); return; }
    Solver.start({ type: 'prefetch', courseId }).catch((e) => logLine('error', e.message));
  });

  on(el.btnPreanswer, 'click', () => Solver.start({ type: 'preanswer' }).catch((e) => logLine('error', e.message)));

  on(el.btnVideo, 'click', () => {
    const ctx = Solver.getContextFromUrl() || {};
    const courseId = el.courseSelect.value || ctx.courseId;
    let scope = el.videoScope.value;
    if (scope === 'auto') scope = ctx.lessonId ? 'lesson' : 'session';
    if (scope === 'lesson' && !ctx.lessonId) { logLine('warn', 'Mở một bài học trước, hoặc đổi phạm vi.'); return; }
    if (scope !== 'lesson' && !courseId) { logLine('warn', 'Chọn một khoá học trước.'); return; }
    logLine('info', 'Chỉ video, phạm vi: ' + scope);
    Solver.start({ type: 'video', scope, lessonId: ctx.lessonId, courseId }).catch((e) => logLine('error', e.message));
  });

  on(el.btnSession, 'click', () => {
    const courseId = el.courseSelect.value || (Solver.getContextFromUrl() || {}).courseId;
    if (!courseId) { logLine('warn', 'Chọn một khoá học trước.'); return; }
    Solver.start({ type: 'session', courseId }).catch((e) => logLine('error', e.message));
  });

  on(el.btnUnlock, 'click', () => {
    const courseId = el.courseSelect.value || (Solver.getContextFromUrl() || {}).courseId;
    if (!courseId) { logLine('warn', 'Chọn một khoá học trước.'); return; }
    if (!confirm('Nộp bài thực hành bằng link trống để mở khoá session tiếp theo?\n\nThao tác này tạo bản ghi nộp bài trên server với nội dung rỗng.')) return;
    Solver.start({ type: 'unlock', courseId }).catch((e) => logLine('error', e.message));
  });

  on(el.btnStop, 'click', () => Solver.stop());

  // Nếu tab bị reload/đóng khi đang chạy thì lưu cờ để lần sau biết mà cảnh báo
  window.addEventListener('beforeunload', () => {
    if (Solver.running) {
      try { sessionStorage.setItem('lmsx:interrupted', String(Date.now())); } catch (e) {}
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) refreshLLMBadge();
  });

  try {
    const interrupted = sessionStorage.getItem('lmsx:interrupted');
    if (interrupted) {
      sessionStorage.removeItem('lmsx:interrupted');
      logLine('warn', 'Lượt chạy trước bị ngắt (tab bị reload hoặc đóng). Bấm lại nút để tiếp tục.');
    }
  } catch (e) {}

  async function refreshModelStats() {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'llm/health', payload: {} });
      if (!res || !res.ok) return;
      const cooling = (res.items || []).filter((x) => x.coolingMs > 0);
      const ready = (res.items || []).filter((x) => x.coolingMs <= 0 && x.reason === 'ok');
      const el2 = el.modelStats;
      if (!el2) return;
      el2.innerHTML = cooling.length
        ? '<span class="lmsx-chip">model nghỉ <b>' + cooling.length + '</b></span><span class="lmsx-chip">sẵn sàng <b>' + ready.length + '</b></span>'
        : (ready.length ? '<span class="lmsx-chip">model sẵn sàng <b>' + ready.length + '</b></span>' : '');
      el2.title = cooling.map((x) => x.model + ', nghỉ ' + Math.ceil(x.coolingMs / 1000) + 's (' + x.reason + ')').join('\n') || 'Chưa có dữ liệu model';
    } catch (e) {}
  }

  renderStats(Solver.state());
  refreshModelStats().catch(() => {});
  let healthTimer = null;
  const startHealthPoll = () => {
    if (healthTimer) return;
    healthTimer = setInterval(() => {
      if (document.hidden) return;
      if (el.panel.hidden) return;
      refreshModelStats().catch(() => {});
    }, 20000);
  };
  const stopHealthPoll = () => { if (healthTimer) { clearInterval(healthTimer); healthTimer = null; } };
  window.addEventListener('pagehide', stopHealthPoll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopHealthPoll(); else if (!el.panel.hidden) startHealthPoll(); });
  setRunning(false);
  refreshLLMBadge().catch(() => {});

  console.log('[LMS-AUTO] content script ready', location.href);
})();
