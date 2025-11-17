// Extracts visible text from the page and responds to messages

function getVisibleText() {
  const walker = document.createTreeWalker(
    document.body,
    NodeFilter.SHOW_TEXT,
    {
      acceptNode(node) {
        if (!node.parentElement) return NodeFilter.FILTER_REJECT;
        const style = window.getComputedStyle(node.parentElement);
        if (style && (style.visibility === "hidden" || style.display === "none")) {
          return NodeFilter.FILTER_REJECT;
        }
        const text = node.textContent.trim();
        if (!text) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    }
  );

  const parts = [];
  let node;
  while ((node = walker.nextNode())) {
    parts.push(node.textContent.trim());
  }
  return parts.join(" ");
}

function getPageText() {
  let text = "";
  try {
    text = getVisibleText();
  } catch (e) {
    // ignore and fall back below
  }

  if (!text || !text.trim()) {
    const fromBody = document.body && document.body.innerText;
    const fromDoc = document.documentElement && document.documentElement.innerText;
    text = fromBody || fromDoc || "";
  }

  return text.replace(/\s+/g, " ").trim().slice(0, 8000);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === "GET_PAGE_CONTENT") {
    try {
      const text = getPageText();
      sendResponse({ ok: true, text });
    } catch (error) {
      console.error("Error extracting page content:", error);
      sendResponse({ ok: false, error: error.message || String(error) });
    }
    return true;
  }
});
