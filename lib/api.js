/* Rikkei LMS Auto Study - LMS API client (same-origin, reuses the logged-in session) */
(function () {
  const BASE = location.origin;

  const EP = {
    courses: '/v1/student/courses',
    outline: (id) => `/v1/student/courses/${id}/outline`,
    lesson: (id) => `/v1/student/lessons/${id}`,
    lessonProgress: (id) => `/v1/student/progress/lessons/${id}`,
    open: (id) => `/v1/student/progress/lessons/${id}/open`,
    video: (id) => `/v1/student/progress/lessons/${id}/video`,
    reading: (id) => `/v1/student/progress/lessons/${id}/reading`,
    quizProgress: (id) => `/v1/student/progress/lessons/${id}/quiz`,
    blockSubmit: (id) => `/v1/student/blocks/${id}/submit`,
    sessionContent: (id) => `/v1/student/sessions/${id}/content`,
    quiz: (id) => `/v1/student/quizzes/${id}`,
    profile: '/v1/student/profile/me',
    readingHtml: (src) => `/api/reading-html?src=${encodeURIComponent(src)}`,
    refresh: '/v1/auth/refresh-token',
  };

  class ApiError extends Error {
    constructor(status, payload) {
      const raw = (payload && (payload.messageCode || payload.message)) || ('HTTP ' + status);
      super(Array.isArray(raw) ? raw.join(', ') : String(raw));
      this.name = 'ApiError';
      this.status = status;
      this.payload = payload || {};
      this.reason = payload && payload.reason;
      this.retryAfterMs = payload && payload.retryAfterMs;
    }
  }

  const Api = {
    EP,
    ApiError,

    readCookie(name) {
      const parts = document.cookie.split('; ');
      for (const part of parts) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        if (part.slice(0, idx) === name) return decodeURIComponent(part.slice(idx + 1));
      }
      return '';
    },

    getToken() {
      return this.readCookie('lms_access_token') || localStorage.getItem('lms_access_token') || '';
    },

    getSession() {
      try { return JSON.parse(localStorage.getItem('lms_auth_session') || '{}'); } catch (e) { return {}; }
    },

    setTokens(accessToken, refreshToken) {
      document.cookie = 'lms_access_token=' + encodeURIComponent(accessToken) + '; path=/; SameSite=Lax';
      try {
        const s = this.getSession();
        if (s && s.refreshToken) {
          s.refreshToken = refreshToken || s.refreshToken;
          localStorage.setItem('lms_auth_session', JSON.stringify(s));
        }
      } catch (e) {}
    },

    _refreshing: null,

    async refresh() {
      if (this._refreshing) return this._refreshing;
      this._refreshing = this._doRefresh().finally(() => { this._refreshing = null; });
      return this._refreshing;
    },

    async _doRefresh() {
      const s = this.getSession();
      if (!s.refreshToken) throw new ApiError(401, { message: 'Phien dang nhap da het han, hay dang nhap lai.' });
      const r = await fetch(BASE + EP.refresh, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ refreshToken: s.refreshToken }),
      });
      const body = await r.json().catch(() => null);
      if (!r.ok || !body || !body.data) {
        const err = new ApiError(401, { message: 'Phiên đăng nhập đã hết hạn — hãy đăng nhập lại LMS.' });
        err.sessionDead = true;
        throw err;
      }
      this.setTokens(body.data.accessToken, body.data.refreshToken);
      return body.data.accessToken;
    },

    timeoutMs: 30000,
    _inflight: new Map(),

    /** Gộp các GET trùng path đang bay thành một promise. */
    getShared(path) {
      const key = 'GET ' + path;
      const hit = this._inflight.get(key);
      if (hit) return hit;
      const p = this.request(path, { method: 'GET' }).finally(() => this._inflight.delete(key));
      this._inflight.set(key, p);
      return p;
    },

    async request(path, options) {
      const opts = options || {};
      const method = opts.method || 'GET';
      const url = path.startsWith('http') ? path : BASE + path;

      const doFetch = async (tk) => {
        const headers = { Accept: 'application/json' };
        if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
        if (tk) headers.Authorization = 'Bearer ' + tk;
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), opts.timeoutMs || this.timeoutMs);
        try {
          const res = await fetch(url, {
            method,
            headers,
            credentials: 'include',
            body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
            cache: /\/progress\//.test(path) ? 'no-store' : 'default',
            signal: ac.signal,
          });
          const text = await res.text();
          let body = null;
          try { body = text ? JSON.parse(text) : null; } catch (e) { body = { raw: text.slice(0, 400) }; }
          return { res, body };
        } catch (e) {
          if (e && (e.name === 'AbortError' || String(e.message).includes('abort'))) {
            const err = new ApiError(0, { message: 'Hết thời gian chờ (' + Math.round((opts.timeoutMs || this.timeoutMs) / 1000) + 's) — mạng chậm hoặc server treo.' });
            err.code = 'TIMEOUT';
            throw err;
          }
          const err = new ApiError(0, { message: 'Không kết nối được: ' + e.message });
          err.code = 'NETWORK';
          throw err;
        } finally {
          clearTimeout(timer);
        }
      };

      let token = this.getToken();
      let out = await doFetch(token);
      if (out.res.status === 401) {
        token = await this.refresh();
        out = await doFetch(token);
      }
      // 5xx/503 tạm thời: thử lại 1 lần sau 1.5s (không retry với POST để tránh nộp trùng)
      if ((out.res.status >= 500 || out.res.status === 503) && method === 'GET') {
        await new Promise((r) => setTimeout(r, 1500));
        out = await doFetch(this.getToken());
      }
      if (!out.res.ok) {
        const err = new ApiError(out.res.status, out.body);
        if (out.res.status === 401) err.sessionDead = true;
        throw err;
      }
      return out.body;
    },

    _memo: new Map(),
    /** Cache RAM có TTL cho dữ liệu ít đổi (courses/outline/quiz). */
    async memoGet(path, ttlMs) {
      const hit = this._memo.get(path);
      const now = Date.now();
      if (hit && now - hit.at < (ttlMs || 60000)) return hit.value;
      const value = await this.getShared(path);
      this._memo.set(path, { at: now, value });
      return value;
    },
    clearMemo() { this._memo.clear(); },

    unwrap(body) {
      if (body && typeof body === 'object' && 'data' in body) return body.data;
      return body;
    },

    get(path) { return this.request(path, { method: 'GET' }); },
    post(path, body) { return this.request(path, { method: 'POST', body: body === undefined ? {} : body }); },

    async courses() { return this.unwrap(await this.memoGet(EP.courses, 5 * 60000)) || []; },
    async outline(courseId) { return this.unwrap(await this.memoGet(EP.outline(courseId), 2 * 60000)); },
    async lessonProgress(lessonId) { return this.unwrap(await this.get(EP.lessonProgress(lessonId))); },
    async openLesson(lessonId) { return this.unwrap(await this.post(EP.open(lessonId))); },
    async lesson(lessonId) { return this.unwrap(await this.get(EP.lesson(lessonId))); },
    async quiz(quizId) { return this.unwrap(await this.memoGet(EP.quiz(quizId), 5 * 60000)); },

    async submitVideo(lessonId, answers, watchPercent) {
      return this.unwrap(await this.post(EP.video(lessonId), { answers: answers || [], watchPercent }));
    },
    async submitReading(lessonId, answers) {
      return this.unwrap(await this.post(EP.reading(lessonId), { answers: answers || [] }));
    },
    async submitQuiz(lessonId, answers) {
      return this.unwrap(await this.post(EP.quizProgress(lessonId), { answers: answers || [] }));
    },

    async submitBlock(blockId, submissionUrl) {
      return this.unwrap(await this.post(EP.blockSubmit(blockId), { submissionUrl: String(submissionUrl || '').trim() }));
    },

    async sessionContent(sessionId) {
      return this.unwrap(await this.get(EP.sessionContent(sessionId)));
    },

    async readingDoc(url) {
      if (!url) return '';
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 15000);
      try {
        const res = await fetch(BASE + EP.readingHtml(url), { credentials: 'include', signal: ac.signal });
        if (!res.ok) return '';
        const html = await res.text();
        return window.LmsUtil.stripHtml(html);
      } catch (e) {
        return '';
      } finally {
        clearTimeout(timer);
      }
    },
  };

  window.LmsApi = Api;
})();
