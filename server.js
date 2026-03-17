const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");
const db = require("./database");
const {
  getQuestionsForExam,
  getCorrectAnswer,
  replaceAllQuestions,
} = require("./questions");
const {
  calculateTimeRemaining,
  calculateScore,
  shuffleQuestions,
} = require("./examUtils");

const examSessionService = require("./services/examSessionService");
const { sanitizeString } = require("./middleware/validation");

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "Jonathan312";

function validateAdminPassword(req, res, next) {
  // Allow login endpoint without requiring the admin header (login payload authenticates)
  if (req.path === "/login") {
    return next();
  }

  const password = req.headers["x-admin-password"];
  if (!password) {
    return res.status(401).json({ error: "Admin password required" });
  }
  if (password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Invalid admin password" });
  }
  next();
}

// ===== CORS CONFIGURATION (FIXED FOR ADMIN PASSWORD HEADER) =====

const corsOptions = {
  origin: true,
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],

  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "Origin",
    "Accept",
    "X-Admin-Password",
  ],

  credentials: false,
  optionsSuccessStatus: 200,
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// Protect all /api/admin routes
app.use("/api/admin", validateAdminPassword);

// Admin config check (used by admin dashboard to verify auth)
app.get("/api/admin/config", validateAdminPassword, (req, res) => {
  res.json({
    success: true,
    message: "Admin authenticated",
  });
});

// ===========================
// ADMIN LOGIN
// ===========================
app.post("/api/admin/login", (req, res) => {
  const { password } = req.body;

  if (!password) {
    return res.status(400).json({ error: "Password required" });
  }

  if (password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Invalid password" });
  }

  res.json({
    success: true,
    message: "Login successful",
  });
});

// ===========================
// HEALTH CHECK
// ===========================
app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

// ===========================
// GET EXAM CONFIG
// ===========================
app.get("/api/config", (req, res) => {
  try {
    const row = db
      .prepare("SELECT duration_minutes, is_paused FROM exam_config LIMIT 1")
      .get();

    if (!row) {
      return res.status(500).json({ error: "Exam configuration not found" });
    }

    res.json({
      duration_minutes: row.duration_minutes,
      is_paused: row.is_paused || 0,
    });
  } catch (error) {
    console.error("Error fetching exam config:", error);
    return res
      .status(500)
      .json({ error: "Failed to fetch exam configuration" });
  }
});

// ===========================
// GET EXAM PAUSE STATUS
// ===========================
app.get("/api/exam/pause-status", (req, res) => {
  try {
    const row = db.prepare("SELECT is_paused FROM exam_config LIMIT 1").get();

    res.json({ is_paused: (row && row.is_paused) || 0 });
  } catch (error) {
    console.error("Error fetching pause status:", error);
    return res.status(500).json({ error: "Failed to fetch pause status" });
  }
});

// ===========================
// SET EXAM DURATION (LECTURER)
// ===========================
app.post("/api/admin/set-duration", validateAdminPassword, (req, res) => {
  const { duration_minutes } = req.body;

  if (!duration_minutes || duration_minutes < 1) {
    return res
      .status(400)
      .json({ error: "Duration must be at least 1 minute" });
  }

  try {
    db.prepare("UPDATE exam_config SET duration_minutes = ?").run(
      duration_minutes,
    );
    res.json({
      status: "success",
      message: `Test duration updated to ${duration_minutes} minutes`,
    });
  } catch (error) {
    console.error("Error updating exam duration:", error);
    return res.status(500).json({ error: "Failed to update exam duration" });
  }
});

// ===========================
// PAUSE EXAM (LECTURER)
// ===========================
app.post("/api/admin/pause", validateAdminPassword, (req, res) => {
  try {
    db.prepare(
      "UPDATE exam_config SET is_paused = 1, paused_at = ? WHERE id = 1",
    ).run(new Date().toISOString());

    res.json({
      status: "success",
      message: "Exam paused successfully",
    });
  } catch (error) {
    console.error("Error pausing exam:", error);
    return res.status(500).json({ error: "Failed to pause exam" });
  }
});

// ===========================
// RESUME EXAM (LECTURER)
// ===========================
app.post("/api/admin/resume", validateAdminPassword, (req, res) => {
  try {
    db.prepare(
      "UPDATE exam_config SET is_paused = 0, paused_at = NULL WHERE id = 1",
    ).run();

    res.json({
      status: "success",
      message: "Exam resumed successfully",
    });
  } catch (error) {
    console.error("Error resuming exam:", error);
    return res.status(500).json({ error: "Failed to resume exam" });
  }
});

// ===========================
// END EXAM GLOBALLY (LECTURER)
// ===========================
app.post("/api/admin/end-exam", validateAdminPassword, (req, res) => {
  try {
    // STEP 1: Get all active sessions that need to be submitted
    const activeSessions = db
      .prepare(
        "SELECT session_id, name, student_id, matric, phone_number, department FROM student_sessions WHERE submitted = 0",
      )
      .all();

    // STEP 2: Force-submit each active session
    activeSessions.forEach((session) => {
      // Get answers for this session
      const answers = db
        .prepare(
          "SELECT question_id, selected_option FROM answers WHERE session_id = ?",
        )
        .all(session.session_id);

      // Calculate score
      const score = calculateScore(answers, (questionId) =>
        getCorrectAnswer(questionId),
      );

      const submittedAt = new Date().toISOString();

      // Check if result already exists (to avoid duplicate key error)
      const existingResult = db
        .prepare("SELECT session_id FROM results WHERE session_id = ?")
        .get(session.session_id);

      if (!existingResult) {
        // Insert result
        db.prepare(
          `INSERT INTO results (session_id, name, student_id, matric, phone_number, department, score, submitted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          session.session_id,
          session.name,
          session.student_id,
          session.matric,
          session.phone_number,
          session.department,
          score,
          submittedAt,
        );
      }

      // Mark session as submitted
      db.prepare(
        "UPDATE student_sessions SET submitted = 1 WHERE session_id = ?",
      ).run(session.session_id);
    });

    // STEP 3: Mark exam as ended globally
    db.prepare("UPDATE exam_config SET exam_ended = 1 WHERE id = 1").run();

    res.json({
      status: "success",
      message: `Exam ended - ${activeSessions.length} students auto-submitted`,
      studentsSubmitted: activeSessions.length,
    });
  } catch (error) {
    console.error("Error ending exam:", error);
    return res.status(500).json({ error: "Failed to end exam" });
  }
});

// ===========================
// RESET EXAM SESSION (LECTURER)
// ===========================
app.post("/api/admin/reset-exam", validateAdminPassword, (req, res) => {
  try {
    // Reset all exam flags to allow new session
    db.prepare(
      "UPDATE exam_config SET exam_ended = 0, is_paused = 0, login_locked = 0 WHERE id = 1",
    ).run();

    res.json({
      status: "success",
      message: "New exam session started - students can login again",
      ended: false,
      paused: false,
      loginLocked: false,
    });
  } catch (error) {
    console.error("Error resetting exam:", error);
    return res.status(500).json({ error: "Failed to reset exam" });
  }
});

// ===========================
// LOCK LOGIN (LECTURER)
// ===========================
app.post("/api/admin/lock-login", validateAdminPassword, (req, res) => {
  try {
    db.prepare("UPDATE exam_config SET login_locked = 1 WHERE id = 1").run();

    res.json({
      status: "success",
      message: "Login locked - no new students can start exam",
    });
  } catch (error) {
    console.error("Error locking login:", error);
    return res.status(500).json({ error: "Failed to lock login" });
  }
});

// ===========================
// UNLOCK LOGIN (LECTURER)
// ===========================
app.post("/api/admin/unlock-login", validateAdminPassword, (req, res) => {
  try {
    db.prepare("UPDATE exam_config SET login_locked = 0 WHERE id = 1").run();

    res.json({
      status: "success",
      message: "Login unlocked - students can start exam",
    });
  } catch (error) {
    console.error("Error unlocking login:", error);
    return res.status(500).json({ error: "Failed to unlock login" });
  }
});

// ===========================
// LIVE STUDENT STATS (LECTURER)
// ===========================
app.get("/api/admin/live-stats", validateAdminPassword, (req, res) => {
  try {
    // Count active sessions (submitted = 0, not ended globally)
    const totalRow = db
      .prepare(
        "SELECT COUNT(*) as count FROM student_sessions WHERE submitted = 0",
      )
      .get();

    const totalActive = (totalRow && totalRow.count) || 0;

    // Count by department (submitted = 0)
    const departmentRows = db
      .prepare(
        `SELECT department, COUNT(*) as count 
         FROM student_sessions 
         WHERE submitted = 0
         GROUP BY department`,
      )
      .all();

    const departments = {
      CYS: 0,
      SWD: 0,
      NCC: 0,
    };

    departmentRows.forEach((row) => {
      if (departments.hasOwnProperty(row.department)) {
        departments[row.department] = row.count;
      }
    });

    res.json({
      totalActive,
      departments,
    });
  } catch (error) {
    console.error("Error fetching live stats:", error);
    return res.status(500).json({ error: "Failed to fetch live stats" });
  }
});

// ===========================
// GET EXAM STATUS (FOR ADMIN)
// ===========================
app.get("/api/admin/exam-status", validateAdminPassword, (req, res) => {
  try {
    const row = db
      .prepare(
        "SELECT is_paused, exam_ended, login_locked FROM exam_config LIMIT 1",
      )
      .get();

    res.json({
      paused: (row && row.is_paused) || 0,
      ended: (row && row.exam_ended) || 0,
      loginLocked: (row && row.login_locked) || 0,
    });
  } catch (error) {
    console.error("Error fetching exam status:", error);
    return res.status(500).json({ error: "Failed to fetch exam status" });
  }
});

// ===========================
// UPLOAD QUESTIONS (LECTURER)
// ===========================
app.post(
  "/api/admin/questions/upload",
  validateAdminPassword,
  upload.single("file"),
  (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    try {
      let records = [];
      const ext = path.extname(req.file.originalname).toLowerCase();

      if (ext === ".csv") {
        // Parse CSV
        const csvText = req.file.buffer.toString("utf-8");
        records = parseCsv(csvText, {
          columns: true,
          skip_empty_lines: true,
        });
      } else if ([".xlsx", ".xls"].includes(ext)) {
        // Parse Excel
        const workbook = XLSX.read(req.file.buffer);
        const sheetName = workbook.SheetNames[0];
        records = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);
      } else {
        return res.status(400).json({ error: "Unsupported file format" });
      }

      if (!records || records.length === 0) {
        return res.status(400).json({ error: "No questions found in file" });
      }

      // Get exam config to access course code
      const examConfig = db
        .prepare("SELECT course FROM exam_config LIMIT 1")
        .get();
      const courseCode = ((examConfig && examConfig.course) || "").split(
        " ",
      )[0]; // Extract first part as code

      // Validate and parse questions
      let questionsToInsert = [];
      let errors = [];

      records.forEach((record, idx) => {
        // Trim and normalize field names - convert all keys to lowercase
        const normalizedRecord = Object.keys(record).reduce((acc, key) => {
          acc[key.trim().toLowerCase()] = record[key];
          return acc;
        }, {});

        const questionText =
          normalizedRecord.question ||
          normalizedRecord.question_text ||
          normalizedRecord["question text"] ||
          "";

        const optionA =
          normalizedRecord.option_a ||
          normalizedRecord.optiona ||
          normalizedRecord["option a"] ||
          normalizedRecord.a ||
          "";
        const optionB =
          normalizedRecord.option_b ||
          normalizedRecord.optionb ||
          normalizedRecord["option b"] ||
          normalizedRecord.b ||
          "";
        const optionC =
          normalizedRecord.option_c ||
          normalizedRecord.optionc ||
          normalizedRecord["option c"] ||
          normalizedRecord.c ||
          "";
        const optionD =
          normalizedRecord.option_d ||
          normalizedRecord.optiond ||
          normalizedRecord["option d"] ||
          normalizedRecord.d ||
          "";

        const correctOption = (
          normalizedRecord.correct_option ||
          normalizedRecord.correctoption ||
          normalizedRecord["correct option"] ||
          normalizedRecord.correct ||
          normalizedRecord.answer ||
          ""
        )
          .toString()
          .trim()
          .toUpperCase();

        // Extract diagram_file if present (supports both new and old naming)
        const diagramFile =
          normalizedRecord.diagram_file ||
          normalizedRecord["diagram file"] ||
          "";

        // Validate question_text is not empty
        if (!questionText || !questionText.toString().trim()) {
          errors.push(`Row ${idx + 1}: Question text is required`);
          return;
        }

        // Validate all four options are present
        if (
          !optionA.toString().trim() ||
          !optionB.toString().trim() ||
          !optionC.toString().trim() ||
          !optionD.toString().trim()
        ) {
          errors.push(
            `Row ${idx + 1}: All four options (A, B, C, D) are required`,
          );
          return;
        }

        // Validate correct_option is one of A, B, C, D
        if (!["A", "B", "C", "D"].includes(correctOption)) {
          errors.push(
            `Row ${idx + 1}: Correct option must be A, B, C, or D (got: "${correctOption}")`,
          );
          return;
        }

        // Validate diagram file exists if specified
        if (diagramFile && diagramFile.toString().trim()) {
          const diagramPath = path.join(
            __dirname,
            "public/uploads/exams",
            courseCode,
            "questions",
            diagramFile.toString().trim(),
          );
          if (!fs.existsSync(diagramPath)) {
            errors.push(
              `Row ${idx + 1}: Diagram file "${diagramFile}" not found in public/uploads/exams/${courseCode}/questions/`,
            );
            return;
          }
        }

        // Create question object with trimmed values
        const questionObject = {
          question: questionText.toString().trim(),
          options: {
            A: optionA.toString().trim(),
            B: optionB.toString().trim(),
            C: optionC.toString().trim(),
            D: optionD.toString().trim(),
          },
          correctAnswer: correctOption,
        };

        // Include diagram_file if present
        if (diagramFile && diagramFile.toString().trim()) {
          questionObject.diagram_file = diagramFile.toString().trim();
        }

        questionsToInsert.push(questionObject);
      });

      if (errors.length > 0) {
        return res.status(400).json({
          error: "Validation errors in file",
          details: errors.slice(0, 10), // Return first 10 errors
        });
      }

      // Persist to database so questions are immediately available
      replaceAllQuestions(questionsToInsert);

      res.json({
        status: "success",
        message: `${questionsToInsert.length} questions uploaded successfully`,
        count: questionsToInsert.length,
      });
    } catch (error) {
      console.error("Error uploading questions:", error);
      return res.status(500).json({
        error: "Failed to upload questions",
        details: error.message,
      });
    }
  },
);

// Utility helpers
function toText(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function toSafeKey(value) {
  return toText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function toSafeSlug(value, fallback = "item") {
  const slug = toText(value)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || fallback;
}

function toSafeFileName(fileName) {
  const ext = path.extname(fileName).toLowerCase();
  const base = path.basename(fileName, ext);
  return `${toSafeSlug(base, "file")}${ext}`;
}

function toSafeCourseFolder(courseCode) {
  return (
    toText(courseCode)
      .replace(/[^a-zA-Z0-9_-]/g, "-")
      .toUpperCase() || "GENERAL"
  );
}

function parseJson(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch (error) {
    return fallback;
  }
}

function getActiveExam() {
  const row = db
    .prepare(
      `SELECT course_title, course_code, department, duration_minutes, questions_array, updated_at
       FROM active_exam
       WHERE id = 1`,
    )
    .get();

  if (!row) {
    return {
      courseTitle: "General CBT Test Simulator",
      courseCode: "GEN-CBT",
      department: "General",
      duration: 30,
      questionsArray: [],
      updatedAt: new Date().toISOString(),
    };
  }

  return {
    courseTitle: row.course_title,
    courseCode: row.course_code,
    department: row.department,
    duration: row.duration_minutes,
    questionsArray: parseJson(row.questions_array || "[]", []),
    updatedAt: row.updated_at,
  };
}

function setActiveExam({
  courseTitle,
  courseCode,
  department,
  duration,
  questionsArray,
}) {
  const updatedAt = new Date().toISOString();
  db.prepare(
    `
      INSERT INTO active_exam (
        id,
        course_title,
        course_code,
        department,
        duration_minutes,
        questions_array,
        updated_at
      )
      VALUES (1, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        course_title = excluded.course_title,
        course_code = excluded.course_code,
        department = excluded.department,
        duration_minutes = excluded.duration_minutes,
        questions_array = excluded.questions_array,
        updated_at = excluded.updated_at
    `,
  ).run(
    courseTitle,
    courseCode,
    department,
    duration,
    JSON.stringify(questionsArray),
    updatedAt,
  );
}

function sanitizeQuestionsForStudents(questions) {
  return (questions || []).map((question) => ({
    id: question.id,
    question: question.question,
    options: question.options,
    ...(question.image ? { image: question.image } : {}),
  }));
}

function timeRemainingSeconds(startTime, durationMinutes) {
  const startMs = new Date(startTime).getTime();
  if (Number.isNaN(startMs)) {
    return Math.max(0, Number(durationMinutes || 0) * 60);
  }

  const elapsedSeconds = Math.floor((Date.now() - startMs) / 1000);
  return Math.max(0, Number(durationMinutes || 0) * 60 - elapsedSeconds);
}

function questionRecordsFromUpload(file) {
  const ext = path.extname(file.originalname).toLowerCase();

  if (ext === ".csv") {
    const text = file.buffer.toString("utf8");
    return parseCsv(text, {
      columns: true,
      skip_empty_lines: true,
      bom: true,
      relax_column_count: true,
    });
  }

  if (ext === ".xlsx" || ext === ".xls") {
    const workbook = XLSX.read(file.buffer, { type: "buffer" });
    const firstSheet = workbook.SheetNames[0];
    if (!firstSheet) return [];
    return XLSX.utils.sheet_to_json(workbook.Sheets[firstSheet], {
      defval: "",
    });
  }

  throw new Error("Question file must be .csv or .xlsx");
}

function saveImageFiles(imageFiles, safeCourseCode) {
  const imageMap = new Map();
  if (!Array.isArray(imageFiles) || imageFiles.length === 0) {
    return imageMap;
  }

  const imageDir = path.join(
    __dirname,
    "public",
    "uploads",
    "exams",
    safeCourseCode,
    "questions",
  );
  fs.mkdirSync(imageDir, { recursive: true });

  imageFiles.forEach((file) => {
    const originalName = path.basename(file.originalname);
    const ext = path.extname(originalName).toLowerCase();
    const baseName = toSafeSlug(path.basename(originalName, ext), "image");

    let candidate = `${baseName}${ext}`;
    let count = 1;
    while (fs.existsSync(path.join(imageDir, candidate))) {
      count += 1;
      candidate = `${baseName}-${count}${ext}`;
    }

    fs.writeFileSync(path.join(imageDir, candidate), file.buffer);
    const publicUrl = `/uploads/exams/${safeCourseCode}/questions/${candidate}`;

    imageMap.set(originalName.toLowerCase(), publicUrl);
    imageMap.set(candidate.toLowerCase(), publicUrl);
  });

  return imageMap;
}

function mapImageValue(rawValue, imageMap, safeCourseCode) {
  const value = toText(rawValue);
  if (!value) return "";

  if (/^https?:\/\//i.test(value) || value.startsWith("/uploads/")) {
    return value;
  }

  const lowered = value.toLowerCase();
  const base = path.basename(value.replace(/\\/g, "/")).toLowerCase();

  if (imageMap.has(lowered)) return imageMap.get(lowered);
  if (imageMap.has(base)) return imageMap.get(base);

  const fallbackName = toSafeFileName(base || value);
  return `/uploads/exams/${safeCourseCode}/questions/${fallbackName}`;
}

function questionSetFromRecords(records, imageMap, safeCourseCode) {
  const questions = [];
  const errors = [];

  const alias = {
    question: ["question", "questiontext", "prompt", "text"],
    optionA: ["optiona", "a", "choicea", "answera"],
    optionB: ["optionb", "b", "choiceb", "answerb"],
    optionC: ["optionc", "c", "choicec", "answerc"],
    optionD: ["optiond", "d", "choiced", "answerd"],
    correct: ["correct", "correctoption", "correctanswer", "answer", "key"],
    image: ["image", "imageurl", "imagename", "diagram", "photo"],
  };

  function pickField(obj, keys) {
    for (const key of keys) {
      if (
        obj[key] !== undefined &&
        obj[key] !== null &&
        toText(obj[key]) !== ""
      ) {
        return obj[key];
      }
    }
    return "";
  }

  records.forEach((record, index) => {
    const normalized = {};
    Object.keys(record || {}).forEach((key) => {
      normalized[toSafeKey(key)] = record[key];
    });

    const questionText = toText(pickField(normalized, alias.question));
    const optionA = toText(pickField(normalized, alias.optionA));
    const optionB = toText(pickField(normalized, alias.optionB));
    const optionC = toText(pickField(normalized, alias.optionC));
    const optionD = toText(pickField(normalized, alias.optionD));
    const correctAnswer = toText(
      pickField(normalized, alias.correct),
    ).toUpperCase();
    const imageValue = pickField(normalized, alias.image);
    const imageUrl = mapImageValue(imageValue, imageMap, safeCourseCode);

    const rowLabel = `Row ${index + 1}`;

    if (!questionText) {
      errors.push(`${rowLabel}: question is required`);
      return;
    }

    if (!optionA || !optionB || !optionC || !optionD) {
      errors.push(`${rowLabel}: options A, B, C, and D are required`);
      return;
    }

    if (!["A", "B", "C", "D"].includes(correctAnswer)) {
      errors.push(`${rowLabel}: correct answer must be A/B/C/D`);
      return;
    }

    questions.push({
      id: index + 1,
      question: questionText,
      options: {
        A: optionA,
        B: optionB,
        C: optionC,
        D: optionD,
      },
      correctAnswer,
      ...(imageUrl ? { image: imageUrl } : {}),
    });
  });

  return { questions, errors };
}

function getStudentSession(identifier) {
  return db
    .prepare(
      `SELECT identifier, full_name, department, session_token, status, last_saved_answers, question_order, start_time, updated_at, submitted_at
       FROM student_exam_sessions
       WHERE identifier = ?`,
    )
    .get(identifier);
}

function validateSession(identifier, sessionToken) {
  if (!identifier || !sessionToken) {
    return {
      ok: false,
      statusCode: 400,
      error: "Identifier and sessionToken are required.",
    };
  }

  const session = getStudentSession(identifier);
  if (!session) {
    return { ok: false, statusCode: 404, error: "Session not found." };
  }

  if (session.session_token !== sessionToken) {
    return {
      ok: false,
      statusCode: 403,
      error: "You already have an active test session.",
    };
  }

  if (session.status === "submitted") {
    return { ok: false, statusCode: 403, error: "Exam already submitted." };
  }

  return { ok: true, session };
}

function buildSessionResponse(session, exam) {
  const questions = sanitizeQuestionsForStudents(exam.questionsArray);

  // Apply stored question order if present, otherwise use default order.
  let orderedQuestions = questions;
  try {
    const order = parseJson(session.question_order || "[]", []);
    if (Array.isArray(order) && order.length > 0) {
      const questionMap = new Map(questions.map((q) => [String(q.id), q]));
      orderedQuestions = order
        .map((qid) => questionMap.get(String(qid)))
        .filter(Boolean);
      // Append any questions missing from the stored order
      const missing = questions.filter((q) => !order.includes(String(q.id)));
      orderedQuestions = [...orderedQuestions, ...missing];
    }
  } catch (err) {
    // ignore invalid json and use default ordering
  }

  return {
    activeExam: {
      courseTitle: exam.courseTitle,
      courseCode: exam.courseCode,
      department: exam.department,
      duration: exam.duration,
      questionCount: exam.questionsArray.length,
    },
    student: {
      identifier: session.identifier,
      fullName: session.full_name,
      studentClass: session.department,
      status: session.status,
      startTime: session.start_time,
    },
    sessionToken: session.session_token,
    timeRemaining: timeRemainingSeconds(session.start_time, exam.duration),
    lastSavedAnswers: parseJson(session.last_saved_answers || "{}", {}),
    questions: orderedQuestions,
  };
}

app.post("/api/admin/login", (req, res) => {
  const password = toText(req.body?.password);
  if (!password) {
    return res.status(400).json({ error: "Password required." });
  }

  if (password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Invalid password." });
  }

  return res.json({ success: true });
});

async function handleActivateExam(req, res) {
  try {
    const questionFile = req.files?.file?.[0];
    if (!questionFile) {
      return res.status(400).json({ error: "Question file is required." });
    }

    const department = toText(req.body?.department);
    const courseTitle = toText(req.body?.courseTitle);
    const courseCode = toText(req.body?.courseCode);
    const duration = Number.parseInt(req.body?.duration, 10);

    if (!department || !courseTitle || !courseCode) {
      return res.status(400).json({
        error: "department, courseTitle, and courseCode are required.",
      });
    }

    if (!Number.isInteger(duration) || duration < 1 || duration > 480) {
      return res.status(400).json({
        error: "duration must be a number between 1 and 480 minutes.",
      });
    }

    const records = questionRecordsFromUpload(questionFile);
    if (!records || records.length === 0) {
      return res
        .status(400)
        .json({ error: "No questions found in uploaded file." });
    }

    const safeCourseCode = toSafeCourseFolder(courseCode);
    const imageMap = saveImageFiles(req.files?.images || [], safeCourseCode);
    const { questions, errors } = questionSetFromRecords(
      records,
      imageMap,
      safeCourseCode,
    );

    if (errors.length > 0) {
      return res.status(400).json({
        error: "Question upload has validation errors.",
        details: errors.slice(0, 20),
      });
    }

    setActiveExam({
      courseTitle,
      courseCode,
      department,
      duration,
      questionsArray: questions,
    });

    // New activation invalidates old active sessions by design.
    db.prepare("DELETE FROM student_exam_sessions").run();

    return res.json({
      success: true,
      message: "Active exam updated successfully.",
      activeExam: {
        courseTitle,
        courseCode,
        department,
        duration,
      },
      questionCount: questions.length,
      uploadedImages: (req.files?.images || []).length,
    });
  } catch (error) {
    console.error("Error activating exam:", error);
    return res.status(500).json({
      error: "Failed to activate exam.",
      details: error.message,
    });
  }
}

const uploadFields = upload.fields([
  { name: "file", maxCount: 1 },
  { name: "images", maxCount: 300 },
]);

app.post("/api/admin/start-update-exam", uploadFields, handleActivateExam);
app.post("/api/admin/upload", uploadFields, handleActivateExam);

app.get("/api/admin/active-exam", (req, res) => {
  const exam = getActiveExam();
  res.json({
    courseTitle: exam.courseTitle,
    courseCode: exam.courseCode,
    department: exam.department,
    duration: exam.duration,
    questionCount: exam.questionsArray.length,
    updatedAt: exam.updatedAt,
  });
});

app.get("/api/course/info", (req, res) => {
  const exam = getActiveExam();
  res.json({
    status: "success",
    course: {
      courseTitle: exam.courseTitle,
      courseCode: exam.courseCode,
      department: exam.department,
      duration: exam.duration,
      questionCount: exam.questionsArray.length,
    },
  });
});

app.get("/api/config", (req, res) => {
  const exam = getActiveExam();
  res.json({
    duration_minutes: exam.duration,
    total_questions: exam.questionsArray.length,
    is_paused: 0,
  });
});

app.get("/api/questions", (req, res) => {
  const exam = getActiveExam();
  res.json({
    courseTitle: exam.courseTitle,
    courseCode: exam.courseCode,
    department: exam.department,
    duration: exam.duration,
    questions: sanitizeQuestionsForStudents(exam.questionsArray),
  });
});

app.post("/api/login-validate", (req, res) => {
  const fullName = toText(req.body?.fullName);
  const studentClass = toText(req.body?.studentClass);
  const phoneNumber = toText(req.body?.phoneNumber);
  const sessionToken = toText(req.body?.sessionToken);

  if (!fullName || !studentClass || !phoneNumber) {
    return res.status(400).json({
      error: "fullName, studentClass, and phoneNumber are required.",
    });
  }

  const exam = getActiveExam();
  if (!Array.isArray(exam.questionsArray) || exam.questionsArray.length === 0) {
    return res.status(400).json({
      error:
        "No active exam available. Admin must upload and activate questions first.",
    });
  }

  const now = new Date().toISOString();
  const existing = getStudentSession(phoneNumber);

  if (!existing) {
    const newToken = uuidv4();
    const { order: questionOrder } = shuffleQuestions(exam.questionsArray);

    db.prepare(
      `
        INSERT INTO student_exam_sessions (
          identifier,
          full_name,
          department,
          session_token,
          status,
          last_saved_answers,
          question_order,
          start_time,
          updated_at
        )
        VALUES (?, ?, ?, ?, 'active', '{}', ?, ?, ?)
      `,
    ).run(
      phoneNumber,
      fullName,
      studentClass,
      newToken,
      JSON.stringify(questionOrder),
      now,
      now,
    );

    const created = getStudentSession(phoneNumber);
    const responsePayload = buildSessionResponse(created, exam);
    if (responsePayload.timeRemaining <= 0) {
      return res.status(403).json({ error: "Exam time has expired." });
    }
    return res.json(responsePayload);
  }

  if (existing.status === "submitted") {
    return res.status(403).json({ error: "Exam already submitted." });
  }

  if (!sessionToken || sessionToken !== existing.session_token) {
    return res
      .status(403)
      .json({ error: "You already have an active test session." });
  }

  db.prepare(
    `
      UPDATE student_exam_sessions
      SET full_name = ?, department = ?, updated_at = ?
      WHERE identifier = ?
    `,
  ).run(fullName, studentClass, now, phoneNumber);

  const refreshed = getStudentSession(phoneNumber);
  const responsePayload = buildSessionResponse(refreshed, exam);
  if (responsePayload.timeRemaining <= 0) {
    return res.status(403).json({ error: "Exam time has expired." });
  }
  return res.json(responsePayload);
});

app.get("/api/exam/session-state", (req, res) => {
  const identifier = toText(req.query?.identifier);
  const sessionToken = toText(req.query?.sessionToken);

  const validation = validateSession(identifier, sessionToken);
  if (!validation.ok) {
    return res.status(validation.statusCode).json({ error: validation.error });
  }

  const exam = getActiveExam();
  if (!Array.isArray(exam.questionsArray) || exam.questionsArray.length === 0) {
    return res.status(400).json({ error: "No active exam available." });
  }

  const payload = buildSessionResponse(validation.session, exam);
  if (payload.timeRemaining <= 0) {
    return res.status(403).json({ error: "Exam time has expired." });
  }

  return res.json(payload);
});

app.post("/api/sync-answer", (req, res) => {
  const identifier = toText(req.body?.identifier);
  const sessionToken = toText(req.body?.sessionToken);
  const questionId = toText(req.body?.questionId);
  const selectedOption = toText(req.body?.selectedOption).toUpperCase();

  if (!questionId || !selectedOption) {
    return res.status(400).json({
      error: "questionId and selectedOption are required.",
    });
  }

  if (!["A", "B", "C", "D"].includes(selectedOption)) {
    return res.status(400).json({ error: "selectedOption must be A/B/C/D." });
  }

  const validation = validateSession(identifier, sessionToken);
  if (!validation.ok) {
    return res.status(validation.statusCode).json({ error: validation.error });
  }

  const exam = getActiveExam();
  const questionExists = exam.questionsArray.some(
    (question) => String(question.id) === String(questionId),
  );
  if (!questionExists) {
    return res.status(400).json({ error: "Invalid questionId." });
  }

  const answers = parseJson(validation.session.last_saved_answers || "{}", {});
  answers[String(questionId)] = selectedOption;

  db.prepare(
    `
      UPDATE student_exam_sessions
      SET last_saved_answers = ?, updated_at = ?
      WHERE identifier = ?
    `,
  ).run(JSON.stringify(answers), new Date().toISOString(), identifier);

  return res.json({
    status: "saved",
    questionId: String(questionId),
    selectedOption,
  });
});

app.post("/api/ping", (req, res) => {
  const identifier = toText(req.body?.identifier);
  const sessionToken = toText(req.body?.sessionToken);

  const validation = validateSession(identifier, sessionToken);
  if (!validation.ok) {
    return res.status(validation.statusCode).json({ error: validation.error });
  }

  db.prepare(
    `
      UPDATE student_exam_sessions
      SET updated_at = ?
      WHERE identifier = ?
    `,
  ).run(new Date().toISOString(), identifier);

  return res.json({ status: "ok", serverTime: new Date().toISOString() });
});

app.post("/api/exam/submit", (req, res) => {
  const identifier = toText(req.body?.identifier);
  const sessionToken = toText(req.body?.sessionToken);
  const clientAnswers =
    req.body &&
    typeof req.body.answers === "object" &&
    req.body.answers !== null
      ? req.body.answers
      : {};

  const session = getStudentSession(identifier);
  if (!session) {
    return res.status(404).json({ error: "Session not found." });
  }

  if (session.status === "submitted") {
    return res.json({ status: "submitted" });
  }

  if (!sessionToken || session.session_token !== sessionToken) {
    return res.status(403).json({ error: "Already Logged In." });
  }

  const exam = getActiveExam();
  const answers = {
    ...parseJson(session.last_saved_answers || "{}", {}),
    ...clientAnswers,
  };

  let score = 0;
  exam.questionsArray.forEach((question) => {
    const saved = toText(answers[String(question.id)]).toUpperCase();
    if (saved && saved === toText(question.correctAnswer).toUpperCase()) {
      score += 1;
    }
  });

  const submittedAt = new Date().toISOString();
  const sessionId = uuidv4();

  const tx = db.transaction(() => {
    db.prepare(
      `
      UPDATE student_exam_sessions
      SET status = 'submitted', last_saved_answers = ?, submitted_at = ?, updated_at = ?
      WHERE identifier = ?
      `,
    ).run(JSON.stringify(answers), submittedAt, submittedAt, identifier);

    db.prepare(
      `
        INSERT INTO results (
          session_id,
          name,
          student_id,
          matric,
          phone_number,
          department,
          score,
          submitted_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      sessionId,
      session.full_name,
      identifier,
      null,
      identifier,
      session.department,
      score,
      submittedAt,
    );
  });

  try {
    tx();
    return res.json({
      status: "submitted",
      totalQuestions: exam.questionsArray.length,
    });
  } catch (error) {
    console.error("Error submitting exam:", error);
    return res.status(500).json({ error: "Failed to submit exam." });
  }
});

app.get("/api/results", (req, res) => {
  try {
    const rows = db
      .prepare(
        `
          SELECT name, matric, phone_number, department, score, submitted_at
          FROM results
          ORDER BY submitted_at DESC
        `,
      )
      .all();
    return res.json(rows || []);
  } catch (error) {
    console.error("Error fetching results:", error);
    return res.status(500).json({ error: "Failed to fetch results." });
  }
});

// ===========================
// EXPORT RESULTS (CSV) - UPDATED FOR NEW FIELDS
// ===========================
app.get("/api/admin/results/export", validateAdminPassword, (req, res) => {
  try {
    const rows = db
      .prepare(
        `
          SELECT name, phone_number, department, score, submitted_at
          FROM results
          ORDER BY submitted_at DESC
        `,
      )
      .all();

    let csv = "Name,Phone Number,Class,Score,Submitted At\n";
    rows.forEach((row) => {
      const safeName = `"${toText(row.name).replace(/"/g, '""')}"`;
      const safePhone = `"${toText(row.phone_number).replace(/"/g, '""')}"`;
      const safeClass = `"${toText(row.department).replace(/"/g, '""')}"`;
      const safeScore = Number.isFinite(row.score) ? row.score : 0;
      const safeTime = toText(row.submitted_at);
      csv += `${safeName},${safePhone},${safeClass},${safeScore},${safeTime}\n`;
    });

    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="exam-results-${new Date().toISOString().split("T")[0]}.csv"`,
    );
    return res.send(csv);
  } catch (error) {
    console.error("Error exporting results:", error);
    return res.status(500).json({ error: "Failed to export results." });
  }
});

app.get("/api/health", (req, res) => {
  const exam = getActiveExam();
  res.json({
    status: "ok",
    activeExam: {
      courseTitle: exam.courseTitle,
      courseCode: exam.courseCode,
      department: exam.department,
      questionCount: exam.questionsArray.length,
    },
    serverTime: new Date().toISOString(),
  });
});

app.use((err, req, res, next) => {
  if (
    err instanceof multer.MulterError ||
    /Unsupported upload format/i.test(err.message)
  ) {
    return res.status(400).json({ error: err.message });
  }

  console.error("Unhandled error:", err);
  return res.status(500).json({ error: "Internal server error." });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

module.exports = app;
