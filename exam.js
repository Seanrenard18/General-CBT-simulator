const ExamState = {
  identifier: "",
  sessionToken: "",
  fullName: "",
  studentClass: "",
  activeExam: null,
  questions: [],
  answers: {},
  currentIndex: 0,
  timeRemaining: 0,
  timerHandle: null,
  heartbeatHandle: null,
  isSubmitted: false,
  syncingAll: false,
};

function getLocalAnswerKey() {
  return `cbt_local_answers_${ExamState.identifier}`;
}

function showMessage(text, type = "success", duration = 3000) {
  const box = document.getElementById("messageBox");
  if (!box) return;

  box.textContent = text;
  box.className = `message ${type}`;
  box.classList.remove("hidden");

  if (duration > 0) {
    setTimeout(() => {
      box.classList.add("hidden");
    }, duration);
  }
}

function setConnectionWarning(visible) {
  const warning = document.getElementById("connectionWarning");
  if (!warning) return;
  if (visible) {
    warning.classList.remove("hidden");
  } else {
    warning.classList.add("hidden");
  }
}

function saveAnswersLocally() {
  if (!ExamState.identifier) return;
  localStorage.setItem(getLocalAnswerKey(), JSON.stringify(ExamState.answers));
}

function loadLocalAnswers() {
  if (!ExamState.identifier) return {};
  try {
    return JSON.parse(localStorage.getItem(getLocalAnswerKey()) || "{}");
  } catch (error) {
    return {};
  }
}

function updateBranding() {
  if (!ExamState.activeExam) return;

  const title =
    ExamState.activeExam.courseTitle || "General CBT Test Simulator";
  const code = ExamState.activeExam.courseCode
    ? ` (${ExamState.activeExam.courseCode})`
    : "";
  const studentClass =
    ExamState.activeExam.department || ExamState.studentClass;

  document.title = "General CBT Test Simulator";
  document.getElementById("examHeaderTitle").textContent = `${title}${code}`;
  document.getElementById("examHeaderDept").textContent = studentClass;
}

function formatTimer(seconds) {
  return CBT.formatTime(seconds);
}

function renderTimer() {
  const timer = document.getElementById("timer");
  if (timer) {
    timer.textContent = formatTimer(ExamState.timeRemaining);
  }
}

function getCurrentQuestion() {
  return ExamState.questions[ExamState.currentIndex] || null;
}

function renderQuestion() {
  const question = getCurrentQuestion();
  if (!question) return;

  const questionNumber = document.getElementById("questionNumber");
  const progressFill = document.getElementById("progressFill");
  const questionContent = document.getElementById("question-content");

  questionNumber.textContent = `Question ${ExamState.currentIndex + 1} of ${ExamState.questions.length}`;
  const progress =
    ((ExamState.currentIndex + 1) / ExamState.questions.length) * 100;
  progressFill.style.width = `${progress}%`;

  questionContent.innerHTML = "";

  const heading = document.createElement("h3");
  if (/<img/i.test(question.question || "")) {
    heading.innerHTML = question.question;
  } else {
    heading.textContent = question.question || "";
  }
  questionContent.appendChild(heading);

  if (question.image) {
    const img = document.createElement("img");
    img.src = question.image;
    img.alt = "Question diagram";
    img.className = "question-image";
    img.loading = "lazy";
    questionContent.appendChild(img);
  }

  const optionsContainer = document.createElement("div");
  optionsContainer.className = "options-container";

  const options = question.options || {};
  Object.keys(options)
    .sort()
    .forEach((optionKey) => {
      const optionWrapper = document.createElement("div");
      optionWrapper.className = "option";

      const input = document.createElement("input");
      input.type = "radio";
      input.className = "option-input";
      input.name = `question-${question.id}`;
      input.id = `question-${question.id}-${optionKey}`;
      input.value = optionKey;

      const selected = ExamState.answers[String(question.id)] || "";
      if (selected === optionKey) {
        input.checked = true;
      }

      input.addEventListener("change", () => {
        if (!input.checked) return;
        handleAnswerChange(question.id, optionKey);
      });

      const label = document.createElement("label");
      label.className = "option-label";
      label.htmlFor = input.id;
      label.textContent = `${optionKey}. ${options[optionKey]}`;

      optionWrapper.appendChild(input);
      optionWrapper.appendChild(label);
      optionsContainer.appendChild(optionWrapper);
    });

  questionContent.appendChild(optionsContainer);

  const prevBtn = document.getElementById("prevBtn");
  const nextBtn = document.getElementById("nextBtn");
  prevBtn.disabled = ExamState.currentIndex <= 0;
  nextBtn.disabled = ExamState.currentIndex >= ExamState.questions.length - 1;
}

function renderQuestionGrid() {
  const grid = document.getElementById("questionGrid");
  if (!grid) return;

  grid.innerHTML = "";

  ExamState.questions.forEach((question, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "question-btn";
    button.textContent = String(index + 1);

    if (ExamState.currentIndex === index) {
      button.classList.add("active");
    }

    if (ExamState.answers[String(question.id)]) {
      button.classList.add("answered");
    }

    button.addEventListener("click", () => {
      ExamState.currentIndex = index;
      renderQuestion();
      renderQuestionGrid();
    });

    grid.appendChild(button);
  });
}

async function syncAnswerToServer(questionId, selectedOption) {
  await CBT.apiCall("/sync-answer", "POST", {
    identifier: ExamState.identifier,
    sessionToken: ExamState.sessionToken,
    questionId,
    selectedOption,
  });
}

async function handleAnswerChange(questionId, selectedOption) {
  ExamState.answers[String(questionId)] = selectedOption;
  saveAnswersLocally();
  renderQuestionGrid();

  try {
    await syncAnswerToServer(questionId, selectedOption);
    setConnectionWarning(false);
  } catch (error) {
    setConnectionWarning(true);
  }
}

async function syncAllLocalAnswers() {
  if (ExamState.syncingAll) return;
  ExamState.syncingAll = true;

  try {
    const entries = Object.entries(ExamState.answers);
    for (const [questionId, selectedOption] of entries) {
      await syncAnswerToServer(questionId, selectedOption);
    }
    setConnectionWarning(false);
  } catch (error) {
    setConnectionWarning(true);
  } finally {
    ExamState.syncingAll = false;
  }
}

function startTimer() {
  renderTimer();
  if (ExamState.timerHandle) {
    clearInterval(ExamState.timerHandle);
  }

  ExamState.timerHandle = setInterval(async () => {
    if (ExamState.isSubmitted) return;

    ExamState.timeRemaining = Math.max(0, ExamState.timeRemaining - 1);
    sessionStorage.setItem(
      "cbt_time_remaining",
      String(ExamState.timeRemaining),
    );
    renderTimer();

    if (ExamState.timeRemaining <= 0) {
      clearInterval(ExamState.timerHandle);
      await submitExam();
    }
  }, 1000);
}

function startHeartbeat() {
  if (ExamState.heartbeatHandle) {
    clearInterval(ExamState.heartbeatHandle);
  }

  ExamState.heartbeatHandle = setInterval(async () => {
    if (ExamState.isSubmitted) return;

    try {
      await CBT.apiCall("/ping", "POST", {
        identifier: ExamState.identifier,
        sessionToken: ExamState.sessionToken,
      });
      setConnectionWarning(false);
      await syncAllLocalAnswers();
    } catch (error) {
      setConnectionWarning(true);
    }
  }, 30000);
}

async function submitExam() {
  if (ExamState.isSubmitted) return;
  ExamState.isSubmitted = true;

  const submitBtn = document.getElementById("submitBtn");
  submitBtn.disabled = true;

  try {
    await syncAllLocalAnswers();
    await CBT.apiCall("/exam/submit", "POST", {
      identifier: ExamState.identifier,
      sessionToken: ExamState.sessionToken,
      answers: ExamState.answers,
    });

    localStorage.removeItem(getLocalAnswerKey());
    showFinalScreen();
  } catch (error) {
    ExamState.isSubmitted = false;
    submitBtn.disabled = false;
    showMessage(error.message || "Submission failed.", "error", 0);
  }
}

function showFinalScreen() {
  if (ExamState.timerHandle) clearInterval(ExamState.timerHandle);
  if (ExamState.heartbeatHandle) clearInterval(ExamState.heartbeatHandle);

  const title =
    ExamState.activeExam?.courseTitle || "General CBT Test Simulator";
  const code = ExamState.activeExam?.courseCode
    ? ` (${ExamState.activeExam.courseCode})`
    : "";

  const app = document.getElementById("exam-app");
  app.innerHTML = `
    <div class="test-header">
      <div class="test-title">
        <h2>${title}${code}</h2>
        <p>Submission Complete</p>
      </div>
      <div class="timer-container">
        <div class="timer">00:00</div>
      </div>
    </div>
    <div class="test-container" style="display:flex;align-items:center;justify-content:center;min-height:420px;">
      <div style="text-align:center;padding:20px;">
        <h2 style="margin-bottom:12px;color:#16a34a;">Test Submitted Successfully</h2>
        <p style="margin-bottom:18px;color:#334155;">Your answers were saved and submitted.</p>
        <button id="returnBtn" class="btn btn-primary" type="button" style="max-width:260px;">
          Return to Login
        </button>
      </div>
    </div>
  `;

  const returnBtn = document.getElementById("returnBtn");
  returnBtn.addEventListener("click", () => {
    sessionStorage.clear();
    window.location.href = "index.html";
  });
}

async function loadSessionState() {
  const identifier = localStorage.getItem("cbt_identifier") || "";
  const sessionToken = localStorage.getItem("cbt_session_token") || "";
  const fullName = localStorage.getItem("cbt_full_name") || "";
  const studentClass = localStorage.getItem("cbt_class") || "";

  if (!identifier || !sessionToken) {
    window.location.href = "index.html";
    return null;
  }

  ExamState.identifier = identifier;
  ExamState.sessionToken = sessionToken;
  ExamState.fullName = fullName;
  ExamState.studentClass = studentClass;

  const payload = await CBT.apiCall(
    `/exam/session-state?identifier=${encodeURIComponent(identifier)}&sessionToken=${encodeURIComponent(sessionToken)}`,
  );

  ExamState.activeExam = payload.activeExam;
  ExamState.questions = payload.questions || [];
  ExamState.timeRemaining = Number(payload.timeRemaining || 0);

  const serverAnswers = payload.lastSavedAnswers || {};
  const localAnswers = loadLocalAnswers();
  ExamState.answers = { ...serverAnswers, ...localAnswers };
  saveAnswersLocally();

  sessionStorage.setItem(
    "cbt_active_exam",
    JSON.stringify(payload.activeExam || {}),
  );
  sessionStorage.setItem(
    "cbt_saved_answers",
    JSON.stringify(ExamState.answers || {}),
  );
  sessionStorage.setItem(
    "cbt_time_remaining",
    String(ExamState.timeRemaining || 0),
  );

  return payload;
}

function attachEventListeners() {
  const prevBtn = document.getElementById("prevBtn");
  const nextBtn = document.getElementById("nextBtn");
  const submitBtn = document.getElementById("submitBtn");

  prevBtn.addEventListener("click", () => {
    if (ExamState.currentIndex <= 0) return;
    ExamState.currentIndex -= 1;
    renderQuestion();
    renderQuestionGrid();
  });

  nextBtn.addEventListener("click", () => {
    if (ExamState.currentIndex >= ExamState.questions.length - 1) return;
    ExamState.currentIndex += 1;
    renderQuestion();
    renderQuestionGrid();
  });

  submitBtn.addEventListener("click", async () => {
    await submitExam();
  });
}

async function initializeExam() {
  try {
    const payload = await loadSessionState();
    if (!payload) return;

    if (
      !Array.isArray(ExamState.questions) ||
      ExamState.questions.length === 0
    ) {
      showMessage("No questions available for this test.", "error", 0);
      return;
    }

    updateBranding();
    attachEventListeners();
    renderQuestion();
    renderQuestionGrid();
    renderTimer();
    startTimer();
    startHeartbeat();
    await syncAllLocalAnswers();
  } catch (error) {
    showMessage(error.message || "Failed to load test session.", "error", 0);
    setTimeout(() => {
      window.location.href = "index.html";
    }, 3000);
  }
}

document.addEventListener("DOMContentLoaded", initializeExam);
