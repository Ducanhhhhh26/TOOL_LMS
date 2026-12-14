document.addEventListener('DOMContentLoaded', async () => {
  const status = document.getElementById('status');
  const got = await chrome.storage.local.get(['settings']);
  const s = got.settings || {};
  const llm = s.llm || {};
  const provider = llm.provider || 'gemini';
  const modelCount = (Array.isArray(llm.models) && llm.models.length) || (llm.model ? 1 : 0);
  const hasKey = provider === 'ollama' ? !!(llm.baseUrl && modelCount) : !!(llm.apiKey && modelCount);
  const first = (Array.isArray(llm.models) && llm.models[0]) || llm.model || '';
  status.innerHTML = hasKey
    ? '<span class="ok">' + provider + ' / ' + modelCount + ' model</span><br/>Ưu tiên ' + (first || 'chưa đặt') + '<br/>Đã sẵn sàng cho video, bài đọc và quiz.'
    : '<span class="err">Chưa nhập API key (' + provider + ')</span><br/>Video vẫn chạy được; bài đọc và quiz cần API key.<br/>Mặc định đã điền sẵn danh sách model Gemini.';

  document.getElementById('openOptions').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
    window.close();
  });

  document.getElementById('openLms').addEventListener('click', async () => {
    const tabs = await chrome.tabs.query({ url: 'https://lms-student.rikkei.edu.vn/*' });
    if (tabs.length) {
      await chrome.tabs.update(tabs[0].id, { active: true });
      await chrome.windows.update(tabs[0].windowId, { focused: true });
    } else {
      await chrome.tabs.create({ url: 'https://lms-student.rikkei.edu.vn/' });
    }
    window.close();
  });
});
