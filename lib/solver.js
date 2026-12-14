/* Rikkei LMS Auto Study - automation engine */
(function () {
  const U = window.LmsUtil;
  const Api = window.LmsApi;
  const AI = window.LmsAI;

  const CACHE_VIDEO = 'cache_video';
  const CACHE_QUIZ = 'cache_quiz';
  const CACHE_READING = 'cache_reading';

  // Khoá ngân hàng đáp án: nội dung câu + nội dung các phương án (ổn định, tránh trùng)
  function questionKey(prefix, q) {
    const opts = (q.options || []).map((o) => U.stripHtml(o.content || o._id)).join('|');
    return prefix + U.hash(U.stripHtml(q.content) + '#' + opts);
  }

  /**
   * Bank đáp án: nạp MỘT lần vào RAM mỗi lượt chạy, ghi gộp khi kết thúc.
   * Trước đây mỗi lần đọc là storage.local.get(null) — quét toàn bộ storage
   * (kể cả prefetch_dump nhiều MB) trong vòng lặp từng câu → O(n²) mỗi bài.
   * Mỗi entry lưu kèm nguồn để không tin đáp án AI chưa kiểm chứng (#2).
   */
  // Shape DUY NHẤT của một bài trong prefetch_dump (producer và consumer dùng chung)
  const dumpVideoQs = (l) => (l && (l.videoQuestions || (l.video && l.video.questions))) || [];
  const dumpReadingQs = (l) => (l && (l.readingQuestions || (l.reading && l.reading.questions))) || [];
  const dumpQuizQs = (l) => (l && l.quiz && Array.isArray(l.quiz.questions) ? l.quiz.questions : []);
  const dumpName = (l) => (l && (l.lessonName || l.name || l.lessonId)) || 'bài';
  const clampWatch = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(1, Math.min(100, Math.round(n))) : 100;
  };

  const Cache = {
    _map: new Map(),
    _dirty: new Map(),

    prefix(name) { return name + '::'; },

    async load(name) {
      if (this._map.has(name)) return this._map.get(name);
      const pre = this.prefix(name);
      const all = await chrome.storage.local.get(null);
      const m = new Map();
      for (const k of Object.keys(all)) {
        if (!k.startsWith(pre)) continue;
        const v = all[k];
        m.set(k.slice(pre.length), v && v.ids ? v : { ids: v, src: 'legacy', at: 0 });
      }
      this._map.set(name, m);
      return m;
    },

    async get(name) {
      const m = await this.load(name);
      const out = {};
      for (const [k, v] of m) out[k] = v && v.ids ? v.ids : v;
      return out;
    },

    /** Ghi vào RAM + đánh dấu dirty. src: 'oracle' (đã verify) | 'ai' (chưa verify). */
    async put(name, key, ids, src) {
      const m = await this.load(name);
      m.set(key, { ids: Array.isArray(ids) ? ids.slice() : ids, src: src || 'ai', at: Date.now() });
      this._dirty.set(this.prefix(name) + key, m.get(key));
    },

    /** Chỉ trả đáp án đã được xác minh (không lấy đáp án AI chưa kiểm chứng). */
    async getVerified(name, key) {
      const m = await this.load(name);
      const v = m.get(key);
      return v && v.ids && (v.src === 'oracle' || v.src === 'legacy') ? v.ids : null;
    },

    async getAny(name, key) {
      const m = await this.load(name);
      const v = m.get(key);
      return v && v.ids ? v.ids : null;
    },

    async flush() {
      if (!this._dirty.size) return 0;
      const patch = Object.fromEntries(this._dirty);
      this._dirty.clear();
      await chrome.storage.local.set(patch);
      return Object.keys(patch).length;
    },

    invalidate(name) { this._map.delete(name); },
  };

  const Solver = {
    running: false,
    stopFlag: false,
    opts: null,
    onLog: null,
    onState: null,
    stats: null,

    log(level, text) {
      if (this.onLog) this.onLog(level, text);
      if (level === 'error') console.warn('[LMS-AUTO]', text);
      else console.log('[LMS-AUTO]', text);
    },

    state() {
      return Object.assign({ running: this.running, stats: this.stats }, {});
    },

    emit() {
      if (this.onState) this.onState(this.state());
    },

    resetStats() {
      this.stats = { lessonsDone: 0, video: 0, reading: 0, quiz: 0, skipped: 0, failed: 0, total: 0, current: '' };
    },

    bump(key, n) {
      this.stats[key] = (this.stats[key] || 0) + (n === undefined ? 1 : n);
      this.emit();
    },

    async delay(extra) {
      const base = (this.opts && this.opts.delayMs) || 300;
      await U.sleep(U.jitter(base) + (extra || 0));
    },

    /** Chạy fn với retry cho lỗi mạng/timeout (không retry với 4xx nghiệp vụ). */
    async withRetry(fn, label, attempts) {
      const max = Math.max(1, Number(attempts) || 3);
      let lastErr = null;
      for (let i = 0; i < max; i++) {
        try {
          return await fn();
        } catch (e) {
          lastErr = e;
          const retryable = e && (e.code === 'NETWORK' || e.code === 'TIMEOUT' || (e.status >= 500 && e.status < 600));
          if (!retryable || i === max - 1) throw e;
          const wait = 1200 * Math.pow(2, i);
          this.log('warn', '  ' + (label || 'request') + ' lỗi (' + (e.message || e) + ') — thử lại sau ' + Math.round(wait / 1000) + 's');
          await U.sleep(wait);
        }
      }
      throw lastErr;
    },

    stop() {
      this.stopFlag = true;
      this.log('warn', 'Đã yêu cầu dừng, chờ bước hiện tại kết thúc...');
    },

    getContextFromUrl() {
      const m = location.pathname.match(/\/courses\/([\w-]{8,})(?:\/lessons\/([\w-]{8,}))?/i);
      if (!m) return null;
      return { courseId: m[1], lessonId: m[2] || null };
    },

    /* ---------------------------------------------------------------- run */

    async start(job) {
      if (this.running) {
        this.log('warn', 'Đang chạy rồi.');
        return;
      }
      this.running = true;                 // đặt NGAY, trước mọi await (chống double-click)
      this.stopFlag = false;
      try {
        this.opts = await AI.getSettings().then((s) => s.run);
      } catch (e) {
        this.running = false;
        throw e;
      }
      this.resetStats();
      try {
        const llm = (await AI.getSettings()).llm;
        this.log('info', '[cấu hình] model: ' + (llm.models || [llm.model]).slice(0, 3).join(' → ') + ' | maxTokens: ' + (llm.maxTokens || 8192) + ' | timeout: ' + (llm.timeoutMs || 25000) + 'ms');
      } catch (e) {}
      this.oracleBlocked = false;
      AI.onProgress = (msg) => this.log('info', '  ' + msg);
      this.emit();
      const t0 = Date.now();
      try {
        if (this.opts.dryRun) this.log('warn', 'CHẾ ĐỘ THỬ (dry-run): chỉ đọc dữ liệu, không nộp bài.');
        if (job.type === 'preanswer') {
          const got = await chrome.storage.local.get(['prefetch_dump']);
          const dump = (got && got.prefetch_dump) || { lessons: [] };
          if (!dump.lessons || !dump.lessons.length) { this.log('error', 'Chưa có dữ liệu tải trước — bấm "Tải trước đề" trước.'); return; }
          await this.preanswerDump(dump);
          return;
        }
        if (job.type === 'unlock') {
          const got = await AI.getSettings();
          const url = got.run.unlockPlaceholderUrl || '   ';
          const r = await this.unlockSessions(job.courseId, url);
          this.log('info', 'Mở khoá: ' + r.done + ' block, ' + r.blocked + ' session bị chặn.');
          return;
        }
        if (job.type === 'prefetch') {
          const dump = await this.prefetchCourse(job.courseId);
          await chrome.storage.local.set({ prefetch_dump: { courseId: job.courseId, at: Date.now(), lessons: dump } });
          this.log('ok', 'Đã tải đề của ' + dump.length + ' bài — lưu vào prefetch_dump.');
          return;
        }
        if (job.type === 'video') await this.runVideoOnly(job);
        else if (job.type === 'session') await this.runSession(job.courseId, job.sessionId);
        else if (job.type === 'lesson') await this.runSingleLesson(job.lessonId);
        else if (job.type === 'course') await this.runCourseById(job.courseId);
        else await this.runAllCourses();
        if (this.stopFlag) this.log('warn', 'Đã dừng theo yêu cầu.');
        else this.log('ok', 'Hoàn tất lượt chạy sau ' + Math.round((Date.now() - t0) / 1000) + 's.');
      } catch (e) {
        this.log('error', 'Lỗi: ' + (e && e.message ? e.message : e));
      } finally {
        try { await Cache.flush(); } catch (e) {}
        this.running = false;
        this.stopFlag = false;
        AI.onProgress = null;
        this.emit();
      }
    },

    /** Sleep huỷ được: bấm Dừng là thoát trong ≤200ms thay vì treo 62s. */
    async pause(ms) {
      const until = Date.now() + ms;
      while (Date.now() < until) {
        if (this.stopFlag) return false;
        await U.sleep(Math.min(200, Math.max(0, until - Date.now())));
      }
      return true;
    },

    async runAllCourses() {
      const courses = await this.withRetry(() => Api.courses(), 'đọc danh sách khóa');
      // Bỏ khóa không có bài giảng (totalSessions = 0) để không tốn 1 request outline mỗi khóa
      let usable = courses.filter((c) => (Number(c.totalSessions) || 0) > 0 || c.hasSessions === true);
      if (!usable.length && courses.length) {
        // API đổi tên field: đừng im lặng bỏ hết, dùng toàn bộ và cảnh báo
        usable = courses.slice();
        this.log('warn', 'Không đọc được số bài của khoá (API đổi field?) — dùng toàn bộ ' + courses.length + ' khoá.');
      }
      const skipped = courses.length - usable.length;
      this.log('info', 'Tìm thấy ' + courses.length + ' khóa (' + usable.length + ' có bài giảng' + (skipped ? ', bỏ qua ' + skipped + ' khóa trống' : '') + ').');
      const list = usable.slice().sort((a, b) => (a.position || 0) - (b.position || 0) || String(a.name).localeCompare(String(b.name)));
      for (const c of list) {
        if (this.stopFlag) return;
        await this.runCourse(c);
      }
    },

    async runCourseById(courseId) {
      const courses = await this.withRetry(() => Api.courses(), 'đọc danh sách khóa');
      const c = courses.find((x) => x.id === courseId) || { id: courseId, name: courseId };
      await this.runCourse(c);
    },

    async runCourse(course) {
      if (this.stopFlag) return;
      this.log('info', '=== Khóa: ' + course.name + ' ===');
      let outline;
      try {
        outline = await this.withRetry(() => Api.outline(course.id), 'đọc đề cương');
      } catch (e) {
        this.log('error', 'Không đọc được đề cương khóa ' + course.name + ': ' + e.message);
        return;
      }
      const sessions = ((outline && outline.sessions) || []).slice().sort((a, b) => (a.position || 0) - (b.position || 0));
      for (const s of sessions) {
        if (this.stopFlag) return;
        if (s.status === 'LOCKED') {
          const blocker = (sessions.find((x) => (x.position || 0) < (s.position || 0) && x.status !== 'LOCKED' && !(x.lessons || []).length && (x.blocks || []).length) || null);
          this.log('warn', 'Session ' + s.position + ' đang khóa' + (blocker ? ' — cần nộp bài thực hành của Session ' + blocker.position : '') + '. Bỏ qua phần còn lại của khóa.');
          if (this.opts.stopWhenLocked) break;
          continue;
        }
        const lessons = s.lessons || [];
        if (!lessons.length) {
          if ((s.blocks || []).length) this.log('warn', 'Session ' + s.position + ' chỉ có bài thực hành/nộp bài (' + s.blocks.length + ' block) — cần làm tay.');
          continue;
        }
        this.log('info', '--- Session ' + s.position + ': ' + s.name + ' (' + lessons.length + ' bài)');
        for (const les of lessons) {
          if (this.stopFlag) return;
          await this.runLesson(les.id, les.name);
          if (!this.stopFlag) await this.delay(400);
        }
        if (!this.stopFlag) {
          try {
            const fresh = await Api.outline(course.id);
            const all = (fresh && fresh.sessions) || [];
            const now = all.find((x) => x.id === s.id);
            const next = all.find((x) => (x.position || 0) === (s.position || 0) + 1);
            if (now && now.status === 'COMPLETED') {
              this.log('ok', '  ✓ Session ' + s.position + ' đã hoàn thành' + (next && next.status !== 'LOCKED' ? ', đã mở Session ' + next.position : '') + '.');
            } else {
              this.log('warn', '  ! Session ' + s.position + ' còn ' + (now ? now.status : '?') + ' — chưa hoàn thành nên Session ' + ((s.position || 0) + 1) + ' vẫn khoá.');
            }
          } catch (e) {}
        }
      }
    },

    /** Chạy đúng MỘT session (mặc định session đang OPEN) của khoá. */
    async runSession(courseId, sessionId) {
      const outline = await this.withRetry(() => Api.outline(courseId), 'đọc đề cương');
      const all = ((outline && outline.sessions) || []).slice().sort((a, b) => (a.position || 0) - (b.position || 0));
      const target = sessionId ? all.find((x) => x.id === sessionId) : all.find((x) => x.status === 'OPEN');
      if (!target) { this.log('warn', 'Không có session nào đang mở trong khoá này.'); return; }
      if (target.status === 'LOCKED') { this.log('warn', 'Session ' + target.position + ' đang khoá, không chạy được.'); return; }
      this.log('info', '=== Session ' + target.position + ': ' + target.name + ' ===');
      const lessons = target.lessons || [];
      if (!lessons.length) {
        const blocks = target.blocks || [];
        this.log('warn', 'Session ' + target.position + ' chỉ có ' + blocks.length + ' bài thực hành. Dùng nút "Mở khoá thực hành" nếu muốn đánh dấu hoàn thành.');
        return;
      }
      for (const les of lessons) {
        if (this.stopFlag) return;
        await this.runLesson(les.id, les.name);
        if (!this.stopFlag) await this.delay(300);
      }
      try {
        const fresh = await Api.outline(courseId);
        const now = ((fresh && fresh.sessions) || []).find((x) => x.id === target.id);
        this.log(now && now.status === 'COMPLETED' ? 'ok' : 'warn', 'Session ' + target.position + ': ' + (now ? now.status : '?'));
      } catch (e) {}
    },

    /**
     * Chỉ hoàn thành VIDEO, không đụng reading/quiz.
     * scope: 'lesson' (bài trên URL) | 'session' (session đang mở) | 'course' (cả khoá).
     */
    async runVideoOnly(job) {
      const scope = job.scope || 'lesson';
      const targets = [];
      if (scope === 'lesson') {
        if (!job.lessonId) { this.log('error', 'Không xác định được bài học. Mở một bài rồi bấm lại.'); return; }
        targets.push({ id: job.lessonId, name: '' });
      } else {
        const outline = await this.withRetry(() => Api.outline(job.courseId), 'đọc đề cương');
        const sessions = ((outline && outline.sessions) || []).slice().sort((a, b) => (a.position || 0) - (b.position || 0));
        for (const s of sessions) {
          if (scope === 'session' && s.status !== 'OPEN') continue;
          if (scope === 'course' && s.status === 'LOCKED') continue;
          for (const l of s.lessons || []) targets.push({ id: l.id, name: l.name });
        }
      }
      this.log('info', 'Chỉ video: ' + targets.length + ' bài (' + scope + ')');
      let done = 0, skipped = 0;
      for (const t of targets) {
        if (this.stopFlag) break;
        this.stats.current = t.name || t.id;
        try {
          const lp = await this.withRetry(() => Api.lessonProgress(t.id), 'đọc tiến độ');
          const lesson = lp.lesson || {};
          const progress = lp.progress || {};
          if (progress.status === 'COMPLETED' || (progress.components && progress.components.video && progress.components.video.done)) {
            skipped += 1;
            this.log('ok', '  ✓ ' + (lesson.name || t.name) + ' — video đã xong');
            continue;
          }
          this.log('info', 'Bài: ' + (lesson.name || t.name));
          try { await Api.openLesson(t.id); } catch (e) { if (e.status === 403) { skipped += 1; this.log('warn', '  bị khoá: ' + e.message); continue; } }
          const r = await this.solveVideo(lesson, progress);
          if (r === 'done') { done += 1; this.bump('video'); }
          else { this.stats.failed += 1; this.bump('failed'); }
        } catch (e) {
          this.stats.failed += 1;
          this.log('error', '  lỗi ' + (t.name || t.id) + ': ' + e.message);
        }
        if (!this.stopFlag) await this.delay(200);
      }
      this.log(done ? 'ok' : 'warn', 'Video xong: ' + done + ' bài, bỏ qua ' + skipped + ', lỗi ' + this.stats.failed + '.');
    },

    async runSingleLesson(lessonId) {
      if (!lessonId) {
        this.log('error', 'Không xác định được bài học hiện tại. Hãy mở trang một bài học cụ thể.');
        return;
      }
      await this.runLesson(lessonId, '');
    },

    /* ------------------------------------------------------------- lesson */

    async runLesson(lessonId, nameHint) {
      this.stats.total += 1;
      try {
        let lp;
        try {
          lp = await this.withRetry(() => Api.lessonProgress(lessonId), 'đọc tiến độ bài');
        } catch (e) {
          if (e.status === 403) {
            this.log('warn', 'Bài ' + (nameHint || lessonId) + ' bị khóa: ' + e.message);
            this.bump('skipped');
            return;
          }
          throw e;
        }
        const lesson = lp.lesson || {};
        const progress = lp.progress || {};
        const label = lesson.name || nameHint || lessonId;
        this.stats.current = label;
        this.log('info', 'Bài: ' + label);

        if (progress.status === 'COMPLETED' && this.opts.skipCompleted) {
          this.log('ok', '  ✓ đã hoàn thành trước đó — bỏ qua.');
          this.bump('skipped');
          return;
        }

        if (this.opts.dryRun) {
          this.log('info', '  [dry-run] video=' + !!(lesson.video || lesson.videoUrl) + ' reading=' + !!(lesson.reading && (lesson.reading.questions || []).length) + ' quiz=' + !!lesson.quizId);
          this.bump('skipped');
          return;
        }

        try {
          await Api.openLesson(lessonId);
        } catch (e) {
          this.log('warn', '  Không mở được bài: ' + e.message);
          this.bump('skipped');
          return;
        }

        let ok = true;
        if (this.opts.doVideo && (lesson.video || lesson.videoUrl)) {
          const r = await this.solveVideo(lesson, progress);
          if (r === 'done') this.bump('video');
          else if (r === 'failed') ok = false;
        }
        if (this.opts.doReading && lesson.reading && ((lesson.reading.questions || []).length || lesson.reading.htmlUrl || lesson.reading.content)) {
          const r = await this.solveReading(lesson, progress);
          if (r === 'done') this.bump('reading');
          else if (r === 'failed') ok = false;
        }
        if (this.opts.doQuiz && lesson.quizId) {
          const r = await this.solveQuiz(lesson, progress);
          if (r === 'done') this.bump('quiz');
          else if (r === 'failed') ok = false;
        }

        const after = await Api.lessonProgress(lessonId).catch(() => null);
        const st = after && after.progress ? after.progress.status : '';
        if (st === 'COMPLETED') {
          this.log('ok', '  ✓ Hoàn thành bài: ' + label);
          this.bump('lessonsDone');
        } else {
          if (!ok) this.bump('failed');
          this.log(ok ? 'warn' : 'error', '  ! Bài chưa hoàn thành (trạng thái: ' + (st || '?') + ')');
        }
        this.emit();
      } catch (e) {
        this.stats.failed += 1;
        if (e && e.sessionDead) {
          this.log('error', 'Phiên đăng nhập đã hết hạn — hãy đăng nhập lại LMS rồi F5 trang này.');
          this.stopFlag = true;
        } else {
          this.log('error', '  Lỗi khi xử lý bài ' + (nameHint || lessonId) + ': ' + (e && e.message ? e.message : e));
        }
        this.emit();
      }
    },

    /* -------------------------------------------------------------- video */

    /**
     * Nộp video trong MỘT request duy nhất:
     *  - watchPercent = 100 (server tin số này, đây là điều kiện "đã xem")
     *  - answers: TOÀN BỘ câu hỏi trong video, đáp án lấy từ ngân hàng/LLM
     * Kết quả đọc từ progress.components.video (nguồn chuẩn), không tin results[].
     */
    async solveVideo(lesson, progress) {
      const comp = (progress && progress.components && progress.components.video) || {};
      if (comp.done) {
        this.log('ok', '  video: đã đạt trước đó.');
        return 'done';
      }
      if (lesson.videoUnavailable) {
        this.log('warn', '  video: không khả dụng, bỏ qua.');
        return 'skip';
      }
      const questions = (lesson.video && lesson.video.questions) || [];
      const watchPercent = clampWatch(this.opts.watchPercent);

      // DI CHỨNG bản ≤2.1: đã đúng hết câu nhưng done vẫn false (do từng nộp payload thiếu).
      // Sửa bằng cách nộp lại MỘT payload đủ câu với những đáp án server đã xác nhận đúng.
      if (!comp.done && questions.length && (comp.correctQuestionIds || []).length === questions.length) {
        const lastPick = {};
        for (const a of comp.answers || []) {
          if (a && a.isCorrect && Array.isArray(a.selectedOptionIds) && a.selectedOptionIds.length) lastPick[a.questionId] = a.selectedOptionIds;
        }
        const repair = questions
          .filter((q) => lastPick[q._id] && (!q.options || q.options.some((o) => o._id === lastPick[q._id][0])))
          .map((q) => ({ questionId: q._id, selectedOptionIds: lastPick[q._id] }));
        if (repair.length === questions.length) {
          this.log('warn', '  video: phát hiện trạng thái lỗi (đúng đủ ' + questions.length + ' câu nhưng chưa đánh dấu hoàn thành) — nộp lại payload đủ để sửa.');
          try {
            await Api.submitVideo(lesson.id, repair, watchPercent);
            const fixed = await Api.lessonProgress(lesson.id).catch(() => null);
            const fv = (fixed && fixed.progress && fixed.progress.components && fixed.progress.components.video) || {};
            if (fv.done) {
              this.log('ok', '  video: đã sửa và hoàn tất.');
              return 'done';
            }
          } catch (e) {
            this.log('warn', '  video: nộp sửa lỗi thất bại (' + e.message + ') — tiếp tục quy trình thường.');
          }
        }
      }

      if (!questions.length) {
        this.log('info', '  video: không có câu hỏi, gửi tiến độ xem ' + watchPercent + '%');
        const res = await Api.submitVideo(lesson.id, [], watchPercent);
        const v = (res && res.components && res.components.video) || {};
        return v.done ? 'done' : 'failed';
      }

      // QUAN TRỌNG: server CHỈ bật done khi payload chứa ĐỦ số câu của video.
      // Gửi thiếu (kể cả khi mọi câu gửi đều đúng) => correctQuestionIds đủ nhưng done=false.
      // Vì vậy phải có đáp án cho TẤT CẢ câu trước khi nộp.
      await Cache.load(CACHE_VIDEO);
      const chosen = {};
      const missing = [];
      for (const q of questions) {
        const cached = await Cache.getVerified(CACHE_VIDEO, questionKey('v:', q));
        if (cached && cached.length && (!q.options || q.options.some((o) => o._id === cached[0]))) chosen[q._id] = cached;
        else missing.push(q);
      }

      if (missing.length) {
        this.log('info', '  video: cần tìm đáp án ' + missing.length + '/' + questions.length + ' câu...');
        const found = await this.resolveVideoAnswers(lesson.id, missing);
        Object.assign(chosen, found);
      }
      await Cache.flush();

      // Thử tối đa 2 lần: nộp đủ -> đọc lại -> nếu vẫn thiếu thì dò tiếp -> nộp lại
      for (let round = 0; round < 2; round++) {
        if (this.stopFlag) return 'skip';
        const lacking = questions.filter((q) => !chosen[q._id]);
        if (lacking.length) {
          this.log('warn', '  video: còn thiếu đáp án ' + lacking.length + '/' + questions.length + ' câu — dò lại trước khi nộp.');
          const more = await this.resolveVideoAnswers(lesson.id, lacking);
          Object.assign(chosen, more);
          await Cache.flush();
        }
        const stillLacking = questions.filter((q) => !chosen[q._id]);
        if (stillLacking.length) {
          // Không nộp payload thiếu: sẽ tạo trạng thái "correct đủ nhưng done=false" rất khó sửa
          this.log('warn', '  video: không tìm được đáp án ' + stillLacking.length + ' câu — KHÔNG nộp (payload thiếu sẽ khiến video không bao giờ hoàn tất).');
          return 'failed';
        }

        const answers = questions.map((q) => ({ questionId: q._id, selectedOptionIds: chosen[q._id] }));
        this.log('info', '  video: nộp đủ ' + answers.length + '/' + questions.length + ' câu, watchPercent=' + watchPercent + (round ? ' (lần ' + (round + 1) + ')' : ''));
        await Api.submitVideo(lesson.id, answers, watchPercent);

        let after = null;
        try { after = await Api.lessonProgress(lesson.id); } catch (e) {}
        const v = (after && after.progress && after.progress.components && after.progress.components.video) || {};
        if (v.done) {
          this.log('ok', '  video: hoàn tất (' + (v.correctQuestionIds || []).length + '/' + questions.length + ' câu đúng, watch ' + (v.watchPercent || watchPercent) + '%).');
          return 'done';
        }
        // Chưa done: đồng bộ lựa chọn với những gì server đã xác nhận đúng, rồi dò phần còn lại
        const correct = new Set(v.correctQuestionIds || []);
        for (const q of questions) {
          if (!correct.has(q._id)) delete chosen[q._id];
        }
        this.log('warn', '  video: sau khi nộp vẫn chưa đạt (' + (v.correctQuestionIds || []).length + '/' + questions.length + ') — sẽ dò lại phần thiếu.');
      }

      this.log('warn', '  video: không hoàn tất được sau 2 lần nộp.');
      return 'failed';
    },

    /** Tìm đáp án cho các câu video còn thiếu: LLM trước (1 request), sai thì dò theo phương án. */
    async resolveVideoAnswers(lessonId, questions) {
      const out = {};
      // (a) thử LLM gộp 1 lần nếu có key
      try {
        const settings = await AI.getSettings();
        if (AI.hasKey(settings)) {
          const map = await AI.videoChoices(questions);
          for (const q of questions) {
            const ids = (map[q._id] || []).filter((id) => (q.options || []).some((o) => o._id === id));
            if (ids.length) out[q._id] = ids;
          }
          if (Object.keys(out).length) this.log('info', '  video: AI đề xuất ' + Object.keys(out).length + '/' + questions.length + ' đáp án.');
        }
      } catch (e) {
        this.log('warn', '  video: AI lỗi (' + e.message + '), sẽ dò đáp án.');
      }
      // (b) dò những câu còn lại (video không giới hạn lượt)
      for (const q of questions) {
        if (this.stopFlag) break;
        if (out[q._id]) continue;
        const got = await this.oracleVideoQuestion(lessonId, q);
        if (got) out[q._id] = got;
      }
      return out;
    },

    async oracleVideoQuestion(lessonId, q) {
      const isMulti = String(q.type || '').toUpperCase().indexOf('MULTI') !== -1;
      if (isMulti) return null;
      const key = questionKey('v:', q);
      for (const o of q.options || []) {
        if (this.stopFlag) return null;
        try {
          const res = await Api.submitVideo(lessonId, [{ questionId: q._id, selectedOptionIds: [o._id] }], clampWatch(this.opts.watchPercent));
          const hit = (res && res.results && res.results[0] && res.results[0].isCorrect) === true;
          if (hit) {
            await Cache.put(CACHE_VIDEO, key, [o._id], 'oracle');
            this.log('ok', '    ✓ ' + q._id.slice(-4) + ' → ' + o._id.slice(-4));
            return [o._id];
          }
        } catch (e) {
          if (e.status === 429) await U.sleep((e.retryAfterMs || 2000) + 500);
          else this.log('warn', '    lỗi gửi đáp án: ' + e.message);
        }
        await this.delay(60);
      }
      return null;
    },

    /* ------------------------------------------------------------ reading */

    async solveReading(lesson, progress) {
      const comp = (progress && progress.components && progress.components.reading) || {};
      if (comp.done) {
        this.log('ok', '  bài đọc: đã đạt trước đó.');
        return 'done';
      }
      const questions = (lesson.reading && lesson.reading.questions) || [];
      if (!questions.length) {
        this.log('info', '  bài đọc: không có câu hỏi, đánh dấu hoàn thành.');
        await Api.submitReading(lesson.id, []);
        return 'done';
      }
      let docText = '';
      try {
        if (lesson.reading.htmlUrl) docText = await Api.readingDoc(lesson.reading.htmlUrl);
        else if (lesson.reading.content && lesson.reading.content.length > 100) docText = U.stripHtml(lesson.reading.content);
      } catch (e) {}
      if (!docText) this.log('warn', '  bài đọc: không tải được nội dung tài liệu, sẽ trả lời bằng kiến thức chung.');

      const withOptions = questions.filter((q) => Array.isArray(q.options) && q.options.length).length;
      if (withOptions) this.log('info', '  bài đọc: ' + withOptions + '/' + questions.length + ' câu có phương án — trả lời bằng nội dung (LMS chấm theo nội dung).');
      let feedback = [];          // aiResults của lần chấm trước
      let previousAnswers = {};   // questionId -> textAnswer của lần trước
      let averageScore = null;
      const tries = Math.max(1, Number(this.opts.readingTries) || 3);
      for (let attempt = 1; attempt <= tries; attempt++) {
        if (this.stopFlag) return 'skip';
        this.log('info', '  bài đọc: tạo câu trả lời (lần ' + attempt + '/' + tries + (attempt > 1 ? ', có nhận xét lần trước' : '') + (attempt === tries && attempt > 1 ? ', chế độ nghiêm' : '') + ')');
        // Gọi AI MỘT lần cho tất cả câu tự luận (tiết kiệm quota free tier)
        const textQuestions = questions.slice(); // mọi câu đều cần nội dung trả lời, kể cả câu có options
        let batch = {};
        if (textQuestions.length) {
          try {
            batch = await AI.readingAnswersChunked({ questions: textQuestions, docText, feedback, previousAnswers, averageScore, strictQuote: attempt === tries && attempt > 1, attempt }, 8);
            this.log('info', '  bài đọc: AI trả lời gộp ' + Object.keys(batch).length + '/' + textQuestions.length + ' câu' + (AI.lastModel ? ' (' + AI.lastModel + ')' : '') + '.');
          } catch (e) {
            if (e.code === 'QUOTA') {
              this.log('error', '  bài đọc: hết quota AI (' + e.message + '). Dừng lượt chạy để tiết kiệm quota.');
              this.stopFlag = true;
              return 'failed';
            }
            const tries = (e.attempts || []).map((a) => a.model + ':' + a.code).join(' → ');
            this.log('warn', '  bài đọc: gọi gộp lỗi (' + e.message + ')' + (tries ? ' [' + tries + ']' : '') + ' — chuyển sang gọi từng câu.');
            this.log('warn', '  → Đang thử lần lượt các model, model timeout sẽ bị đánh dấu nghỉ. Nếu quá lâu, bấm Dừng rồi rút gọn danh sách model trong Cài đặt.');
          }
        }

        const answers = [];
        const noText = [];
        for (let i = 0; i < questions.length; i++) {
          const q = questions[i];
          if (Array.isArray(q.options) && q.options.length) {
            // LMS chấm BÀI ĐỌC bằng LLM trên nội dung trả lời, kể cả khi câu có options.
            // Vì vậy luôn gửi textAnswer; chỉ đính kèm selectedOptionIds nếu đã biết chắc (>=70 điểm).
            const bankKey = questionKey('r:', q);
            const bankR = await Cache.get(CACHE_READING);
            const known = (bankR[bankKey] || []).filter((id) => q.options.some((o) => o._id === id));
            let text = batch[q._id] || '';
            if (!text) {
              try {
                text = await AI.readingAnswer({ question: q, docText, feedback, index: i, total: questions.length });
              } catch (e) {
                if (e.code === 'QUOTA') { this.log('error', '  bài đọc: hết quota AI (' + e.message + '). Dừng lượt chạy.'); this.stopFlag = true; return 'failed'; }
                text = '';
              }
            }
            if (!String(text || '').trim()) { noText.push(q._id); continue; }
            const item = { questionId: q._id, textAnswer: text };
            if (known.length) item.selectedOptionIds = known.slice(0, 1);
            answers.push(item);
          } else {
            let text = batch[q._id] || '';
            if (!text) {
              this.log('info', '  bài đọc: đang soạn câu ' + (i + 1) + '/' + questions.length + '...');
              try {
                text = await AI.readingAnswer({ question: q, docText, feedback, index: i, total: questions.length });
                this.log('info', '  bài đọc: xong câu ' + (i + 1) + '/' + questions.length + ' (' + text.length + ' ký tự)');
              } catch (e) {
                if (e.code === 'QUOTA') {
                  this.log('error', '  bài đọc: hết quota AI (' + e.message + '). Dừng lượt chạy.');
                  this.stopFlag = true;
                  return 'failed';
                }
                this.log('error', '  bài đọc: LLM lỗi: ' + e.message);
                throw e;
              }
            }
            answers.push({ questionId: q._id, textAnswer: text });
          }
          await this.delay(80);
        }
        if (noText.length) {
          this.log('warn', '  bài đọc: thiếu nội dung ' + (questions.length - answers.length) + '/' + questions.length + ' câu — không nộp (tránh 0 điểm và tốn lượt chấm).');
          if (attempt < tries) { if (!(await this.pause(3000))) return 'skip';
          continue; }
          return 'failed';
        }
        try {
          const res = await Api.submitReading(lesson.id, answers);
          const c = (res && res.components && res.components.reading) || {};
          // lưu đáp án trắc nghiệm có điểm >= 70 để lần sau khỏi đoán
          for (const r of c.aiResults || []) {
            if (r && typeof r.score === 'number' && r.score >= 70) {
              const a = answers.find((x) => x.questionId === r.questionId);
              const qq = questions.find((x) => x._id === r.questionId);
              if (a && a.selectedOptionIds && qq) {
                await Cache.put(CACHE_READING, questionKey('r:', qq), a.selectedOptionIds);
              }
            }
          }
          if (c.done) {
            this.log('ok', '  bài đọc: đạt (điểm AI ' + (c.aiAverageScore != null ? c.aiAverageScore : '?') + ').');
            return 'done';
          }
          feedback = c.aiResults || [];
          averageScore = c.aiAverageScore != null ? c.aiAverageScore : null;
          previousAnswers = {};
          for (const a of answers) if (a.textAnswer) previousAnswers[a.questionId] = a.textAnswer;
          const failed = feedback.filter((f) => typeof f.score === 'number' && f.score < 70);
          this.log('warn', '  bài đọc: điểm AI ' + (c.aiAverageScore != null ? c.aiAverageScore : '?') + '/100, chưa đạt 70.');
          for (const f of failed) {
            this.log('warn', '    câu ' + f.questionId.slice(-4) + ': ' + f.score + '/100 — ' + String(f.comment || '').slice(0, 140));
          }
          if (feedback.length) this.log('info', '  bài đọc: lần sau sẽ gửi lại nhận xét này cho AI để sửa đúng chỗ.');
        } catch (e) {
          if (e.status === 429) {
            const wait = Number(e.retryAfterMs) || 60000;
            this.log('warn', '  bài đọc: bị giới hạn (' + (e.reason || 'cooldown') + '), chờ ' + Math.ceil(wait / 1000) + 's...');
            if (!(await this.pause(wait + 1500))) return 'skip';
            continue;
          }
          if (e.status === 403) { this.log('warn', '  bài đọc: ' + e.message); return 'failed'; }
          throw e;
        }
        if (attempt < tries) {
          this.log('info', '  bài đọc: chờ 62s để được chấm lại...');
          if (!(await this.pause(62000))) return 'skip';
        }
      }
      return 'failed';
    },



    /* ------------------------------------------------------- practice blocks */

    /**
     * Session thực hành chỉ có block (không có lesson) sẽ chặn toàn bộ session sau.
     * POST /blocks/{id}/submit chấp nhận submissionUrl = khoảng trắng (server trim thiếu)
     * nên có thể đánh dấu COMPLETED để mở khoá. CHỈ chạy khi bật trong Cài đặt.
     */
    async unlockSessions(courseId, placeholderUrl) {
      const outline = await this.withRetry(() => Api.outline(courseId), 'đọc đề cương');
      const sessions = ((outline && outline.sessions) || []).slice().sort((a, b) => (a.position || 0) - (b.position || 0));
      const url = String(placeholderUrl || '').trim();
      let done = 0, blocked = 0;
      for (const s of sessions) {
        if (this.stopFlag) break;
        const blocks = s.blocks || [];
        if (!blocks.length) continue;
        if (s.status === 'LOCKED') { blocked += 1; continue; }
        const pending = blocks.filter((b) => b.status !== 'COMPLETED');
        if (!pending.length) continue;
        this.log('info', '  mở khoá: ' + (s.name || ('Session ' + s.position)) + ' — ' + pending.length + ' bài thực hành');
        for (const b of pending) {
          if (this.stopFlag) break;
          try {
            const res = await Api.submitBlock(b.id, url);
            const st = res && res.block && res.block.status;
            if (st === 'COMPLETED') { done += 1; this.log('ok', '    ✓ ' + (b.title || b.id).slice(0, 56)); }
            else this.log('warn', '    ! ' + (b.title || b.id) + ' → ' + st);
          } catch (e) {
            this.log('warn', '    lỗi: ' + (e.message || e));
          }
          await this.delay(120);
        }
        await this.delay(200);
      }
      this.log(done ? 'ok' : 'warn', 'Mở khoá xong: ' + done + ' bài thực hành' + (blocked ? ', còn ' + blocked + ' session vẫn khoá' : ''));
      return { done, blocked };
    },

    /* ------------------------------------------------------------ prefetch */

    /**
     * Tải trước toàn bộ câu hỏi (video + reading + quiz) của MỌI bài trong khoá,
     * kể cả session đang LOCKED — /v1/student/lessons/{id} không chặn quyền đọc nội dung.
     * Mục đích: có sẵn đề để AI giải offline, không cần mở bài.
     */
    async prefetchCourse(courseId) {
      const outline = await this.withRetry(() => Api.outline(courseId), 'đọc đề cương');
      const sessions = ((outline && outline.sessions) || []).slice().sort((a, b) => (a.position || 0) - (b.position || 0));
      const jobs = [];
      for (const s of sessions) {
        for (const l of s.lessons || []) jobs.push({ s, l });
      }
      const dump = [];
      const concurrency = Math.max(1, Math.min(6, Number(this.opts.prefetchConcurrency) || 4));
      this.log('info', '  prefetch: ' + jobs.length + ' bài, song song ' + concurrency + ' luồng');

      let cursor = 0;
      const worker = async () => {
        while (cursor < jobs.length && !this.stopFlag) {
          const { s, l } = jobs[cursor++];
          try {
            const d = await this.withRetry(() => Api.lesson(l.id), 'tải bài ' + l.name);
            let quiz = null;
            if (d.quizId) quiz = await Api.quiz(d.quizId).catch(() => null);
            dump.push({
              courseId,
              sessionPosition: s.position,
              sessionStatus: s.status,
              lessonId: l.id,
              lessonName: d.name || l.name,
              lessonStatus: d.status,
              videoUrl: d.videoUrl || (d.video && d.video.url) || '',
              videoQuestions: (d.video && d.video.questions) || [],
              readingHtmlUrl: (d.reading && d.reading.htmlUrl) || '',
              readingQuestions: (d.reading && d.reading.questions) || [],
              quiz: quiz ? { id: quiz.id, title: quiz.title, passThreshold: quiz.passThreshold, maxAttempts: quiz.maxAttempts, questions: quiz.questions || [] } : null,
            });
            this.log('info', '  prefetch: ' + (d.name || l.name) + ' — video ' + ((d.video && d.video.questions) || []).length + ' câu, đọc ' + ((d.reading && d.reading.questions) || []).length + ' câu, quiz ' + (quiz ? (quiz.questions || []).length : 0) + ' câu');
          } catch (e) {
            this.log('warn', '  prefetch: bỏ qua ' + (l.name || l.id) + ' (' + e.message + ')');
          }
          await this.delay(Math.max(30, Math.round(120 / concurrency)));
        }
      };
      await Promise.all(Array.from({ length: concurrency }, worker));
      dump.sort((x, y) => (x.sessionPosition - y.sessionPosition) || String(x.lessonName).localeCompare(String(y.lessonName)));
      return dump;
    },


    /** Giải trước toàn bộ đề đã tải (video/quiz trắc nghiệm) bằng AI, lưu vào ngân hàng đáp án. */
    async preanswerDump(dump) {
      const settings = await AI.getSettings();
      if (!AI.hasKey(settings)) {
        this.log('warn', 'Chưa cấu hình AI — chỉ dò được câu hỏi video (không cần AI).');
      }
      let answered = 0, failed = 0, requests = 0;
      for (const lesson of dump.lessons || []) {
        if (this.stopFlag) break;
        // video + quiz: trắc nghiệm → AI gộp 1 request / bài
        const mcq = []
          .concat(dumpVideoQs(lesson))
          .concat(dumpQuizQs(lesson))
          .filter((q) => (q.options || []).length && String(q.type || '').toUpperCase().indexOf('MULTI') === -1);
        if (!mcq.length) continue;
        try {
          const map = await AI.videoChoices(mcq);
          requests += 1;
          for (const q of mcq) {
            const ids = (map[q._id] || []).filter((id) => q.options.some((o) => o._id === id));
            if (!ids.length) { failed += 1; continue; }
            const prefix = dumpQuizQs(lesson).some((x) => x._id === q._id) ? 'q:' : 'v:';
            await Cache.put(prefix === 'q:' ? CACHE_QUIZ : CACHE_VIDEO, questionKey(prefix, q), ids, 'ai');
            answered += 1;
          }
          this.log('info', '  ' + dumpName(lesson) + ': lưu ' + mcq.filter((q) => map[q._id]).length + '/' + mcq.length + ' đáp án (chưa kiểm chứng)');
        } catch (e) {
          failed += mcq.length;
          if (e.code === 'QUOTA') { this.log('error', '  hết quota AI — dừng giải trước.'); this.stopFlag = true; break; }
          this.log('warn', '  ' + dumpName(lesson) + ': AI lỗi ' + e.message);
        }
        await this.delay(120);
      }
      this.log('ok', 'Giải trước: ' + answered + ' đáp án, ' + requests + ' request AI, lỗi ' + failed + ' câu.');
      return { answered, failed, requests };
    },

    /* --------------------------------------------------------------- quiz */

    /**
     * Oracle: gửi từng phương án của MỘT câu hỏi và đọc correctCount để biết đúng/sai.
     * Chỉ dùng được khi quiz còn đủ lượt (hoặc quiz đã đạt — server không tính lượt cho bài đã đạt).
     */
    async oracleExtract(lessonId, questions, options) {
      const opts = options || {};
      const map = {};
      for (const q of questions) {
        if (this.stopFlag) break;
        const isMulti = String(q.type || '').toUpperCase().indexOf('MULTI') !== -1;
        if (isMulti || !(q.options || []).length) continue;
        for (const o of q.options) {
          try {
            const res = await Api.submitQuiz(lessonId, [{ questionId: q._id, selectedOptionIds: [o._id] }]);
            const result = (res && res.result) || {};
            if ((result.correctCount || 0) >= 1) {
              map[q._id] = [o._id];
              await Cache.put(CACHE_QUIZ, questionKey('q:', q), [o._id], 'oracle');
              if (!opts.silent) this.log('ok', '    ✓ dò được đáp án câu ' + q._id.slice(-4));
              break;
            }
          } catch (e) {
            if (e.status === 403) {
              this.log('warn', '    dò đáp án bị chặn: ' + e.message + ' — dừng dò, giữ đáp án đã có.');
              this.oracleBlocked = true;
              return map;
            }
            if (e.status === 429) {
              const wait = Number(e.retryAfterMs) || 5000;
              this.log('warn', '    bị giới hạn, chờ ' + Math.ceil(wait / 1000) + 's');
              await U.sleep(wait + 500);
            }
          }
          await this.delay(100);
        }
      }
      return map;
    },

    /** Sau khi quiz đã đạt: dò toàn bộ đáp án và lưu vào ngân hàng (server không trừ lượt). */
    /**
     * Sau khi quiz đã đạt: dò bổ sung đáp án còn thiếu.
     * CHỈ dò khi bật harvest VÀ server không tính thêm lượt (quiz đã done) — có giới hạn số request.
     */
    async harvestQuiz(lessonId, questions) {
      if (this.opts.harvest === false) return {};
      await Cache.load(CACHE_QUIZ);
      const missing = questions.filter((q) => !Cache._map.get(CACHE_QUIZ).has(questionKey('q:', q)));
      if (!missing.length) return {};
      const rawBudget = Number(this.opts.harvestBudget);
      const budget = Math.min(Number.isFinite(rawBudget) ? rawBudget : 12, missing.length * 4);
      if (budget <= 0) return {};
      let used = 0;
      const got = {};
      for (const q of missing) {
        if (this.stopFlag || used >= budget) break;
        const isMulti = String(q.type || '').toUpperCase().indexOf('MULTI') !== -1;
        if (isMulti || !(q.options || []).length) continue;
        for (const o of q.options) {
          if (used >= budget) break;
          used += 1;
          try {
            const res = await Api.submitQuiz(lessonId, [{ questionId: q._id, selectedOptionIds: [o._id] }]);
            const result = (res && res.result) || {};
            if ((result.correctCount || 0) >= 1) {
              got[q._id] = [o._id];
              await Cache.put(CACHE_QUIZ, questionKey('q:', q), [o._id]);
              break;
            }
          } catch (e) {
            if (e.status === 403) return got;
            if (e.status === 429) await U.sleep((e.retryAfterMs || 3000) + 500);
          }
          await this.delay(80);
        }
      }
      await Cache.flush();
      const n = Object.keys(got).length;
      if (n) this.log('info', '  quiz: lưu ' + n + ' đáp án vào ngân hàng (' + used + ' request, ngân sách ' + budget + ').');
      return got;
    },

    async solveQuiz(lesson, progress) {
      const comp = (progress && progress.components && progress.components.quiz) || {};
      let quiz;
      try {
        quiz = await this.withRetry(() => Api.quiz(lesson.quizId), 'tải đề quiz');
      } catch (e) {
        this.log('warn', '  quiz: không tải được đề: ' + e.message);
        return 'failed';
      }
      const questions = (quiz && quiz.questions) || [];
      if (!questions.length) return 'skip';

      // Đã đạt: dò và lưu đáp án (miễn phí), không nộp lại
      if (comp.done) {
        this.log('ok', '  quiz: đã đạt trước đó (best ' + (comp.bestScore != null ? comp.bestScore : '?') + '%).');
        if (this.opts.harvest !== false && !this.opts.dryRun) await this.harvestQuiz(lesson.id, questions);
        return 'done';
      }

      const passThreshold = Number(quiz.passThreshold) || 100;
      const maxAttempts = Number(quiz.maxAttempts) || 0;
      const used = Number(comp.attempts) || 0;
      const remaining = maxAttempts ? Math.max(0, maxAttempts - used) : Infinity;
      const guessCost = questions.reduce((n, q) => n + ((q.options || []).length || 1), 0);
      const unlimited = !maxAttempts;

      this.log('info', '  quiz: ' + questions.length + ' câu, ngưỡng ' + passThreshold + '%, lượt còn lại: ' + (unlimited ? 'không giới hạn' : remaining) + (comp.lockedUntil ? ' (đang khoá tới ' + new Date(comp.lockedUntil).toLocaleTimeString('vi-VN') + ')' : ''));
      if (!unlimited && remaining <= 0) {
        this.log('warn', '  quiz: đã hết lượt làm bài — bỏ qua để không bị khoá thêm.');
        return 'failed';
      }

      await Cache.load(CACHE_QUIZ);
      const isCached = (q) => {
        const hit = Cache._map.get(CACHE_QUIZ).get(questionKey('q:', q));
        return !!(hit && hit.ids && hit.ids.length && (hit.src === 'oracle') && (!q.options || q.options.some((o) => o._id === hit.ids[0])));
      };
      let missing = questions.filter((q) => !isCached(q));

      // 1) Dò đáp án khi chi phí nằm trong số lượt còn lại (hoặc quiz không giới hạn lượt)
      const canOracle = this.opts.oracle !== false && (unlimited || remaining >= guessCost + 1);
      if (canOracle && missing.length) {
        this.log('info', '  quiz: dò đáp án trực tiếp (' + missing.length + ' câu, tối đa ' + guessCost + ' lượt thử)...');
        const got = await this.oracleExtract(lesson.id, missing);
        if (this.oracleBlocked) {
          this.log('warn', '  quiz: server đã chặn dò đáp án (có thể sắp hết lượt) — dừng để bảo toàn lượt làm bài.');
          return 'failed';
        }
        missing = missing.filter((q) => !got[q._id] && !isCached(q));
      }

      // 2) Phần còn lại (câu nhiều đáp án / hết lượt dò): nhờ AI
      let aiMap = {};
      if (missing.length) {
        try {
          this.log('info', '  quiz: đang nhờ AI giải ' + missing.length + ' câu (1 request)...');
          aiMap = await AI.quizAnswers({ title: quiz.title, questions: missing, passThreshold, feedback: null, lastCorrect: 0, lastTotal: questions.length });
          this.log('info', '  quiz: AI trả ' + Object.keys(aiMap).length + '/' + missing.length + ' đáp án' + (AI.lastModel ? ' (' + AI.lastModel + ')' : '') + '.');
        } catch (e) {
          if (e.code === 'QUOTA') {
            this.log('error', '  quiz: hết quota AI (' + e.message + '). Dừng lượt chạy để tiết kiệm quota.');
            this.stopFlag = true;
            return 'failed';
          }
          this.log('error', '  quiz: LLM lỗi: ' + e.message);
        }
      }

      const buildAnswers = () => {
        const out = [];
        const unknown = [];
        for (const q of questions) {
          const hit = Cache._map.get(CACHE_QUIZ).get(questionKey('q:', q));
          if (hit && hit.ids && hit.ids.length && hit.src === 'oracle' && (!q.options || q.options.some((o) => o._id === hit.ids[0]))) {
            out.push({ questionId: q._id, selectedOptionIds: hit.ids });
            continue;
          }
          const got = aiMap[q._id] || {};
          if (q.options && q.options.length) {
            const ids = (got.optionIds || []).filter((id) => q.options.some((o) => o._id === id));
            if (!ids.length) { unknown.push(q._id); continue; }   // KHÔNG đoán bừa phương án A
            out.push({ questionId: q._id, selectedOptionIds: ids });
          } else if (typeof got.textAnswer === 'string' && got.textAnswer.trim()) {
            out.push({ questionId: q._id, textAnswer: got.textAnswer });
          } else {
            unknown.push(q._id);
          }
        }
        return { answers: out, unknown };
      };

      // Vòng nộp: thử tối đa (1 + quizRetries) lần, tôn trọng maxAttempts/lockedUntil
      const maxSubmits = Math.max(1, 1 + (Number(this.opts.quizRetries) || 0));
      let attempted = [];
      for (let i = 0; i < maxSubmits; i++) {
        if (this.stopFlag) return 'skip';
        const left = unlimited ? Infinity : remaining - i;
        if (!unlimited && left <= 0) {
          this.log('warn', '  quiz: đã hết lượt làm bài — dừng để tránh bị khoá.');
          return 'failed';
        }
        const built = buildAnswers();
        if (built.unknown.length) {
          this.log('warn', '  quiz: thiếu đáp án ' + built.unknown.length + '/' + questions.length + ' câu, không nộp để khỏi mất lượt thi.');
          if (i + 1 < maxSubmits) {
            const retryQs = questions.filter((q) => built.unknown.indexOf(q._id) !== -1);
            try {
              const more = await AI.quizAnswers({ title: quiz.title, questions: retryQs, passThreshold, feedback: 'wrong', lastCorrect: 0, lastTotal: questions.length });
              aiMap = Object.assign({}, aiMap, more);
            } catch (e) { this.log('warn', '  quiz: AI lỗi khi bổ sung: ' + e.message); }
            await this.delay(300);
            continue;
          }
          return 'failed';
        }
        attempted = built.answers;
        try {
          const res = await Api.submitQuiz(lesson.id, attempted);
          const result = (res && res.result) || {};
          if (result.passed) {
            this.log('ok', '  quiz: ĐẠT ' + (result.score != null ? result.score : '?') + '% (' + (result.correctCount || 0) + '/' + (result.totalCount || questions.length) + ')' + (AI.lastModel ? ' — model: ' + AI.lastModel : ''));
            // Chỉ coi là chân lý khi đạt 100%: passThreshold thấp hơn thì vẫn có câu sai
            const perfect = (result.correctCount || 0) === (result.totalCount || questions.length);
            if (perfect) {
              for (const a of attempted) {
                const qq = questions.find((x) => x._id === a.questionId);
                if (qq && Array.isArray(a.selectedOptionIds) && a.selectedOptionIds.length) {
                  await Cache.put(CACHE_QUIZ, questionKey('q:', qq), a.selectedOptionIds, 'oracle');
                }
              }
            }
            await Cache.flush();
            await this.harvestQuiz(lesson.id, questions);
            await Cache.flush();
            return 'done';
          }
          const missingCount = (result.totalCount || questions.length) - (result.correctCount || 0);
          this.log('warn', '  quiz: ' + (result.score != null ? result.score : '?') + '% (' + (result.correctCount || 0) + '/' + (result.totalCount || questions.length) + ') — chưa đạt, thiếu ' + missingCount + ' câu.');
          if (i + 1 >= maxSubmits) break;
          this.log('info', '  quiz: nhờ AI xem lại toàn bộ đề rồi nộp lại (lần ' + (i + 2) + '/' + maxSubmits + ').');
          aiMap = await AI.quizAnswers({
            title: quiz.title,
            questions,
            passThreshold,
            feedback: 'wrong',
            lastCorrect: result.correctCount || 0,
            lastTotal: result.totalCount || questions.length,
          });
          await this.delay(300);
        } catch (e) {
          if (e && e.sessionDead) { this.stopFlag = true; return 'failed'; }
          if (e.status === 403) {
            this.log('warn', '  quiz: bị chặn (' + (e.reason || e.message) + ') — thường do bài đọc chưa đạt.');
            return 'failed';
          }
          if (e.status === 429) {
            this.log('warn', '  quiz: bị giới hạn, chờ ' + Math.ceil((e.retryAfterMs || 30000) / 1000) + 's.');
            await U.sleep((e.retryAfterMs || 30000) + 1000);
            continue;
          }
          this.log('error', '  quiz: ' + e.message);
          return 'failed';
        }
      }
      return 'failed';
    },
  };

  window.LmsSolver = Solver;
})();
