/* Rikkei LMS Auto Study - LLM helpers (calls run through the service worker) */
(function () {
  const U = window.LmsUtil;

  // Mặc định: model đo được phản hồi < 2s với prompt bài đọc thật (06/12/2026).
  // Danh sách dài hơn (nếu muốn thử chất lượng cao hơn) nằm trong preset "đầy đủ".
  const GEMINI_MODELS = [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-4-hydrogen',
    'gemini-3-flash-preview',
  ];

  // Toàn bộ model text còn phản hồi được (đã dò bằng key thật) — dùng cho nút "Điền thứ tự gợi ý"
  const GEMINI_MODELS_FULL = [
    'gemini-4-hydrogen',
    'gemini-3.8-flash',
    'gemini-3.7-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-3.1-pro-preview',
    'gemini-3-flash-preview',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemma-4-31b-it',
  ];

  const PROVIDER_DEFAULTS = {
    gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', models: GEMINI_MODELS, model: GEMINI_MODELS[0] },
    gemini_full: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', models: GEMINI_MODELS_FULL, model: GEMINI_MODELS_FULL[0] },
    openai: { baseUrl: 'https://api.openai.com/v1', models: ['gpt-4.1', 'gpt-4.1-mini'], model: 'gpt-4.1' },
    anthropic: { baseUrl: 'https://api.anthropic.com', models: ['claude-3-5-haiku-latest', 'claude-3-5-sonnet-latest'], model: 'claude-3-5-haiku-latest' },
    ollama: { baseUrl: 'http://127.0.0.1:11434', models: ['qwen2.5:7b', 'llama3.1:8b'], model: 'qwen2.5:7b' },
  };

  const DEFAULT_SETTINGS = {
    llm: {
      enabled: true,
      provider: 'openai',            // gemini | openai | anthropic | ollama
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'gpt-4.1',
      models: ['gpt-4.1', 'gpt-4.1-mini'],
      timeoutMs: 25000,
      thinkingOff: true,
      temperature: 0.2,
      maxTokens: 8192,
    },
    run: {
      doVideo: true,
      doReading: true,
      doQuiz: true,
      watchPercent: 100,
      skipCompleted: true,
      stopWhenLocked: true,
      delayMs: 350,
      readingTries: 3,
      quizRetries: 1,
      oracle: true,
      harvest: true,
      harvestBudget: 12,
      prefetchConcurrency: 4,
      unlockPlaceholderUrl: '   ',
      dryRun: false,
    },
  };

  function merge(base, patch) {
    const out = JSON.parse(JSON.stringify(base));
    for (const k of Object.keys(patch || {})) {
      const v = patch[k];
      if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = merge(out[k] || {}, v);
      else out[k] = v;
    }
    return out;
  }

  const AI = {
    DEFAULT_SETTINGS,

    async getSettings() {
      const got = await chrome.storage.local.get(['settings']);
      return merge(DEFAULT_SETTINGS, got.settings || {});
    },

    async saveSettings(patch) {
      const cur = await this.getSettings();
      const next = merge(cur, patch || {});
      await chrome.storage.local.set({ settings: next });
      return next;
    },

    hasKey(settings) {
      const s = settings || {};
      const llm = s.llm || {};
      const hasModel = (Array.isArray(llm.models) && llm.models.length > 0) || !!llm.model;
      if (llm.provider === 'ollama') return !!llm.baseUrl && hasModel;
      return !!llm.apiKey && hasModel;
    },

    GEMINI_MODELS,
    GEMINI_MODELS_FULL,
    PROVIDER_DEFAULTS,

    providerDefaults(provider) {
      return PROVIDER_DEFAULTS[provider] || PROVIDER_DEFAULTS.openai;
    },

    modelList(settings) {
      const llm = (settings && settings.llm) || {};
      const list = Array.isArray(llm.models) ? llm.models.filter(Boolean) : [];
      if (!list.length && llm.model) list.push(llm.model);
      return list;
    },

    onProgress: null,

    /**
     * MV3: service worker bị kill sau 30s idle → sendMessage reject "message port closed".
     * Thử lại vài lần để SW kịp spawn lại, thay vì đánh fail cả bài học.
     */
    async sendBg(type, payload, tries) {
      const max = tries || 3;
      let lastErr = null;
      for (let i = 0; i < max; i++) {
        try {
          const r = await chrome.runtime.sendMessage({ type, payload });
          if (r) return r;
        } catch (e) {
          lastErr = e;
          const msg = String((e && e.message) || e);
          if (!/message port closed|Receiving end does not exist|Could not establish connection/i.test(msg)) throw e;
        }
        await new Promise((r) => setTimeout(r, 400 * (i + 1)));
      }
      const err = new Error('Service worker không phản hồi' + (lastErr ? ' (' + lastErr.message + ')' : ''));
      err.code = 'SW_DEAD';
      throw err;
    },

    async chat(messages, options) {
      const opts = options || {};
      const settings = await this.getSettings();
      if (!this.hasKey(settings)) {
        const err = new Error('Chưa cấu hình LLM (API key / model). Mở Cài đặt để nhập.');
        err.code = 'NO_LLM';
        throw err;
      }
      const list = this.modelList(settings);
      if (this.onProgress) this.onProgress('Đang gọi AI (' + list.length + ' model trong hàng đợi)...');
      const res = await this.sendBg('llm/chat', { messages, json: !!opts.json, schema: opts.schema || null, llm: settings.llm });
      if (res && res.ok && this.onProgress && res.model) this.onProgress('AI trả lời bằng ' + res.model);
      if (!res || !res.ok) {
        const err = new Error((res && res.error) || 'LLM call failed');
        err.code = (res && res.code) || 'LLM_ERROR';
        err.attempts = (res && res.attempts) || [];
        this.lastError = err;
        if (this.onProgress && err.attempts.length) {
          this.onProgress('Lỗi AI: ' + err.attempts.map((a) => a.model + ':' + a.code).join(' → '));
        }
        throw err;
      }
      this.lastModel = res.model || '';
      this.lastAttempts = res.attempts || [];
      return res.text || '';
    },

    buildReadingPrompt(ctx) {
      const parts = [];
      parts.push('Bạn là sinh viên giỏi của Rikkei Education, đang làm bài đọc hiểu trong khóa học.');
      parts.push('Nhiệm vụ: trả lời câu hỏi bằng TIẾNG VIỆT, bám sát tài liệu, đúng trọng tâm, 2-5 câu.');
      parts.push('Yêu cầu: nêu kết luận trước, sau đó giải thích ngắn; nếu câu hỏi yêu cầu giá trị cụ thể thì phải ghi rõ giá trị đó; nếu là câu sửa lỗi thì nêu lỗi và cách sửa.');
      parts.push('Chỉ trả về nội dung câu trả lời, không mở đầu bằng lời chào, không dùng markdown quá dài.');
      if (ctx.docText) parts.push('\n--- TÀI LIỆU BÀI ĐỌC (trích) ---\n' + U.clip(ctx.docText, 24000));
      parts.push('\n--- CÂU HỎI ' + (ctx.index + 1) + '/' + ctx.total + ' ---\n' + U.stripHtml(ctx.question.content));
      if (ctx.feedback && ctx.feedback.length) {
        parts.push('\n--- NHẬN XÉT CỦA GIÁM KHẢO AI Ở LẦN TRƯỚC (điểm thấp) ---');
        for (const f of ctx.feedback.slice(0, 6)) parts.push('- ' + (f.comment || ''));
        parts.push('Hãy khắc phục đúng các điểm bị trừ và trả lời lại đầy đủ hơn.');
      }
      parts.push('\nĐộ dài mục tiêu: 80-220 từ.');
      return [
        { role: 'system', content: parts.slice(0, 4).join('\n') },
        { role: 'user', content: parts.slice(4).join('\n') },
      ];
    },

    async readingAnswer(ctx) {
      const text = await this.chat(this.buildReadingPrompt(ctx), {});
      return String(text || '').trim().replace(/^"|"$/g, '');
    },

    buildReadingBatchPrompt(ctx) {
      const lines = [];
      lines.push('Bạn là sinh viên giỏi của Rikkei Education, làm bài đọc hiểu.');
      lines.push('Trả lời TẤT CẢ câu hỏi bên dưới bằng TIẾNG VIỆT, mỗi câu 2-5 câu văn, bám sát tài liệu.');
      lines.push('YÊU CẦU BẮT BUỘC:');
      lines.push('1) Nêu kết luận trước, rồi giải thích ngắn gọn.');
      lines.push('2) Nếu câu hỏi yêu cầu một CON SỐ / ĐẾM / KẾT QUẢ CHẠY LỆNH / "ra gì" / "có lỗi không" thì phải ghi RÕ giá trị đó (ví dụ: "6 dòng", "ReferenceError", "2 quá hạn").');
      lines.push('3) Nếu là câu sửa lỗi: nêu lỗi, nguyên nhân, và dòng/cách sửa cụ thể.');
      lines.push('4) Nếu câu hỏi có nhiều ý (a, b, c) thì trả lời đủ từng ý, mỗi ý một câu.');
      lines.push('5) Nếu câu hỏi có các phương án A/B/C/D: hãy nêu RÕ phương án chọn (kèm nội dung phương án) và giải thích vì sao đúng, vì sao các phương án khác sai.');
      lines.push('6) Không lan man, không nhắc lại đề bài, không xin lỗi.');
      lines.push('Trả về DUY NHẤT JSON: {"answers":[{"questionId":"<id>","answer":"<câu trả lời>"}]} — không thêm chữ nào ngoài JSON.');
      if (ctx.docText) lines.push('\n--- TÀI LIỆU (trích) ---\n' + U.clip(ctx.docText, 24000));
      lines.push('\n--- DANH SÁCH CÂU HỎI ---');
      (ctx.questions || []).forEach((q, i) => {
        lines.push('[' + (i + 1) + '] questionId=' + q._id + ' :: ' + U.stripHtml(q.content));
      });
      if (ctx.strictQuote) {
        lines.push('');
        lines.push('=== CHẾ ĐỘ NGHIÊM: ĐÃ TRƯỢT ' + (ctx.attempt || 2) + ' LẦN ===');
        lines.push('Bắt buộc với MỌI câu:');
        lines.push('- TRÍCH NGUYÊN VĂN đoạn tài liệu/code liên quan (trong ngoặc kép), rồi mới kết luận.');
        lines.push('- Ghi đủ mọi giá trị cụ thể xuất hiện trong câu hỏi: số dòng, tên biến, giá trị chuỗi, tên lỗi, thứ tự.');
        lines.push('- Nếu câu hỏi hỏi "ra gì" thì viết ra đúng output từng dòng, đúng thứ tự.');
        lines.push('- Nếu câu hỏi hỏi "sửa thế nào" thì viết đúng đoạn code/dòng cần sửa.');
        lines.push('- Không dùng câu chung chung kiểu "cần kiểm tra lại" hay "tùy trường hợp".');
      }
      // Lần 1 trượt: đưa lại ĐẦY ĐỦ nhận xét của giám khảo AI cho TỪNG câu + câu trả lời cũ,
      // để lần 2 model biết chính xác mình bị trừ ở đâu và sửa đúng chỗ.
      if (ctx.feedback && ctx.feedback.length) {
        const prev = ctx.previousAnswers || {};
        const failing = ctx.feedback.filter((f) => typeof f.score !== 'number' || f.score < 70);
        lines.push('\n=== PHẦN NÀY ĐÃ BỊ CHẤM TRƯỢT (điểm trung bình < 70) ===');
        if (typeof ctx.averageScore === 'number') lines.push('Điểm trung bình lần trước: ' + ctx.averageScore + '/100. Cần ≥ 70.');
        lines.push('Dưới đây là NHẬN XÉT NGUYÊN VĂN của giám khảo cho từng câu. Bắt buộc sửa đúng từng điểm bị trừ:');
        for (const f of failing.length ? failing : ctx.feedback) {
          lines.push('');
          lines.push('· questionId=' + f.questionId + (typeof f.score === 'number' ? ' (điểm ' + f.score + '/100)' : ''));
          if (prev[f.questionId]) lines.push('  Câu trả lời cũ: ' + U.clip(prev[f.questionId], 400));
          if (f.comment) lines.push('  Nhận xét: ' + f.comment);
        }
        lines.push('');
        lines.push('YÊU CẦU CHO LẦN NÀY:');
        lines.push('- Sửa ĐÚNG những gì nhận xét nêu thiếu/sai; giữ những gì đã được khen.');
        lines.push('- Nếu nhận xét nói thiếu một giá trị cụ thể (số dòng, tên lỗi, giá trị biến) thì phải ghi giá trị đó.');
        lines.push('- Nếu nhận xét nói chưa giải thích vì sao thì thêm đúng phần giải thích đó.');
        lines.push('- Trả lời lại cả câu đã đạt nếu cần, nhưng không được làm mất ý đã được điểm.');
      }
      return [
        { role: 'system', content: lines.slice(0, 8).join('\n') },
        { role: 'user', content: lines.slice(8).join('\n') },
      ];
    },

    /** Chia lô 6 câu/request để JSON không bị cắt khi tài liệu dài. */
    async readingAnswersChunked(ctx, sizePerChunk) {
      const qs = ctx.questions || [];
      const size = Math.max(1, Number(sizePerChunk) || 6);
      const out = {};
      for (let i = 0; i < qs.length; i += size) {
        const part = await this.readingAnswersBatch({ ...ctx, questions: qs.slice(i, i + size) });
        Object.assign(out, part);
        const got = Object.keys(part).length;
        if (got < Math.min(size, qs.length - i) && this.onProgress) {
          this.onProgress('lô ' + (Math.floor(i / size) + 1) + ' thiếu ' + (Math.min(size, qs.length - i) - got) + ' câu, sẽ soạn riêng');
        }
      }
      return out;
    },

    async readingAnswersBatch(ctx) {
      const raw = await this.chat(this.buildReadingBatchPrompt(ctx), { json: true, schema: 'reading' });
      const data = U.extractJson(raw);
      const list = (data && (data.answers || data.result || data)) || [];
      const out = {};
      if (Array.isArray(list)) {
        for (const item of list) {
          if (!item) continue;
          const qid = item.questionId || item.id || item.question_id;
          const text = item.answer || item.textAnswer || item.text || item.content;
          if (qid && typeof text === 'string' && text.trim()) out[qid] = text.trim();
        }
      }
      return out;
    },

    buildQuizPrompt(ctx) {
      const lines = [];
      lines.push('Bạn là chuyên gia làm trắc nghiệm cho sinh viên Rikkei Education. Chọn đáp án ĐÚNG NHẤT cho từng câu.');
      lines.push('Bài thi yêu cầu đúng ' + (ctx.passThreshold != null ? ctx.passThreshold : 100) + '% mới đạt → phải chính xác tuyệt đối, không đoán bừa.');
      lines.push('Chỉ dựa vào kiến thức và nội dung câu hỏi. Với câu hỏi code, hãy tính toán cẩn thận từng bước.');
      lines.push('Trả về DUY NHẤT một JSON đúng định dạng:');
      lines.push('{"answers":[{"questionId":"<id>","optionIds":["<id đáp án>"]}]}');
      lines.push('Với câu nhiều đáp án đúng, optionIds có thể chứa nhiều id. Với câu tự luận, thêm "textAnswer".');
      lines.push('Không thêm giải thích ngoài JSON.');

      const body = [];
      body.push('ĐỀ BÀI: ' + (ctx.title || ''));
      (ctx.questions || []).forEach((q, i) => {
        body.push('\n[' + (i + 1) + '] questionId=' + q._id + ' | type=' + q.type + ' | ' + U.stripHtml(q.content));
        (q.options || []).forEach((o, j) => {
          body.push('   - ' + U.letter(j) + '. ' + U.stripHtml(o.content) + '  => optionId=' + o._id);
        });
      });
      if (ctx.previousAnswers?.length) {
        body.push('Đáp án đã nộp theo questionId: ' + JSON.stringify(ctx.previousAnswers));
        body.push('Giải lại từng câu rồi đối chiếu với đáp án đã nộp. Giữ đáp án đúng. Tổng điểm không cho biết cụ thể câu nào sai.');
      }
      if (ctx.feedback && ctx.feedback.length) {
        body.push('\nKẾT QUẢ LẦN TRƯỚC: chỉ đúng ' + ctx.lastCorrect + '/' + ctx.lastTotal + ' câu. Các đáp án đã chọn có thể sai, hãy kiểm tra lại toàn bộ và cân nhắc kỹ từng phương án, loại trừ phương án sai.');
      }
      return [
        { role: 'system', content: lines.join('\n') },
        { role: 'user', content: body.join('\n') },
      ];
    },

    async quizAnswers(ctx) {
      const raw = await this.chat(this.buildQuizPrompt(ctx), { json: true, schema: 'answers' });
      const data = U.extractJson(raw);
      const list = (data && (data.answers || data.result || data)) || [];
      const out = {};
      if (Array.isArray(list)) {
        for (const item of list) {
          if (!item) continue;
          const qid = item.questionId || item.id || item.question_id;
          if (!qid) continue;
          const ids = item.optionIds || item.selectedOptionIds || item.options || item.answerIds;
          if (Array.isArray(ids) && ids.length) out[qid] = { optionIds: ids.map(String) };
          else if (typeof item.optionId === 'string') out[qid] = { optionIds: [item.optionId] };
          else if (typeof item.textAnswer === 'string') out[qid] = { textAnswer: item.textAnswer };
        }
      }
      return out;
    },

    buildVideoPrompt(q) {
      const lines = [];
      lines.push('Chọn đáp án đúng nhất cho câu hỏi trắc nghiệm sau. Trả về JSON: {"optionIds":["<id>"]} và không kèm gì khác.');
      lines.push('questionId=' + q._id + ' | type=' + q.type);
      lines.push(U.stripHtml(q.content));
      (q.options || []).forEach((o, j) => lines.push(U.letter(j) + '. ' + U.stripHtml(o.content) + ' => ' + o._id));
      return [
        { role: 'system', content: 'Bạn là trợ lý giải trắc nghiệm chính xác cao, chỉ xuất JSON.' },
        { role: 'user', content: lines.join('\n') },
      ];
    },

    buildVideoBatchPrompt(questions) {
      const lines = [];
      lines.push('Chọn đáp án ĐÚNG cho từng câu trắc nghiệm bên dưới. Tính toán cẩn thận với câu về code.');
      lines.push('Trả về DUY NHẤT JSON: {"answers":[{"questionId":"<id>","optionIds":["<id>"]}]} — không thêm chữ nào khác.');
      lines.push('Với câu nhiều đáp án đúng, optionIds có thể chứa nhiều id.');
      (questions || []).forEach((q, i) => {
        lines.push('');
        lines.push('[' + (i + 1) + '] questionId=' + q._id + ' | type=' + q.type);
        lines.push(U.stripHtml(q.content));
        (q.options || []).forEach((o, j) => lines.push('   ' + U.letter(j) + '. ' + U.stripHtml(o.content) + '  => optionId=' + o._id));
      });
      return [
        { role: 'system', content: 'Bạn là trợ lý giải trắc nghiệm chính xác cao, chỉ xuất JSON.' },
        { role: 'user', content: lines.join('\n') },
      ];
    },

    /** Trả về map {questionId: [optionIds]} cho nhiều câu chỉ trong MỘT request. */
    async videoChoices(questions) {
      const raw = await this.chat(this.buildVideoBatchPrompt(questions), { json: true, schema: 'answers' });
      const data = U.extractJson(raw);
      const list = (data && (data.answers || data.result || data)) || [];
      const out = {};
      if (Array.isArray(list)) {
        for (const item of list) {
          if (!item) continue;
          const qid = item.questionId || item.id || item.question_id;
          const ids = item.optionIds || item.selectedOptionIds || item.ids;
          if (qid && Array.isArray(ids) && ids.length) out[qid] = ids.map(String);
        }
      }
      return out;
    },

    async videoChoice(q) {
      const raw = await this.chat(this.buildVideoPrompt(q), { json: true });
      const data = U.extractJson(raw);
      const ids = (data && (data.optionIds || data.selectedOptionIds || data.ids)) || [];
      return Array.isArray(ids) ? ids.map(String) : [];
    },
  };

  window.LmsAI = AI;
})();
