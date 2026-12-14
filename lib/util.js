/* Rikkei LMS Auto Study - shared helpers */
(function () {
  const U = {};

  U.sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Full jitter: 50–100% của ms để các client không đồng pha khi bị 429
  U.jitter = (ms) => Math.floor(ms * (0.5 + Math.random() * 0.5));

  // tiny deterministic hash used as a cache key
  U.hash = (str) => {
    let h = 5381;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h) ^ s.charCodeAt(i);
    return (h >>> 0).toString(36) + "_" + s.length.toString(36);
  };

  U.stripHtml = (html) => {
    if (!html) return "";
    const d = document.createElement("div");
    d.innerHTML = String(html)
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n")
      .replace(/<\/li>/gi, "\n")
      .replace(/<pre[^>]*>/gi, "\n\n")
      .replace(/<\/pre>/gi, "\n\n");
    const text = d.innerText || d.textContent || "";
    return text.replace(/\u00a0/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  };

  U.clip = (text, max) => {
    const s = String(text || "");
    return s.length > max ? s.slice(0, max) + "\n...[luoc bot]" : s;
  };

  U.extractJson = (text) => {
    if (!text) return null;
    const s = String(text).trim().replace(/^\uFEFF/, "");
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fence ? fence[1] : s;
    try { return JSON.parse(candidate); } catch (e) {}
    const first = candidate.indexOf("{");
    const last = candidate.lastIndexOf("}");
    if (first !== -1 && last > first) {
      try { return JSON.parse(candidate.slice(first, last + 1)); } catch (e) {}
    }
    const a1 = candidate.indexOf("[");
    const a2 = candidate.lastIndexOf("]");
    if (a1 !== -1 && a2 > a1) {
      try { return JSON.parse(candidate.slice(a1, a2 + 1)); } catch (e) {}
    }
    return null;
  };

  U.letter = (i) => String.fromCharCode(65 + i);

  window.LmsUtil = U;
})();
