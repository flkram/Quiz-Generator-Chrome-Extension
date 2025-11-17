const STORAGE_KEYS = {
  apiKey: "quizgen_gemini_api_key",
  model: "quizgen_gemini_model"
};

const apiKeyInput = document.getElementById("apiKey");
const modelInput = document.getElementById("model");
const saveBtn = document.getElementById("saveBtn");
const statusEl = document.getElementById("status");

function setStatus(text) {
  statusEl.textContent = text || "";
}

async function loadSettings() {
  const data = await chrome.storage.sync.get({
    [STORAGE_KEYS.apiKey]: "",
    [STORAGE_KEYS.model]: "gemini-pro"
  });
  apiKeyInput.value = data[STORAGE_KEYS.apiKey] || "";
  modelInput.value = data[STORAGE_KEYS.model] || "";
}

saveBtn.addEventListener("click", async () => {
  const apiKey = apiKeyInput.value.trim();
  const model = modelInput.value.trim() || "gemini-pro";

  if (!apiKey) {
    setStatus("Please enter an API key.");
    return;
  }

  await chrome.storage.sync.set({
    [STORAGE_KEYS.apiKey]: apiKey,
    [STORAGE_KEYS.model]: model
  });

  setStatus("Saved! You can now use the popup to generate quizzes.");
});

loadSettings().catch((error) => {
  console.error("Error loading settings:", error);
  setStatus("Failed to load settings.");
});
