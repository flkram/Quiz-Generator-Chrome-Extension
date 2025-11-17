const statusEl = document.getElementById("status");
const quizEl = document.getElementById("quiz");
const difficultyEl = document.getElementById("difficulty");
const questionCountEl = document.getElementById("questionCount");
const generateBtn = document.getElementById("generateBtn");
const checkBtn = document.getElementById("checkBtn");
const optionsBtn = document.getElementById("optionsBtn");

const STORAGE_KEY_STATE = "quizgen_popup_state";

let currentQuiz = null;

function setStatus(text) {
  statusEl.textContent = text || "";
}

function saveState(state) {
  try {
    chrome.storage.local.set({ [STORAGE_KEY_STATE]: state });
  } catch (e) {
    // ignore storage errors in popup
  }
}

function restoreState() {
  try {
    chrome.storage.local.get([STORAGE_KEY_STATE, "quizgen_last_result"], (data) => {
      const state = data && data[STORAGE_KEY_STATE];
      const lastResult = data && data.quizgen_last_result;

      if (state) {
        if (state.difficulty && difficultyEl) {
          difficultyEl.value = state.difficulty;
        }
        if (state.questionCount && questionCountEl) {
          questionCountEl.value = String(state.questionCount);
        }
      }

      if (lastResult) {
        const { status, quiz, error } = lastResult;

        if (status === "pending") {
          setStatus("Generating quiz...");
          if (quiz) {
            renderQuiz(quiz);
          }
          return;
        }

        if (status === "success") {
          // Prefer a score status from prior check, otherwise show nothing.
          let uiStatus = "";
          if (state && typeof state.status === "string" && state.status.toLowerCase().startsWith("score")) {
            uiStatus = state.status;
          }
          setStatus(uiStatus);
          if (quiz) {
            renderQuiz(quiz);
          }
          return;
        }

        if (status === "error") {
          setStatus(error ? `Error: ${error}` : "Error generating quiz.");
          if (quiz) {
            renderQuiz(quiz);
          }
          return;
        }
      }

      // Fallback to old popup state if no lastResult is available
      if (state) {
        if (typeof state.status === "string") {
          setStatus(state.status);
        }
        if (state.quiz) {
          renderQuiz(state.quiz);
        }
      }
    });
  } catch (e) {
    // ignore
  }
}

function renderQuiz(quiz) {
  quizEl.innerHTML = "";
  if (!quiz) return;

  currentQuiz = quiz;
  if (checkBtn) {
    checkBtn.disabled = !Array.isArray(quiz.questions) || quiz.questions.length === 0;
  }

  const title = document.createElement("h2");
  title.textContent = quiz.title || "Quiz";
  title.style.fontSize = "15px";
  title.style.margin = "8px 0";
  quizEl.appendChild(title);

  if (!Array.isArray(quiz.questions) || quiz.questions.length === 0) {
    const p = document.createElement("p");
    p.textContent = "No questions generated.";
    quizEl.appendChild(p);
    return;
  }

  quiz.questions.forEach((q, index) => {
    const container = document.createElement("div");
    container.className = "question";

    const qTitle = document.createElement("div");
    qTitle.className = "question-title";
    qTitle.textContent = `${index + 1}. ${q.question || ""}`;
    container.appendChild(qTitle);

    if (Array.isArray(q.options) && q.options.length > 0) {
      const ul = document.createElement("ul");
      ul.className = "options";
      q.options.forEach((opt, i) => {
        const li = document.createElement("li");
        const letter = String.fromCharCode(65 + i);
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "radio";
        input.name = `q-${index}`;
        input.value = letter;
        label.appendChild(input);
        label.appendChild(document.createTextNode(` ${letter}. ${opt}`));
        li.appendChild(label);
        ul.appendChild(li);
      });
      container.appendChild(ul);
    }

    if (q.answer) {
      const answer = document.createElement("div");
      answer.className = "answer";
      answer.textContent = `Answer: ${q.answer}`;
      answer.style.display = "none";
      container.appendChild(answer);
    }

    if (q.explanation) {
      const explanation = document.createElement("div");
      explanation.className = "explanation";
      explanation.textContent = q.explanation;
      explanation.style.display = "none";
      container.appendChild(explanation);
    }

    quizEl.appendChild(container);
  });
}

generateBtn.addEventListener("click", () => {
  setStatus("Generating quiz...");
  quizEl.innerHTML = "";
  currentQuiz = null;
  if (checkBtn) {
    checkBtn.disabled = true;
  }
  const difficulty = difficultyEl.value;
  const questionCount = parseInt(questionCountEl.value, 10) || 5;

  saveState({
    status: "Generating quiz...",
    quiz: null,
    difficulty,
    questionCount
  });

  chrome.runtime.sendMessage(
    {
      type: "GENERATE_QUIZ",
      difficulty,
      questionCount
    },
    (response) => {
      if (chrome.runtime.lastError) {
        setStatus(`Error: ${chrome.runtime.lastError.message}`);
        saveState({
          status: statusEl.textContent,
          quiz: null,
          difficulty,
          questionCount
        });
        return;
      }
      if (!response || !response.ok) {
        setStatus(
          response && response.error
            ? `Error: ${response.error}`
            : "Unknown error generating quiz."
        );
        saveState({
          status: statusEl.textContent,
          quiz: null,
          difficulty,
          questionCount
        });
        return;
      }

      setStatus("");
      renderQuiz(response.quiz);

       saveState({
         status: "",
         quiz: response.quiz,
         difficulty,
         questionCount
       });
    }
  );
});

if (optionsBtn) {
  optionsBtn.addEventListener("click", () => {
    try {
      chrome.runtime.openOptionsPage();
    } catch (e) {
      console.error("Failed to open options page", e);
    }
  });
}

if (checkBtn) {
  checkBtn.addEventListener("click", () => {
    if (!currentQuiz || !Array.isArray(currentQuiz.questions)) {
      return;
    }

    const questionEls = quizEl.querySelectorAll(".question");
    let correctCount = 0;
    let totalCount = currentQuiz.questions.length;

    currentQuiz.questions.forEach((q, index) => {
      const container = questionEls[index];
      if (!container) return;

      container.classList.remove("correct", "incorrect");

      const radios = container.querySelectorAll(`input[name="q-${index}"]`);
      if (!radios.length || !q.answer) {
        return;
      }

      let selected = null;
      radios.forEach((r) => {
        if (r.checked) selected = r;
      });

      const correctLetter = String(q.answer).trim().toUpperCase();

      if (selected) {
        const chosen = String(selected.value).trim().toUpperCase();
        if (chosen === correctLetter) {
          container.classList.add("correct");
          correctCount += 1;
        } else {
          container.classList.add("incorrect");
        }
      } else {
        container.classList.add("incorrect");
      }

      const answerEl = container.querySelector(".answer");
      const explanationEl = container.querySelector(".explanation");
      if (answerEl) {
        answerEl.style.display = "block";
      }
      if (explanationEl) {
        explanationEl.style.display = "block";
      }
    });

    setStatus(`Score: ${correctCount} / ${totalCount}`);

    saveState({
      status: statusEl.textContent,
      quiz: currentQuiz,
      difficulty: difficultyEl.value,
      questionCount: parseInt(questionCountEl.value, 10) || 5
    });
  });
}

restoreState();
