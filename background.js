// Service worker: orchestrates quiz generation

const STORAGE_KEYS = {
  apiKey: "quizgen_gemini_api_key",
  model: "quizgen_gemini_model"
};

// Key for persisting the last generation result so popups can restore it
const RESULT_KEY = "quizgen_last_result";

// Default to a widely available free-tier text model
const DEFAULT_MODEL = "gemini-2.5-flash";

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return;

  if (message.type === "GENERATE_QUIZ") {
    const { difficulty = "medium", questionCount = 5 } = message;

    // Mark request as pending so the popup can reflect this even if it closes.
    try {
      chrome.storage.local.set({
        [RESULT_KEY]: {
          status: "pending",
          startedAt: Date.now(),
          difficulty,
          questionCount,
          quiz: null,
          prompt: null,
          error: null
        }
      });
    } catch (e) {
      // ignore storage failures
    }

    handleGenerateQuiz(message)
      .then((result) => {
        try {
          chrome.storage.local.set({
            [RESULT_KEY]: {
              status: "success",
              completedAt: Date.now(),
              difficulty,
              questionCount,
              quiz: result.quiz,
              prompt: result.prompt,
              error: null
            }
          });
        } catch (e) {
          // ignore storage failures
        }
        sendResponse({ ok: true, ...result });
      })
      .catch((error) => {
        console.error("Error generating quiz:", error);
        try {
          chrome.storage.local.set({
            [RESULT_KEY]: {
              status: "error",
              completedAt: Date.now(),
              difficulty,
              questionCount,
              quiz: null,
              prompt: null,
              error: error.message || String(error)
            }
          });
        } catch (e) {
          // ignore storage failures
        }
        sendResponse({ ok: false, error: error.message || String(error) });
      });
    return true;
  }
});

async function handleGenerateQuiz(message) {
  const { difficulty = "medium", questionCount = 5 } = message;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) {
    throw new Error("No active tab found.");
  }

  const url = tab.url || "";
  if (!/^https?:/i.test(url)) {
    throw new Error(
      "Quiz Generator can only analyze regular web pages (http/https). Open an article or site and try again."
    );
  }
  const title = tab.title || "";

  const [{ result: pageContent }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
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

      return getPageText();
    }
  });

  const { apiKey, model } = await getSettings();
  if (!apiKey) {
    throw new Error("API key not set. Open the extension options to configure your Gemini API key.");
  }

  const { quiz, prompt } = await callGeminiForQuiz({
    apiKey,
    model: model || DEFAULT_MODEL,
    pageContent,
    pageTitle: title,
    pageUrl: url,
    difficulty,
    questionCount
  });

  return { quiz, prompt };
}

async function getSettings() {
  const data = await chrome.storage.sync.get({
    [STORAGE_KEYS.apiKey]: "",
    [STORAGE_KEYS.model]: ""
  });
  const storedModelRaw = data[STORAGE_KEYS.model];
  let model = typeof storedModelRaw === "string" ? storedModelRaw.trim() : "";

  // Fallback to a known-free model if unset or using unsupported names
  if (
    !model ||
    model === "gpt-4.1-mini" ||
    (typeof model === "string" && model.startsWith("gemini-1.5"))
  ) {
    model = DEFAULT_MODEL;
  }

  return {
    apiKey: data[STORAGE_KEYS.apiKey],
    model
  };
}

async function callGeminiForQuiz({
  apiKey,
  model,
  pageContent,
  pageTitle,
  pageUrl,
  difficulty,
  questionCount
}) {
  const prompt = `
You are an expert tutor and quiz generator. Based on the page content and metadata, create a focused, practical quiz.

Page title (may be empty):
"${pageTitle || ""}"

Page URL (may be empty):
"${pageUrl || ""}"

Page content:
"""${pageContent}"""

Your goals:
1. Infer the main subject and subtopic of the page (for example, "Calculus I – Introduction to Derivatives" or "JavaScript Array Methods").
2. Ask ${questionCount} ${difficulty}-difficulty multiple-choice questions that are:
   - Context-specific (use the actual concepts, terminology, formulas, theorems, or code snippets from the page).
   - Practical and applied (whenever possible, ask "how to use" or "compute this" type questions, not just definitions).
   - Precise and unambiguous.
3. For math topics, include at least one question where the learner must compute or interpret something concrete (for example, a derivative based on functions discussed in the text).
4. For programming or API documentation, include at least one question about what a code snippet does or how to fix or improve it.

Produce a quiz in this JSON structure:
{
  "title": "string (short, course or topic name)",
  "questions": [
    {
      "question": "string",
      "options": ["A", "B", "C", "D"],
      "answer": "A",
      "explanation": "string (brief reasoning)"
    }
  ]
}

If the page content is too vague to generate good options, you may include open-ended questions but keep the same structure (use an empty options array [] for those).

Respond with ONLY the JSON object above.
Do not include backticks, markdown, or any explanatory text.
`.trim();
  // Use v1beta endpoint, which supports gemini-pro broadly on free tier
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [{ text: prompt }]
        }
      ],
      generationConfig: {
        temperature: 0.7
      }
    })
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Gemini API error: ${response.status} ${text}`);
  }

  const data = await response.json();
  let textParts =
    data.candidates?.[0]?.content?.parts
      ?.map((p) => (typeof p.text === "string" ? p.text : ""))
      .join("\n")
      .trim() || "";

  if (!textParts) {
    throw new Error("No content returned from Gemini.");
  }

  try {
    let raw = textParts.trim();

    // If wrapped in ```json ... ``` or ``` ... ```, extract inner block
    const fencedMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fencedMatch && fencedMatch[1]) {
      raw = fencedMatch[1].trim();
    }

    // If there is surrounding prose, try to isolate the main JSON object
    if (raw.trim()[0] !== "{" || raw.trim().slice(-1) !== "}") {
      const start = raw.indexOf("{");
      const end = raw.lastIndexOf("}");
      if (start !== -1 && end !== -1 && end > start) {
        raw = raw.slice(start, end + 1);
      }
    }

    const parsed = JSON.parse(raw);
    return { quiz: parsed, prompt };
  } catch (error) {
    return {
      quiz: {
        title: "Quiz",
        questions: [
          {
            question: textParts,
            options: [],
            answer: "",
            explanation: ""
          }
        ]
      },
      prompt
    };
  }
}
