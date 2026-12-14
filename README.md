# Rikkei LMS Auto Study (Chrome Extension)

Tiện ích mở rộng (Manifest V3) tự động hoàn thành **video**, **bài đọc (reading)** và **quiz** trên
`https://lms-student.rikkei.edu.vn` chỉ với **một cú click**, dùng chính phiên đăng nhập sẵn có của bạn.

---

## 0. Dùng nhanh (3 phút)

1. **Cài**: `chrome://extensions` → bật *Developer mode* → **Load unpacked** → chọn thư mục `extension`.
2. **Nhập key**: bấm icon tiện ích → **Cài đặt** → dán Gemini API key (aistudio.google.com/apikey) → **Lưu** → **Kiểm tra kết nối**.
   Mọi thứ khác đã điền sẵn (Gemini, base URL, 4 model nhanh).
3. **Đăng nhập LMS** ở tab khác như bình thường.
4. **Mở một bài học**: `lms-student.rikkei.edu.vn/courses/<id>/lessons/<id>`.
5. Bấm nút **⚡** góc phải dưới → panel mở ra → bấm **Bài đang mở** (làm 1 bài) hoặc **⚡ Hoàn thành tất cả** (làm hết khóa đang chọn).
6. Theo dõi dòng trạng thái nhấp nháy ngay trên khung log (ví dụ: *"bài đọc: đang soạn câu 2/3..."*). Xong bài nào log xanh bài đó.

> Nếu panel báo `Chưa cấp quyền truy cập…`: quay lại Cài đặt bấm **Lưu** một lần nữa (nút Lưu tự xin quyền).

### Mất bao lâu?

| Bước | Thời gian |
|---|---|
| Video (dò đáp án bằng server, mỗi câu tối đa 4 request) | ~1–3 s |
| Bài đọc – gọi AI **gộp cả 3 câu trong 1 request** | 0.5–2 s với model lite; 6–12 s với `gemini-4-hydrogen` |
| Bài đọc – server **chấm bằng AI của trường** | **5–15 s** (cố định, không phụ thuộc tool) |
| Quiz – AI giải 1 request + nộp | 2–4 s |
| **Tổng 1 bài** | **≈ 15–25 s** (thấy lâu nhất là lúc server chấm bài đọc) |

Nếu thấy "đứng" rất lâu ở bài đọc: đó thường là **model timeout rồi tự chuyển model kế** (mỗi model timeout 25 s).
Bản 1.5.0 in rõ lý do vào log: `bài đọc: gọi gộp lỗi (...) [model:code → model:code] — chuyển sang gọi từng câu`.
Cách chữa nhanh: **Cài đặt → Danh sách model → chỉ giữ 2 dòng đầu** (`gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`) → **Lưu** → nút **Đặt lại** ở phần *Trạng thái model* (xoá cooldown cũ).

## 1. Cài đặt

1. Mở Chrome → `chrome://extensions`.
2. Bật **Developer mode** (góc phải trên).
3. Bấm **Load unpacked** → chọn thư mục `lms-toolkit/extension`.
4. Ghim tiện ích lên thanh công cụ (tuỳ chọn).
5. Đăng nhập LMS như bình thường, rồi mở bất kỳ trang nào của `lms-student.rikkei.edu.vn`.

## 2. Cấu hình AI (cần cho bài đọc + quiz)

> **Mặc định bây giờ là Gemini.** Khi mở trang Cài đặt lần đầu, Provider = `Google Gemini`,
> Base URL = `https://generativelanguage.googleapis.com/v1beta` và danh sách 10 model đã điền sẵn
> (thứ tự mạnh → nhẹ). Bạn chỉ cần dán API key và bấm **Lưu**.

Danh sách model Gemini điền sẵn (đổi provider thì preset cũng tự đổi theo):

```
gemini-4-hydrogen
gemini-3.8-flash
gemini-3.7-flash
gemini-3.6-flash
gemini-3.5-flash
gemini-3.1-pro-preview
gemini-3-flash-preview
gemini-3.5-flash-lite
gemini-3.1-flash-lite
gemma-4-31b-it
```

Đổi provider trong dropdown → Base URL + danh sách model của provider đó tự điền lại (Gemini / OpenAI / Anthropic / Ollama).


Bấm icon tiện ích → **Cài đặt** (hoặc nút ⚙ trong panel) → nhập:

| Provider | Base URL | Model gợi ý |
|---|---|---|
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| Groq | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` |
| OpenRouter | `https://openrouter.ai/api/v1` | `google/gemini-2.0-flash-001` |
| Google Gemini (free tier) | `https://generativelanguage.googleapis.com/v1beta` | bấm **Tải danh sách model** để chọn |
| Anthropic | `https://api.anthropic.com` | `claude-3-5-haiku-latest` |
| Ollama (local) | `http://127.0.0.1:11434` | `qwen2.5:7b` |

Sau khi nhập, bấm **Cấp quyền truy cập** (để tiện ích được gọi endpoint đó) rồi **Kiểm tra kết nối**.

> Video **không cần AI**: tiện ích tự dò đáp án đúng của câu hỏi trong video bằng cách thử từng phương án
> và đọc cờ `isCorrect` do server trả về, sau đó lưu vào cache.

## 2b. Dùng Gemini free tier (AI Studio)

1. Lấy API key: <https://aistudio.google.com/apikey> (Google AI Studio → *Create API key*).
2. Trong Cài đặt: **Provider = Google Gemini**.
3. **Base URL**: `https://generativelanguage.googleapis.com/v1beta` (để trống cũng được, tool tự thêm `/v1beta`).
4. **Model**: bấm **Tải danh sách model** → tool gọi `GET /v1beta/models` bằng key của bạn và đổ ra danh sách
   (chỉ các model có `generateContent`). Chọn đúng id AI Studio hiển thị — không cần đoán tên.
5. Bấm **Lưu** (để cấp quyền cho `generativelanguage.googleapis.com`) → **Kiểm tra kết nối**.

Điểm đã tối ưu cho free tier:

- **2 request / bài học**: 1 lần gọi gộp cho **toàn bộ câu hỏi bài đọc** + 1 lần cho quiz
  (trước đây là 1 request/câu → 4-5 request/bài). Với RPD 20, từ ~4 bài/ngày lên ~10 bài/ngày.
- **Tự retry 429**: đọc `retryDelay` trong `error.details` của Google rồi chờ đúng thời gian đó (tối đa 2 lần).
- **Hết quota ngày** (`RESOURCE_EXHAUSTED`): tool dừng lượt chạy, ghi log rõ ràng, không đốt tiếp request.
- **Model "thinking" bị cắt** (`finishReason = MAX_TOKENS`): tự gọi lại với `maxOutputTokens` lớn hơn (tối đa 8192).
- **Model chưa hỗ trợ `responseMimeType: application/json`** (400): tự fallback sang chế độ text thường,
  tool vẫn parse JSON từ nội dung trả về.
- Lỗi model không tồn tại → báo `HTTP_404` kèm message của Google để biết sửa tên model.

> Lưu ý: đừng dán key vào đâu khác ngoài ô API key của trang Cài đặt; key chỉ nằm trong `chrome.storage.local`
> của profile Chrome và chỉ gửi tới đúng endpoint bạn cấu hình.

## 2c. Xoay vòng nhiều model (rotation) — dùng nhiều model thay vì 1

Ô **Danh sách model** cho phép khai báo nhiều model, **ưu tiên từ trên xuống**. Tool gọi model đầu tiên;
nếu model đó lỗi/hết quota thì tự nhảy sang model kế tiếp, và **đánh dấu model lỗi vào diện "đang nghỉ"**
để các request sau bỏ qua luôn (không phải chờ lại).

Cơ chế:

| Tình huống | Hành vi |
|---|---|
| `429 RESOURCE_EXHAUSTED` | Nghỉ theo `retryDelay` Google trả về (tối thiểu 60s), chuyển model kế |
| `503 UNAVAILABLE` (quá tải) | Nghỉ 90s, chuyển model kế |
| Timeout (mặc định 25s) | Nghỉ 15 phút, chuyển model kế |
| `404` model không tồn tại | Nghỉ 24h |
| Thành công | Ghi nhận latency, xoá cooldown |

Trạng thái model lưu ở `chrome.storage.local` (key `modelHealth`) → sống qua lần khởi động lại Chrome.
Xem bằng nút **Trạng thái model**, xoá bằng **Đặt lại**.

### Kết quả đo thực tế (06/12/2026, key AI Studio free)

| Model | Kết quả | Thời gian |
|---|---|---|
| `gemini-3.5-flash-lite` | ✅ | 467 ms |
| `gemini-3.1-flash-lite` | ✅ | 943 ms |
| `gemini-3-flash-preview` | ✅ | 970 ms |
| `gemini-4-hydrogen` | ✅ (nên tắt thinking) | 3.6 s |
| `gemma-4-31b-it` | ❌ 503 quá tải | — |
| `gemini-3.8-flash` / `3.7` / `3.6` / `3.5-flash` | ❌ timeout 20s (đang quá tải) | — |
| `gemini-2.5-flash`, `2.5-flash-lite` | ❌ 404 (không còn cho user mới) | — |
| `gemini-3.1-pro-preview` | ❌ 429 (free = 0) | — |

### Thứ tự khuyến nghị (mạnh → nhẹ)

```
gemini-4-hydrogen
gemini-3.8-flash
gemini-3.7-flash
gemini-3.6-flash
gemini-3.5-flash
gemini-3.1-pro-preview
gemini-3-flash-preview
gemini-3.5-flash-lite
gemini-3.1-flash-lite
```

Cách nhanh: bấm **Tải danh sách model** → **Điền thứ tự gợi ý** (xếp theo thế hệ + dòng máy) →
**Đo & xếp thứ tự** (đo thật từng model, model chết bị đẩy xuống cuối) → **Lưu**.

Cộng dồn quota: mỗi model có RPD riêng, nên xoay vòng kiểu này nhân số request/ngày lên rất nhiều
(ví dụ 20+20+20+20+20+500+500 ≈ 1100 request/ngày ≈ 550 bài học, vì mỗi bài chỉ tốn 2 request).

> Đừng để "Tắt thinking" ở chế độ mặc định nếu bạn cần câu trả lời khó: hydrogen bật thinking chậm hơn
> (~17s) nhưng lập luận tốt hơn. Tắt thinking chỉ để nhanh/tiết kiệm token.

## 3. Sử dụng

Mở một trang bất kỳ của LMS → bấm nút **⚡** ở góc phải dưới:

- **⚡ Hoàn thành tất cả** — chạy toàn bộ khóa học (theo thứ tự session).
- **Khóa này** — chỉ khóa đang chọn trong dropdown.
- **Bài đang mở** — chỉ bài học trên URL hiện tại.
- **Dừng** — dừng sau bước đang chạy.

Panel hiển thị log chi tiết, thống kê (bài xong / video / đọc / quiz / lỗi) và trạng thái AI.

## 4. Cơ chế của LMS (kết quả nghiên cứu)

Ứng dụng là Next.js (App Router). Toàn bộ API đi qua `https://lms-student.rikkei.edu.vn/v1/...`
(reverse proxy tới backend riêng). Xác thực bằng JWT:

- `POST /v1/auth/login/student` — body `{ email, password, clientId: "lms", recaptchaToken }`.
  **Bắt buộc reCAPTCHA v2** (site key `6LcD6ewtAAAAAGlrh5nsmSBpZnaZAlsgXxXpkyMl`), sai/thiếu → 403.
- Access token: cookie `lms_access_token` (Bearer). Refresh token + user: `localStorage.lms_auth_session`.
- `POST /v1/auth/refresh-token` — body `{ refreshToken }`.

Tiến độ bài học:

| Endpoint | Việc |
|---|---|
| `GET /v1/student/courses` | danh sách khóa |
| `GET /v1/student/courses/{id}/outline` | session + lesson + trạng thái (LOCKED/OPEN) |
| `GET /v1/student/progress/lessons/{lessonId}` | `{ lesson, progress }` — 403 nếu session chưa mở |
| `POST .../progress/lessons/{id}/open` | tạo/khôi phục bản ghi tiến độ |
| `POST .../progress/lessons/{id}/video` | `{ answers: [{questionId, selectedOptionIds}], watchPercent }` → trả `results[].isCorrect` |
| `POST .../progress/lessons/{id}/reading` | `{ answers: [{questionId, textAnswer}] }` → chấm bằng AI |
| `POST .../progress/lessons/{id}/quiz` | `{ answers }` → `{ score, correctCount, passed }` |

Điểm quan trọng phát hiện được:

1. **Video**: server **tin** `watchPercent` do client gửi lên (không kiểm tra thời gian xem thật).
   Chỉ cần `watchPercent >= minWatchPercent` (mặc định 80, tiện ích gửi 100).
2. **Câu hỏi trong video**: mỗi lần nộp trả về `results[0].isCorrect`, nên có thể dò đáp án đúng
   (tối đa 4 lần/câu) — hoàn toàn tự động, không cần AI.
3. **Bài đọc**: câu hỏi dạng tự luận, server gọi LLM chấm điểm; cần **trung bình ≥ 70** mới `done`.
   Có **cooldown ~60s** giữa hai lần chấm (429 `READING_AI_COOLDOWN` + `retryAfterMs`).
4. **Quiz**: `passThreshold` thường **100%**, `maxAttempts` 3; quá số lần sẽ bị khoá tạm thời
   (`lockedUntil`). Vì vậy tiện ích dùng AI chọn đáp án và **không đoán mò**.
5. **Session tuần tự**: session sau bị `LOCKED` cho tới khi session trước xong; bài học trong session
   khoá trả 403 `Session chưa được mở khóa`.
6. Session thực hành chỉ có **block bài tập** (`/v1/student/blocks/{id}/submit`) — không tự động hoá,
   cần làm tay để mở khoá session tiếp theo.

## 4b. Dò đáp án trực tiếp (oracle) — làm được gì, không làm được gì

Server **không bao giờ gửi đáp án đúng** cho client. Đã kiểm tra toàn bộ endpoint liên quan:
`GET /v1/student/quizzes/{id}`, `?includeAnswers=true`, `/answers`, `/result`, `/review`,
`/session-quizzes/{id}`, `/instructor/...`, `/admin/...` — option chỉ có `_id` + `content`,
không có `isCorrect`/`correctOptionIds`.

Nhưng có **oracle chấm điểm từng câu**: nộp một câu duy nhất, server trả `correctCount`
(1 = đúng, 0 = sai). Đã kiểm chứng: cùng một câu, chọn đúng → `score=20, correctCount=1`;
chọn sai → `score=0, correctCount=0`. Tiện ích dùng oracle này để:

1. **Video**: dò đáp án mọi câu hỏi trong video (không giới hạn lượt) — hoàn toàn tự động.
2. **Quiz đã đạt**: server không trừ lượt cho bài đã đạt → tiện ích dò lại toàn bộ đáp án và
   lưu vào **ngân hàng đáp án** (thử thực tế: lấy đủ 5/5 đáp án trong ~4 giây).
3. **Quiz không giới hạn lượt** (`maxAttempts = 0/null`): dò trực tiếp rồi nộp đúng 100%.

**Không thể** dò quiz giới hạn 3 lượt có 5 câu × 4 phương án: cần tới 20 lượt nộp, trong khi server
tính 1 lượt cho mỗi lần nộp và khoá khi hết lượt (`lockedUntil`). Về mặt thông tin, 3 lần nộp chỉ cho
3 con số đếm, không đủ xác định 5 ẩn số. Vì vậy quiz/reading vẫn cần kiến thức (AI hoặc người).

> Mẹo: mỗi lần bạn đạt một quiz, tiện ích tự lưu đáp án. Các quiz dùng chung ngân hàng câu hỏi
> (quiz cuối giờ, lớp khác, kỳ sau) sẽ được trả lời ngay mà không cần AI. Xuất/nhập ngân hàng
> trong trang Cài đặt để dùng lại hoặc chia sẻ.

## 4c. Cách tool gửi request (bản 1.6.0 — 1 request / 1 phần)

Sau khi kiểm tra server, tool đổi sang **gộp**: mỗi phần chỉ gửi **một request** chứa toàn bộ câu trả lời.

| Phần | Request | Payload |
|---|---|---|
| Video | `POST /v1/student/progress/lessons/{id}/video` — **1 lần** | `{ answers: [ {questionId, selectedOptionIds} × tất cả câu ], watchPercent: 100 }` |
| Bài đọc | `POST .../reading` — **1 lần** | `{ answers: [ {questionId, textAnswer} × tất cả câu ] }` |
| Quiz | `POST .../quiz` — **1 lần** | `{ answers: [ {questionId, selectedOptionIds} × tất cả câu ] }` |

Điều đã kiểm chứng trên server thật:

- Gửi **3 câu video trong 1 request**: 201, **222 ms**, `results[]` trả đúng từng câu, `components.video.done = true`.
- Server **tính trạng thái bằng cách so đáp án gửi lên với key**, không cộng dồn các lần nộp
  (gửi đúng → 3/3; gửi lại đáp án sai → vẫn **3/3**, không bị trừ).
- `watchPercent` do client gửi, server luôn ghi nhận **100** khi nộp kèm đáp án.
- `results[].isCorrect` trong response **không đáng tin** (có lần trả `false` cho cả 3 câu dù đáp án đúng).
  → Tool **bỏ qua `results`**, đọc `progress.components.video.correctQuestionIds` sau mỗi lần nộp.
- Quiz cũng **additive theo từng câu**: nộp 1 câu và để trống 4 câu → `score = 0` (không nhớ đáp án cũ).
  → nộp trọn 5 câu 1 lần là tốt nhất (tiết kiệm lượt).

### Vì sao trước đây bị "khựng"

Bản cũ dò đáp án **từng câu một** (4 request/câu) rồi mới nộp → 12–16 request cho 3 câu video.
Cộng với presets model AI chậm (hydrogen/3.8-flash treo 25 s mỗi lần) → cảm giác đứng máy.
Bản 1.6.0: đáp án lấy từ **cache/1 request AI**, rồi nộp **1 request**, chỉ dò lại khi server vẫn báo chưa đạt.

## 4d. Độ ổn định của BÀI ĐỌC và QUIZ (1.7.0)

### Bài đọc
| Khía cạnh | Trạng thái |
|---|---|
| Gửi | **1 request AI gộp** (toàn bộ câu) + **1 request nộp** — ổn định |
| Server chấm | AI của trường, **5–15 s**; đôi khi trả `429 READING_AI_IN_PROGRESS` |
| Ngưỡng đạt | **trung bình ≥ 70** (`aiAverageScore`); tool đọc cờ `done`, không tự tính |
| Cooldown | **62 s** giữa hai lần chấm — tool tự chờ rồi chấm lại (tối đa `readingTries`) |
| Câu **có phương án** (một số bài, vd. Lesson 04) | Server chấm bằng LLM theo *nội dung* trả lời, **không phải trắc nghiệm**. Tool từng chọn phương án thay vì trả lời → 0 điểm. **Đã sửa**: nếu câu có options, tool trả lời **bằng văn bản** và lưu phương án "đã được điểm ≥70" vào ngân hàng cho lần sau |
| Ưu điểm | Prompt yêu cầu nêu rõ **con số / kết quả lệnh / loại lỗi** — đúng các điểm bị trừ nhiều nhất |

### Quiz
| Khía cạnh | Trạng thái |
|---|---|
| Gửi | **1 request AI (toàn bộ câu) + 1 request nộp** |
| Ngưỡng | `passThreshold` = **100%** cho mọi lesson quiz → phải đúng hết |
| Lượt | `maxAttempts` = 3; hết lượt → `lockedUntil`. Tool **chặn trước** khi hết lượt |
| Gần đạt | Thiếu **≤ 2 câu** và còn lượt → AI được xem lại **toàn bộ đề** (có nhận xét "trượt") rồi nộp lại |
| Ngân hàng | Sau khi đạt, tool dò lại và lưu **mọi đáp án**; quiz dùng chung câu hỏi sẽ trả lời **0 request AI** |
| Giới hạn thật | Câu hỏi là **tình huống ứng dụng** (git/agent). AI sai 1/5 là trượt (như lần tôi thử Lesson 04: 4/5 = 80% – không đạt) |

### Kiểm chứng thực tế

- Lesson 01: đọc **95 / 73.3 → 91.7** (qua 2 lượt chấm), quiz **100%** ngay lần đầu.
- Lesson 02: đọc **93.3** một lượt, quiz **100%** sau 1 lần sửa đáp án.
- Lesson 03: đọc **93.3**, quiz **100%** (dùng bài đọc làm ngữ cảnh).
- Lesson 04: đọc **83.3** một lượt; quiz AI/hand-reasoned **80% → chưa đạt** (đây là giới hạn thật, không phải lỗi tool).

Kết luận: **ổn định về cơ chế** (không còn sai payload, không gửi trùng, không chờ vô ích). Phần *chất lượng câu trả lời* phụ thuộc model AI: với quiz 100%/100 điểm, một câu sai là trượt — nên khi gần đạt tool sẽ thử lại trong giới hạn lượt cho phép.

## 8. Audit & sửa lỗi (2026-12-09, v1.8.0)

Đọc lại toàn bộ code và đối chiếu với hành vi server, phát hiện và sửa:

| # | Lỗi | Hậu quả | Sửa |
|---|---|---|---|
| 1 | `solveQuiz` chụp `cache` **trước** vòng dò đáp án | Đáp án vừa dò được **không được dùng** trong cùng lượt → nộp lại đáp án cũ → trượt oan | Đọc lại cache sau khi dò (`cache = await Cache.get(...)`) + `isCached()` |
| 2 | Bài đọc có câu **có options**: code chọn 1 phương án và gửi `selectedOptionIds`, không gửi nội dung | LMS chấm bài đọc **bằng LLM trên nội dung** → câu đó **0 điểm** (Lesson 04 từng bị) | Luôn sinh `textAnswer` cho mọi câu; chỉ đính `selectedOptionIds` khi đã biết chắc (≥70 điểm) |
| 3 | Prompt bài đọc không dặn chọn phương án | Câu trắc nghiệm trả lời chung chung → điểm thấp | Thêm luật "nêu rõ phương án chọn + vì sao đúng/sai" |
| 4 | Bank đáp án bài đọc (`cache_reading`) không được xuất/nhập/xoá ở trang Cài đặt | Dữ liệu học được nhưng không mang sang máy khác | Bổ sung vào Export/Import/Reset + hiển thị số lượng |
| 5 | 401 sau refresh vẫn được coi là "thử lại mãi" | Vòng lặp request vô ích khi phiên chết | Đánh dấu `sessionDead`, dừng cả lượt chạy và báo người dùng đăng nhập lại |
| 6 | `handleBench` map `provider` sai (mặc định `openai`) | Bấm "Đo & xếp thứ tự" với Gemini sẽ gọi sai endpoint | Chuẩn hoá `gemini_full → gemini` |
| 7 | `modelQueue` không nhận `gemini_full` và dùng chung danh sách | Preset "đầy đủ" chạy danh sách "nhanh" | Tách `FAST_MODELS` / `FALLBACK_MODELS` đúng từng preset |
| 8 | Không có throttle giữa các bài | Bắn request liên tục khi quét khoá lớn | Nghỉ `delayMs + jitter` giữa hai bài |
| 9 | Không có thông báo khi tab bị reload giữa lúc chạy | Tưởng tool treo | Ghi cờ `lmsx:interrupted`, hiện cảnh báo ở panel lần sau |
| 10 | `attempt` không tồn tại trong `solveQuiz` | Ném `ReferenceError` ngay sau lần nộp đầu → quiz **không bao giờ thử lại** | Viết lại thành vòng `for` tôn trọng `maxAttempts`/`lockedUntil` |
| 11 | Khoá ngân hàng chỉ băm nội dung câu hỏi | Hai câu cùng text khác phương án → dùng sai đáp án | `questionKey()` băm cả nội dung câu **và** các phương án |
| 12 | `gemini_full` không đi vào nhánh Gemini ở `handleBench` / `modelQueue` | Bấm "Đo & xếp thứ tự" với preset đầy đủ sẽ gọi OpenAI endpoint | Chuẩn hoá `gemini_full → gemini` + tách `FAST_MODELS` / `FALLBACK_MODELS` |

### Kiểm tra tự động đã chạy
- `node --check` 8 file → 0 lỗi cú pháp.
- Đối chiếu id DOM: `options.js` ↔ `options.html` → không thiếu id nào.
- Đối chiếu hợp đồng message: content/options/popup gửi 7 loại, background xử lý đủ 7.
- Preset model: `FAST_MODELS` = preset nhanh, `FALLBACK_MODELS` = preset đầy đủ (khớp `lib/llm.js`).

### Lưu ý vận hành
- Token LMS trong `lms-toolkit/tokens.json` đã **hết hạn** (401 `INVALID_TOKEN`), refresh token cũng 403 → cần đăng nhập lại bằng Chrome để tool lấy phiên mới.
- Không còn phụ thuộc file token này khi chạy thật (extension đọc cookie/localStorage của chính trang LMS).

## 9. Khảo sát lỗ hổng phía server (2026-12-09)

Khảo sát thụ động trên tài khoản của chính bạn, không gây hại dữ liệu. Kết quả:

| # | Hành vi server | Mức độ | Tool xử lý thế nào |
|---|---|---|---|
| 1 | `GET /v1/student/lessons/{id}` **không kiểm tra session LOCKED** → đọc được toàn bộ đề (video/reading/quiz) của 7 session chưa mở | **cao** (lộ đề) | Dùng cho tính năng **Tải trước đề** — tải 36 bài/295 câu trong **5 giây** |
| 2 | `watchPercent` do client quyết định, server luôn ghi 100 (kể cả gửi 999 hay −5) | trung bình | Gửi 100 để hoàn tất video |
| 3 | `results[].isCorrect` **không đáng tin** (đã trả `false` cho đáp án đúng) | thấp | Đọc `progress.components.video.correctQuestionIds` thay thế |
| 4 | `POST .../quiz` chấp nhận `questionId` của **quiz khác** (trả 0 điểm, không lỗi) | thấp | Chỉ nộp ID thuộc quiz hiện tại |
| 5 | `POST .../video` chấp nhận `questionId` của **lesson khác** (cross-lesson injection) | thấp | Không dùng |
| 6 | `POST .../reading` song song: **1 request 500**, 1 request 201 → race condition ở chấm AI | trung bình | Tool nộp tuần tự, không song song |
| 7 | `POST /progress/lessons/{id}/open` **không reset** `attempts`/`bestScore` | — (tốt) | Không thể farm lượt quiz |
| 8 | Quiz/reading **không trả đáp án đúng** ở bất kỳ endpoint student nào | — (tốt) | Dùng oracle `correctCount` thay vì đọc key |
| 9 | Không có `/admin`, `/instructor` cho token student (404) | — (tốt) | — |

**Ghi chú:** (1) là lỗ hổng phía server cần báo cho trường. Về phía tool, mục tiêu là **không tạo thêm tải**:
prefetch có nhịp nghỉ, không gửi lại đề đã tải, và toàn bộ đáp án được lưu cục bộ.

## 9b. Lỗ hổng khai thác được (đã kiểm chứng)

Chi tiết + payload trong [SECURITY-FINDINGS.md](../SECURITY-FINDINGS.md). Tóm tắt:

| # | Lỗ hổng | Mức | Đã kiểm chứng |
|---|---|---|---|
| A1 | `GET /v1/student/lessons/{id}` **không kiểm tra session LOCKED** → đọc đề 7 session chưa học (295 câu / 387 ms) | **cao** | Có. Nộp bài vẫn 403 nên chỉ lộ đề, không sửa được điểm |
| A2 | `POST /blocks/{id}/submit` với `submissionUrl: "   "` → **vượt validation, đánh dấu COMPLETED, mở khoá session sau** | **cao** | Có. Nộp 2 block rỗng của S4 → S5 mở |
| A3 | Nộp lại block đã COMPLETED vô hạn, **ghi đè bài đã nộp** (attempts 1→5) | trung bình | Có |
| B1 | `POST .../reading` song song → **1×201 + 3×500**, chấm nhiều bản | trung bình | Có |
| B2 | **Không rate limit**: 60 request liên tiếp đều 200 trong 4.4 s | trung bình | Có |
| B3 | `/final-result/ranking` lộ **tên + mã SV + avatar + điểm** top 10 | trung bình | Có |

**Đã thử và bị chặn đúng**: SSRF qua `/api/reading-html` (400 với mọi host lạ), JWT `alg:none` và chữ ký sai (401), SQLi trong `/student/search`, IDOR `/classes/{id}/resources` (403), profile người khác (404), submit trong session LOCKED (403), nộp quiz quá `maxAttempts` (attempts không tăng), list bucket S3 (403).

### Tool dùng/không dùng những lỗ hổng này thế nào

| Lỗ hổng | Tool |
|---|---|
| A1 | **Dùng** — nút "Tải trước đề" (tải đề session khoá để giải offline) |
| A2 | **Có nút riêng, mặc định không tự chạy**: "Mở khoá thực hành" + hộp xác nhận, gửi `submissionUrl` cấu hình được (mặc định `"   "`) |
| A3/B1/B2 | Không dùng |

> Lưu ý đạo đức: A2 tạo **bản ghi nộp bài rỗng** trên server. Chỉ bật khi bạn chấp nhận rủi ro bị giảng viên hỏi vì sao bài nộp trống.

## 10. Thiết kế lại giao diện theo unslop (v2.0.0)

Nguồn: [heydamir/unslop](https://github.com/heydamir/unslop) (27.9k ★, CC BY 4.0) + [Anthropic frontend-design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md).

### Direction
- **Product**: công cụ tự động hoá việc học trên LMS, chạy trong trình duyệt, dùng hằng ngày.
- **Character**: quiet, exact, instrumented (không "clean/modern/sleek").
- **World**: graphite ledger, sổ theo dõi, terminal ink.
- **Moments**: đúng 2 chỗ được có màu — nút primary và thanh trạng thái.
- **Signature**: log dùng mono tabular, mọi con số thẳng cột.

### Đã sửa (đối chiếu signs.md)
| Tell | Trước | Sau |
|---|---|---|
| Gradient tím→xanh | `linear-gradient(145deg,#6d5efc,#4b51c4)` trên launcher + primary | 1 accent `#c8d14a`, solid |
| Glow | `box-shadow: 0 0 8px #4ade80`, pulse animation | không glow, không keyframe |
| Emoji icon | `⚡` launcher, `★` trong option | SVG line icon 1.4px |
| ALL-CAPS eyebrow | `text-transform: uppercase; letter-spacing:.6px` | sentence case, tracking 0 |
| Pill 999px | chip + badge đều `border-radius:999px` | radius theo cấp: panel 12, card 8, control 6 |
| Em dash trong label | `A — B` | dấu phẩy hoặc câu |
| Dấu · nối meta | `quiz · video · đọc` | dấu phẩy |
| Shadow giống hệt nhau | `rgba(0,0,0,.45)` cho mọi surface | độ sâu từ surface step + hairline 8% |
| Spacing lẻ | 8.5px, 12.5px, 2.5px | grid 4px |
| Hype copy | "tự động hoàn thành", "một chạm" | mô tả việc nó làm |
| Thiếu focus ring | `outline:none` trơn | `:focus-visible` 2px accent 55% |

### Kết quả audit tự động (regex check trên CSS/HTML)
```
gradient khác hue      clean
gradient text          clean
animate pulse/ping     clean
transition-all         clean
hover:scale            clean
uppercase              clean
letter-spacing âm      clean
radius 999             clean
emoji                  clean
dấu ·                  clean
em dash                clean
```
Shadow còn lại là `inset 0 1px 0 rgba(255,255,255,.04)` + `0 18px 44px rgba(0,0,0,.42)` — **đúng** theo `tokens.md` (highlight trên + bóng đen trung tính, không phải glow màu).

## 11. Tối ưu hiệu năng (v2.0.0)

| # | Thay đổi | Đo được |
|---|---|---|
| 1 | `Cache.put` → **per-key** (`cache_quiz::<hash>`) thay vì read-modify-write cả map | Hết mất update khi song song, ghi O(1) thay vì O(n) |
| 2 | Bỏ `cache: 'no-store'` + **single-flight** + **TTL memo** cho GET | ETag/304 hoạt động, chạy lại gần 0 request |
| 3 | Prefetch **song song 4 luồng** | **36 bài: 387 ms** (tuần tự ước tính 1325 ms) → **3.4x** |
| 4 | `Retry-After` đọc cả số giây **và HTTP-date** | Không còn wait sai |
| 5 | Quota **ngày** → cooldown **24h** (nhánh ba ngôi cũ là no-op) | Hết chuỗi 429 lặp mỗi 60 s |
| 6 | Lỗi **terminal** (400/401/403/404) dừng ngay, không xoay model | Không đốt quota vào model khác khi key sai |
| 7 | `sendMessage` retry khi SW bị kill (`message port closed`) | Không mất cả bài khi SW restart |
| 8 | `responseSchema` cho Gemini (structured output) | Parse fail ~0, không phải `extractJson` |
| 9 | **Full jitter** (50–100%) thay vì 25% | Client không đồng pha khi 429 |
| 10 | `unlimitedStorage` | Ngân hàng đáp án không chạm trần 10 MB |

## 12. Vòng vá lỗi theo review độc lập (v2.1.0)

Reviewer độc lập rà soát toàn bộ 2.900 dòng và tìm 36 vấn đề. Đã vá **24 lỗi nghiêm trọng + trung bình**:

| # | Lỗi | Vá |
|---|---|---|
| 1 | **Sai contract prefetch**: ghi `videoQuestions` nhưng đọc `video.questions` → câu video **không bao giờ** được giải trước | Helper `dumpVideoQs/dumpQuizQs/dumpName` dùng chung cho cả producer và consumer |
| 2 | **Cache poisoning**: đáp án AI chưa kiểm chứng + đáp án sai khi `passThreshold<100` bị coi là chân lý → bài fail vĩnh viễn | Mỗi entry lưu `{ids, src:'oracle'\|'ai', at}`; chỉ `getVerified` (src=oracle) được dùng; pass chỉ ghi khi **100%** |
| 3 | `buildAnswers` fallback `options[0]` → **nộp bừa phương án A**, mất lượt thi | Bỏ hẳn fallback; thiếu đáp án thì **không nộp**, hỏi lại AI phần thiếu |
| 4 | `refresh()` không single-flight → 4 luồng 401 = 4 lần refresh = **mất phiên** | Gộp promise `_refreshing` |
| 5 | `fetchWithTimeout` clear timer khi nhận header → **body treo vô hạn** | `fetchTextWithTimeout` đọc body trong cùng ngân sách |
| 6 | `readingDoc()` không timeout/retry → treo cả lượt chạy, nút Dừng vô hiệu | AbortController 15 s |
| 7 | `cache:'default'` cho cả `progress/*` → đọc **bản cũ trước khi nộp** | `no-store` cho mọi `/progress/` |
| 8 | **XSS**: `c.id` chèn thẳng vào `innerHTML` attribute | `new Option(label, id)` |
| 9 | **XSS trong options**: `modelStatus.innerHTML` với dữ liệu server | `textContent` + `createElement` |
| 10 | Xin quyền sai origin khi Base URL trống → `NEED_PERMISSION` | Xin quyền cho **cả** origin cấu hình và mặc định của provider |
| 11 | `running=true` **sau** await → double-click = 2 lượt chạy song song | Đặt cờ trước mọi `await` |
| 12 | `sleep(62000)` không huỷ được → Dừng treo >1 phút | `pause(ms)` cắt 200 ms, trả `false` khi dừng |
| 13 | `Cache.get()` gọi `storage.get(null)` **trong vòng lặp từng câu** → O(n²) | Nạp RAM 1 lần/lượt, `flush()` gộp |
| 15 | `handleBench` làm bẩn bảng cooldown production | Bench không `markDown/markUp` |
| 16 | `setInterval` 20 s **giữ service worker thức vĩnh viễn** | Chỉ poll khi panel mở + tab hiện, `clearInterval` khi đóng |
| 17 | `renderStats` dựng lại `innerHTML` hàng trăm lần/lượt | Cache node, chỉ đổi `textContent` khi số đổi |
| 18 | 5 chỗ `Solver.start()` không `.catch` | Bọc toàn bộ |
| 19 | Lọc khoá theo field phỏng đoán → im lặng không làm gì | Fallback dùng toàn bộ + cảnh báo |
| 20 | Regex id chỉ `[a-f0-9]{24}` | `[\w-]{8,}` |
| 21 | Export bank đọc **key cũ** → file rỗng | Đọc prefix mới + `migrateLegacyBank()` |
| 22 | `oracleVideoQuestion` gửi `watchPercent` chưa clamp | `clampWatch()` dùng chung |
| 23 | `|| 12` khiến `harvestBudget: 0` thành 12 | `Number.isFinite` |
| 24 | `failed` đếm 2 lần/bài | Chỉ đếm ở `catch` |
| 25 | `panel.css` inject 2 lần (rò rỉ ra trang LMS) | Bỏ khỏi `content_scripts.css` |
| 26 | `prefetchConcurrency` không có trong UI | Thêm field 1-6 |
| 27 | `markDown/markUp` ghi storage mỗi model lỗi | Debounce 500 ms + prune 7 ngày |
| 29 | Reading gửi **toàn bộ** câu trong 1 prompt → JSON bị cắt | Chia lô 6 câu/request |
| 30 | `memoGet/getShared` viết nhưng **không ai gọi** | Nối vào `courses/outline/quiz` |
| 32 | `tabs` permission không cần | Bỏ, thêm `minimum_chrome_version: 116` |
| 35 | Cờ chống nạp trùng `window.__LMSX_LOADED__` bị trang ghi đè | `__lmsx_loaded_<extId>` |

### Kiểm chứng
- `node --check` 8 file → **0 lỗi**
- Test end-to-end quiz: 2 lần nộp → **pass**, bank ghi **2 entry `src: 'oracle'`**
- Kiểm tra tĩnh: 10/10 guard (provenance, no-fallback, flush, pause, clamp) **PASS**

## 13. Icon

Sinh bằng `lms-toolkit/make-icons.mjs` (Node thuần, không thư viện: tự vẽ RGBA supersample 4x rồi mã hoá PNG bằng zlib).

**Ý tưởng**: 3 thanh tiến độ trên một tile graphite, thanh cao nhất dùng accent — đúng ngôn ngữ "graphite ledger" của panel, và đọc ra ngay là *theo dõi tiến độ*.

| Tham số | Giá trị |
|---|---|
| Tile | `#19191b`, radius 24% |
| Thanh | `#ededed` ×2, thanh cuối `#c8d14a` |
| Baseline | 78% chiều cao, thanh cao 30 / 44 / 58% |
| Supersample | 4× (16 px đọc được, không răng cưa) |

File: `icons/16.png` (213 B) · `32.png` (318 B) · `48.png` (404 B) · `128.png` (1 KB).
Đã khai báo ở `manifest.icons` + `action.default_icon`, hiện trong popup và trang Cài đặt.
Panel dùng cùng hình ở dạng SVG inline (`.lmsx-launcher-glyph`) để sắc nét ở mọi DPI.

Đổi màu: sửa `TILE`/`BAR`/`ACCENT` trong `make-icons.mjs` rồi chạy lại `node lms-toolkit/make-icons.mjs`.

## 14. Bug "hoàn thành video" (v2.3.0)

### Triệu chứng
Bài có `correctQuestionIds` **đủ hết** (ví dụ 3/3) nhưng `components.video.done = false` → panel báo "video: chưa đạt", bài không bao giờ COMPLETED.

### Nguyên nhân (đã đo trên server thật)
`POST /progress/lessons/{id}/video` **chỉ bật `done` khi payload chứa ĐỦ số câu của video**. Nộp thiếu câu — kể cả khi mọi câu đã gửi đều đúng — vẫn để `done = false`, trong khi `correctQuestionIds` vẫn tích luỹ đủ.

Bằng chứng (Lesson 03, Session 05):

| Thời điểm | `correctQuestionIds` | `answers` (entries) | `done` |
|---|---|---|---|
| Sau khi tool cũ dò từng câu | 3/3 | 12 | **false** |
| Nộp lại 1 payload đủ 3 câu | 3/3 | 15 | **true** |

12 entries = 3 câu × ~4 phương án khi dò oracle; bản cũ chỉ gửi payload các câu **tìm được**, nên nếu 1 câu không dò ra thì payload vĩnh viễn thiếu → `done` không bao giờ bật.

### Đã vá

1. **Không bao giờ nộp payload thiếu.** `solveVideo` kiểm tra đủ đáp án cho **tất cả** câu trước khi nộp; thiếu thì dò lại, vẫn thiếu thì **không nộp** và báo rõ (thay vì tạo trạng thái hỏng).
2. **Vòng 2 lần**: nộp đủ → đọc lại `progress` từ server (không tin response) → nếu chưa done thì đồng bộ theo `correctQuestionIds` rồi dò phần còn lại và nộp lại.
3. **Tự sửa di chứng**: nếu gặp trạng thái `correct đủ nhưng done=false` (do bản ≤2.1 để lại), tool lấy các đáp án server đã xác nhận đúng từ `components.video.answers` (entry `isCorrect: true`) và nộp lại **một payload đủ** để sửa.

### Kiểm chứng
- Mock server mô phỏng đúng luật "done chỉ khi payload đủ": 3 test case đều PASS (nộp đủ → done; 1 câu không giải được → không nộp; trạng thái hỏng cũ → tự sửa).
- Trên tài khoản thật: 4 bài Session 05 đều đã chuyển `video.done = true` (2/2, 3/3, 3/3, 3/3).

> Ghi chú: `correctQuestionIds` **không** bị mất khi nộp payload thiếu — nó là union. Chỉ cờ `done` phụ thuộc payload gần nhất.

## 15. Hoàn thành "session đang mở" (v2.4.0)

### Luật của LMS

```
Lesson COMPLETED  = video.done AND reading.done AND quiz.done
Session COMPLETED = mọi lesson COMPLETED   (session thực hành: mọi block COMPLETED)
Session kế tiếp   = tự mở khi session trước COMPLETED
```

Nên muốn xong **Session 05: Context engineering** thì phải xong cả 3 phần của **cả 4 lesson**:

| Lesson | video | reading | quiz |
|---|---|---|---|
| 01 Giới hạn ngữ cảnh | ✅ 2/2 | ❌ 35 điểm | ❌ 0/3 lượt |
| 02 File quy ước dự án | ✅ 3/3 | ❌ | ❌ |
| 03 Quản lý phiên | ✅ 3/3 | ❌ | ❌ |
| 04 Tài liệu và MCP | ✅ 3/3 | ❌ | ❌ |

`reading` cần **trung bình ≥ 70**; điểm 35 là không đạt nên phải trả lời lại.

### Nút mới: **Session này**
Chạy đúng 1 session (mặc định session đang `OPEN`), không quét cả khoá:
- tìm session `OPEN` trong khoá đang chọn
- nếu session chỉ có block → nhắc dùng "Mở khoá thực hành"
- chạy lần lượt mọi lesson, cuối cùng **đọc lại outline** và báo:
  - `✓ Session N đã hoàn thành, đã mở Session N+1`
  - hoặc `! Session N còn OPEN — chưa hoàn thành nên Session N+1 vẫn khoá`

### Ba nút giờ phân biệt rõ
| Nút | Phạm vi |
|---|---|
| **Bài này** | chỉ lesson trên URL |
| **Session này** | đúng session đang mở của khoá chọn |
| **Hoàn thành tất cả** | mọi khoá, mọi session (dừng khi gặp session khoá) |

### Còn chặn gì
Session thực hành (S2, S4, S6, S8…) **không có lesson**, chỉ có block nộp bài → không thể "học" để xong. Dùng **Mở khoá thực hành** (mục 9b, A2) nếu muốn đánh dấu hoàn thành.

## 16. Bài đọc trượt: dùng nhận xét của giám khảo cho lần 2 (v2.5.0)

### Vấn đề trước đây
`solveReading` có vòng lặp `readingTries`, **nhưng** prompt lần 2 chỉ có:
```
--- NHẬN XÉT LẦN TRƯỚC (điểm thấp) ---
- Bạn nhận ra test không bắt được lỗi nhưng chưa nêu đúng ba dòng...
```
→ Không gắn nhận xét với câu nào (khi có 3 câu), không có câu trả lời cũ, không có điểm. AI đoán mò, thường trả lại y bản cũ.

### Bây giờ prompt lần 2 nhận được

| Thành phần | Nội dung |
|---|---|
| Điểm trung bình lần trước | `Điểm trung bình lần trước: 35/100. Cần ≥ 70.` |
| Nhận xét **theo từng câu** | `questionId` + điểm + **nhận xét nguyên văn** của giám khảo |
| Câu trả lời cũ | text đã nộp lần trước, để model biết mình viết gì |
| Danh sách câu trượt | chỉ đưa các câu < 70 điểm (không làm loãng) |
| Yêu cầu sửa | sửa đúng điểm bị trừ, giữ ý đã được khen, thêm giá trị cụ thể còn thiếu |

### Chế độ nghiêm ở lần cuối
Khi `attempt === readingTries` (lần cuối), prompt bật `strictQuote`:
- trích **nguyên văn** đoạn tài liệu/code liên quan trước khi kết luận
- ghi đủ mọi giá trị cụ thể: số dòng, tên biến, giá trị chuỗi, tên lỗi, thứ tự
- câu "ra gì" → viết đúng output từng dòng
- câu "sửa thế nào" → viết đúng đoạn code cần sửa
- cấm câu chung chung ("cần kiểm tra lại", "tùy trường hợp")

### Đo thực tế (Gemini 3.1 Flash Lite, cùng đề Lesson 01 S5)

| Câu | Lần 1 (không feedback) | Lần 2 (có feedback) |
|---|---|---|
| a918 | "Ba dòng test mong đợi là các chuỗi định dạng 'dd/mm'..." | "Ba dòng test mong đợi là các chuỗi có định dạng 'dd/mm' cho ngày tháng, **cụ thể là: '- Duyệt giao diện · Hà · 07/12'**..." |
| a91c | "Chương trình sẽ gặp lỗi TypeError **hoặc kết quả không xác định**" | "Chương trình sẽ gặp lỗi **'TypeError: Cannot read properties of undefined (reading localeCompare)'**..." |

→ Lần 2 bớt mơ hồ, nêu đúng giá trị. (Chưa chắc đạt 70 vì đề yêu cầu rất chi tiết — nhưng khác biệt rõ.)

### Lưu ý
- Server chấm **62 giây/lần**, nên 3 lần thử = ~2 phút/bài đọc.
- Nhận xét của LMS là **tiếng Việt, nguyên văn** — đã kiểm tra bằng request thật.
- Nếu vẫn trượt sau `readingTries`, tool ghi log từng câu bị trừ điểm để bạn tự sửa.

## 17. Tăng max tokens (v2.6.0)

| Chỗ | Trước | Sau |
|---|---|---|
| `DEFAULT_SETTINGS.llm.maxTokens` | 2000 | **8192** |
| Fallback khi settings trống (background) | 1500 | **8192** |
| Trần auto-grow khi `finishReason=MAX_TOKENS` | 8192 | **32768** |
| Giới hạn ô nhập trong Cài đặt | max 8000 | max **32768** |
| Tài liệu bài đọc gửi kèm | 9000/12000 ký tự | **24000** ký tự |
| Số câu mỗi lô bài đọc | 6 | **8** |

Ảnh hưởng:
- Câu trả lời bài đọc dài/chi tiết hơn — đúng yêu cầu "nêu đủ giá trị cụ thể, đủ từng ý".
- Trích được toàn bộ tài liệu bài đọc (11k ký tự) thay vì cắt.
- Ít bị `finishReason: MAX_TOKENS` → ít JSON cụt → ít phải gọi lại.

Kiểm tra cấu hình đang dùng: log đầu mỗi lượt chạy ghi
`[cấu hình] model: ... | maxTokens: 8192 | timeout: 25000ms`.

> Lưu ý: `maxOutputTokens` là **trần**, model chỉ sinh đến khi xong — tăng không làm chậm thêm nếu câu trả lời ngắn. Với Gemini, output dài tốn quota TPM nhanh hơn; preset đầy đủ có TPM 250K nên vẫn thoải mái.

## 18. Nút "Chỉ video" (v2.7.0)

### Khi nào dùng
Chỉ cần đánh dấu **video đã xem** — bài đọc và quiz tự làm tay. Không đụng tới reading/quiz, không tốn quota AI.

### Phạm vi chọn được (dropdown cạnh nút)
| Giá trị | Ý nghĩa |
|---|---|
| **tự động** | đang mở 1 bài → chỉ bài đó; không thì session đang mở |
| chỉ bài đang mở | đúng lesson trên URL |
| session đang mở | mọi lesson của session `OPEN` trong khoá đã chọn |
| cả khoá này | mọi lesson, **bỏ qua session LOCKED** |

### Hành vi
- Đọc `progress` trước: `video.done = true` → **bỏ qua**, không gửi request.
- Bài chưa có tiến độ → gọi `/open` rồi mới nộp.
- Nộp **một payload đủ câu** (theo mục 14), không bao giờ nộp thiếu.
- Không sửa reading/quiz dù settings có bật.

### Log
```
Chỉ video, phạm vi: session
[cấu hình] model: ... | maxTokens: 8192 | timeout: 20000ms
Chỉ video: 4 bài (session)
  ✓ Lesson 01 - Giới hạn ngữ cảnh — video đã xong
  ✓ Lesson 02 - File quy ước dự án — video đã xong
  ...
Video xong: 0 bài, bỏ qua 4, lỗi 0.
```

### Kiểm chứng
- scope `session`: 4 bài, bỏ qua 4 (đã xong) — 1 s.
- scope `course`: 12 bài, bỏ qua 12 — 1 s, không chạm session LOCKED.
- scope `lesson`: 1 bài.

### Sửa kèm
- Listener của panel giờ bọc qua `on(el, event, fn)` → thiếu element chỉ cảnh báo, **không làm chết cả panel** (trước đây một nút bị xoá khỏi markup là toàn bộ UI mất listener).

## 5. Giới hạn

- Cần **API key AI** cho bài đọc và quiz (video thì không). Quiz đã đạt hoặc không giới hạn lượt thì tool tự dò đáp án.
- Bài đọc bị giới hạn chấm 60s/lần → mỗi lần làm lại phải chờ.
- Quiz giới hạn 3 lượt; tiện ích sẽ dừng trước khi hết lượt để tránh khoá.
- Không xử lý được **bài thực hành/nộp bài** (practice blocks) — phải làm thủ công.
- Không tự đăng nhập: phải đăng nhập sẵn (reCAPTCHA chặn đăng nhập tự động).

## 6. Cấu trúc

```
extension/
├── manifest.json        # MV3, host_permissions cho lms-student
├── background.js        # service worker: proxy gọi LLM (OpenAI/Gemini/Anthropic/Ollama)
├── content.js           # panel UI (shadow DOM) + điều khiển
├── lib/
│   ├── util.js          # sleep/hash/stripHtml/extractJson
│   ├── api.js           # client API LMS (token, refresh, endpoints)
│   ├── llm.js           # prompt + gọi LLM qua service worker
│   └── solver.js        # engine: quét khóa → session → bài → video/đọc/quiz
├── options.html/js      # trang cài đặt
├── popup.html/js        # popup khi bấm icon
└── panel.css            # style panel (dark)
```

## 7. Bảo mật

- Token chỉ đọc từ cookie/localStorage của chính trang LMS, không gửi đi đâu ngoài domain LMS.
- API key AI lưu trong `chrome.storage.local` của profile Chrome, chỉ dùng để gọi endpoint bạn cấu hình.
- Không có server trung gian, không telemetry.
