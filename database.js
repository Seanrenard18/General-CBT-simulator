// PRODUCTION: Using better-sqlite3 for Render Linux compatibility
// better-sqlite3 is synchronous and has better cross-platform support
const Database = require("better-sqlite3");
const path = require("path");
const { v4: uuidv4 } = require("uuid");

const DB_PATH = path.join(__dirname, "exam.db");

// Initialize database (synchronous with better-sqlite3)
let db;
try {
  db = new Database(DB_PATH);
  console.log("Connected to SQLite database at:", DB_PATH);
  initializeDatabase();
} catch (err) {
  console.error("Error opening database:", err);
  process.exit(1);
}

function initializeDatabase() {
  try {
    // Create exam_config table (with new optional fields for courses)
    db.exec(`
      CREATE TABLE IF NOT EXISTS exam_config (
        id INTEGER PRIMARY KEY,
        course TEXT NOT NULL,
        duration_minutes INTEGER NOT NULL,
        total_questions INTEGER NOT NULL,
        is_paused INTEGER DEFAULT 0,
        paused_at TEXT,
        exam_ended INTEGER DEFAULT 0,
        login_locked INTEGER DEFAULT 0,
        course_id TEXT,
        grace_period_seconds INTEGER DEFAULT 180,
        auto_save_interval_seconds INTEGER DEFAULT 3
      )
    `);
    console.log("exam_config table ready");

    // Insert initial data if not exists
    insertInitialExamConfig();

    // Create exam_questions table (stores questions dynamically instead of JSON file)
    db.exec(`
      CREATE TABLE IF NOT EXISTS exam_questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        question TEXT NOT NULL,
        option_a TEXT NOT NULL,
        option_b TEXT NOT NULL,
        option_c TEXT NOT NULL,
        option_d TEXT NOT NULL,
        correct_answer TEXT NOT NULL,
        diagram_file TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log("exam_questions table ready");

    // ===== NEW ACADEMIC STRUCTURE TABLES (UUID-based) =====

    // Create departments table
    db.exec(`
      CREATE TABLE IF NOT EXISTS departments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        code TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      )
    `);
    console.log("departments table ready");

    // Create levels table
    db.exec(`
      CREATE TABLE IF NOT EXISTS levels (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        code TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      )
    `);
    console.log("levels table ready");

    // Create courses table
    db.exec(`
      CREATE TABLE IF NOT EXISTS courses (
        id TEXT PRIMARY KEY,
        department_id TEXT NOT NULL,
        level_id TEXT NOT NULL,
        course_code TEXT NOT NULL,
        course_title TEXT NOT NULL,
        semester INTEGER,
        created_at TEXT NOT NULL,
        FOREIGN KEY (department_id) REFERENCES departments(id),
        FOREIGN KEY (level_id) REFERENCES levels(id),
        UNIQUE(department_id, level_id, course_code)
      )
    `);
    console.log("courses table ready");

    // Create exam_sessions table (single attempt per student)
    db.exec(`
      CREATE TABLE IF NOT EXISTS exam_sessions (
        id TEXT PRIMARY KEY,
        student_matric TEXT NOT NULL,
        student_name TEXT NOT NULL,
        exam_id TEXT NOT NULL,
        session_uuid TEXT NOT NULL UNIQUE,
        status TEXT DEFAULT 'pending',
        start_time TEXT,
        disconnect_time TEXT,
        last_seen_at TEXT,
        created_at TEXT NOT NULL,
        UNIQUE(student_matric, exam_id)
      )
    `);
    console.log("exam_sessions table ready");

    // Create student_sessions table
    db.exec(`
      CREATE TABLE IF NOT EXISTS student_sessions (
        session_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        matric TEXT,
        phone_number TEXT,
        department TEXT NOT NULL,
        student_id TEXT NOT NULL UNIQUE,
        question_order TEXT,
        start_time TEXT NOT NULL,
        end_time TEXT,
        submitted INTEGER DEFAULT 0
      )
    `);
    console.log("student_sessions table ready");

    // Create answers table
    db.exec(`
      CREATE TABLE IF NOT EXISTS answers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        question_id INTEGER NOT NULL,
        selected_option TEXT NOT NULL,
        UNIQUE(session_id, question_id),
        FOREIGN KEY (session_id) REFERENCES student_sessions(session_id)
      )
    `);
    console.log("answers table ready");

    // Create results table
    db.exec(`
      CREATE TABLE IF NOT EXISTS results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        student_id TEXT NOT NULL,
        matric TEXT,
        phone_number TEXT,
        department TEXT,
        score INTEGER NOT NULL,
        submitted_at TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES student_sessions(session_id)
      )
    `);
    console.log("results table ready");

    // Create active_exam table (single active exam state)
    db.exec(`
      CREATE TABLE IF NOT EXISTS active_exam (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        course_title TEXT NOT NULL,
        course_code TEXT NOT NULL,
        department TEXT NOT NULL,
        duration_minutes INTEGER NOT NULL,
        questions_array TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL
      )
    `);
    console.log("active_exam table ready");

    // Create student_exam_sessions table (identifier + token based session tracking)
    db.exec(`
      CREATE TABLE IF NOT EXISTS student_exam_sessions (
        identifier TEXT PRIMARY KEY,
        full_name TEXT NOT NULL,
        department TEXT NOT NULL,
        session_token TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        last_saved_answers TEXT NOT NULL DEFAULT '{}',
        question_order TEXT,
        start_time TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        submitted_at TEXT
      )
    `);
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_student_exam_sessions_token
      ON student_exam_sessions(session_token)
    `);
    console.log("student_exam_sessions table ready");

    // Ensure question_order column exists in existing databases
    try {
      db.exec(
        `ALTER TABLE student_exam_sessions ADD COLUMN question_order TEXT`,
      );
    } catch (err) {
      // Ignore if column already exists
    }

    insertInitialActiveExam();
  } catch (err) {
    console.error("Error initializing database:", err);
    throw err;
  }
}

function insertInitialExamConfig() {
  try {
    const row = db.prepare("SELECT COUNT(*) as count FROM exam_config").get();

    if (row.count === 0) {
      db.prepare(
        `
        INSERT INTO exam_config (course, duration_minutes, total_questions)
        VALUES (?, ?, ?)
      `,
      ).run("COM112 - Operating System", 15, 30);
      console.log("Initial exam config inserted successfully");
    }
  } catch (err) {
    console.error("Error inserting exam config:", err);
  }
}

function insertInitialActiveExam() {
  try {
    const row = db.prepare("SELECT COUNT(*) as count FROM active_exam").get();
    if (row.count > 0) return;

    const now = new Date().toISOString();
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
      `,
    ).run("General CBT Test Simulator", "GEN-CBT", "General", 30, "[]", now);

    console.log("Initial active_exam row inserted successfully");
  } catch (err) {
    console.error("Error inserting active_exam row:", err);
  }
}

module.exports = db;
