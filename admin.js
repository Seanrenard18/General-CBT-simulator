const AdminState = {
  selectedFile: null,
};

function showAdminMessage(elementId, text, type = "success") {
  const element = document.getElementById(elementId);
  if (!element) return;
  element.textContent = text;
  element.className = `message ${type}`;
  element.classList.remove("hidden");
}

function clearAdminMessage(elementId) {
  const element = document.getElementById(elementId);
  if (!element) return;
  element.classList.add("hidden");
  element.textContent = "";
}

function basename(value) {
  return value.replace(/\\/g, "/").split("/").pop();
}

function updateFileSummary(text) {
  const summary = document.getElementById("fileSummary");
  summary.innerHTML = `<p><strong>Selected file:</strong> ${text}</p>`;
}

async function parseZipBundle(zipFile) {
  if (typeof JSZip === "undefined") {
    throw new Error("ZIP parser failed to load. Refresh and try again.");
  }

  const zip = await JSZip.loadAsync(zipFile);
  let questionEntry = null;
  const imageEntries = [];

  zip.forEach((relativePath, entry) => {
    if (entry.dir) return;
    const ext = relativePath.slice(relativePath.lastIndexOf(".")).toLowerCase();
    if (!questionEntry && [".xlsx", ".xls", ".csv"].includes(ext)) {
      questionEntry = entry;
      return;
    }
    if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"].includes(ext)) {
      imageEntries.push(entry);
    }
  });

  if (!questionEntry) {
    throw new Error("ZIP must contain at least one .csv or .xlsx question file.");
  }

  const questionBlob = await questionEntry.async("blob");
  const questionFile = new File([questionBlob], basename(questionEntry.name), {
    type:
      questionEntry.name.toLowerCase().endsWith(".csv")
        ? "text/csv"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });

  const imageFiles = [];
  for (const entry of imageEntries) {
    const blob = await entry.async("blob");
    imageFiles.push(new File([blob], basename(entry.name), { type: blob.type || "image/png" }));
  }

  return { questionFile, imageFiles };
}

async function resolveUploadPayload(file) {
  const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  if (ext !== ".zip") {
    return {
      questionFile: file,
      imageFiles: [],
      summaryText: `${file.name} (direct upload)`,
    };
  }

  const bundle = await parseZipBundle(file);
  return {
    questionFile: bundle.questionFile,
    imageFiles: bundle.imageFiles,
    summaryText: `${file.name} -> extracted ${bundle.questionFile.name} + ${bundle.imageFiles.length} image(s)`,
  };
}

async function loadActiveExamSummary() {
  const summary = document.getElementById("activeSummary");
  try {
    const data = await CBT.apiCall("/admin/active-exam");
    summary.innerHTML = `
      <p><strong>Active Exam:</strong> ${data.courseTitle} (${data.courseCode})</p>
      <p><strong>Department:</strong> ${data.department}</p>
      <p><strong>Duration:</strong> ${data.duration} minutes</p>
      <p><strong>Questions:</strong> ${data.questionCount}</p>
      <p><strong>Updated:</strong> ${new Date(data.updatedAt).toLocaleString()}</p>
    `;
  } catch (error) {
    summary.innerHTML = "<p>Unable to load active exam metadata.</p>";
  }
}

function openDashboard() {
  document.getElementById("loginView").classList.add("hidden");
  document.getElementById("dashboardView").classList.remove("hidden");
  loadActiveExamSummary();
}

function openLogin() {
  document.getElementById("dashboardView").classList.add("hidden");
  document.getElementById("loginView").classList.remove("hidden");
}

async function handleLogin(event) {
  event.preventDefault();
  clearAdminMessage("loginMessage");

  const password = document.getElementById("adminPassword").value.trim();
  if (!password) {
    showAdminMessage("loginMessage", "Password is required.", "error");
    return;
  }

  try {
    await CBT.apiCall("/admin/login", "POST", { password });
    sessionStorage.setItem("cbt_admin_logged_in", "true");
    openDashboard();
  } catch (error) {
    showAdminMessage("loginMessage", error.message, "error");
  }
}

async function handleActivateExam() {
  clearAdminMessage("dashboardMessage");

  const department = document.getElementById("departmentInput").value.trim();
  const courseTitle = document.getElementById("courseTitleInput").value.trim();
  const courseCode = document.getElementById("courseCodeInput").value.trim();
  const duration = Number.parseInt(document.getElementById("durationInput").value, 10);
  const file = AdminState.selectedFile;

  if (!department || !courseTitle || !courseCode) {
    showAdminMessage("dashboardMessage", "All metadata fields are required.", "error");
    return;
  }

  if (!Number.isInteger(duration) || duration < 1 || duration > 480) {
    showAdminMessage(
      "dashboardMessage",
      "Timer must be a number between 1 and 480.",
      "error",
    );
    return;
  }

  if (!file) {
    showAdminMessage("dashboardMessage", "Please select a CSV/XLSX/ZIP file.", "error");
    return;
  }

  try {
    const payload = await resolveUploadPayload(file);
    updateFileSummary(payload.summaryText);

    const formData = new FormData();
    formData.append("department", department);
    formData.append("courseTitle", courseTitle);
    formData.append("courseCode", courseCode);
    formData.append("duration", String(duration));
    formData.append("file", payload.questionFile, payload.questionFile.name);

    payload.imageFiles.forEach((image) => {
      formData.append("images", image, image.name);
    });

    const response = await fetch(`${CBT.API_URL}/admin/start-update-exam`, {
      method: "POST",
      body: formData,
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Failed to activate exam.");
    }

    showAdminMessage(
      "dashboardMessage",
      `Exam activated: ${data.questionCount} questions loaded.`,
      "success",
    );

    loadActiveExamSummary();
  } catch (error) {
    showAdminMessage("dashboardMessage", error.message, "error");
  }
}

function handleFileChange(event) {
  const file = event.target.files?.[0] || null;
  AdminState.selectedFile = file;
  if (!file) {
    updateFileSummary("none");
    return;
  }
  updateFileSummary(`${file.name} (${Math.ceil(file.size / 1024)} KB)`);
}

function handleLogout() {
  sessionStorage.removeItem("cbt_admin_logged_in");
  openLogin();
}

function initializeAdmin() {
  document.getElementById("loginForm").addEventListener("submit", handleLogin);
  document.getElementById("fileInput").addEventListener("change", handleFileChange);
  document.getElementById("activateBtn").addEventListener("click", handleActivateExam);
  document.getElementById("logoutBtn").addEventListener("click", handleLogout);

  if (sessionStorage.getItem("cbt_admin_logged_in") === "true") {
    openDashboard();
  } else {
    openLogin();
  }
}

document.addEventListener("DOMContentLoaded", initializeAdmin);
