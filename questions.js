const fs = require("fs");
const path = require("path");
const db = require("./database");

/**
 * Replace all questions in the database inside a single transaction.
 * Each question object should look like:
 * { question, options: {A,B,C,D}, correctAnswer, diagram_file? }
 */
function replaceAllQuestions(questions) {
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error("No questions supplied to save");
  }

  const insertStmt = db.prepare(
    `INSERT INTO exam_questions
      (question, option_a, option_b, option_c, option_d, correct_answer, diagram_file)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );

  const deleteStmt = db.prepare("DELETE FROM exam_questions");

  const transaction = db.transaction((qs) => {
    deleteStmt.run();
    qs.forEach((q) => {
      insertStmt.run(
        q.question,
        q.options.A,
        q.options.B,
        q.options.C,
        q.options.D,
        q.correctAnswer,
        q.diagram_file || null,
      );
    });
  });

  transaction(questions);

  // Keep total_questions in sync for admin UI
  db.prepare("UPDATE exam_config SET total_questions = ? WHERE id = 1").run(
    questions.length,
  );
}

function mapRowToQuestion(row, includeCorrectAnswer = true) {
  const base = {
    id: row.id,
    question: row.question,
    options: {
      A: row.option_a,
      B: row.option_b,
      C: row.option_c,
      D: row.option_d,
    },
  };

  if (row.diagram_file) {
    base.diagram_file = row.diagram_file;
  }

  if (includeCorrectAnswer) {
    base.correctAnswer = row.correct_answer;
  }

  return base;
}

function getAllQuestions(includeCorrectAnswer = true) {
  const rows = db
    .prepare(
      `SELECT id, question, option_a, option_b, option_c, option_d, correct_answer, diagram_file
       FROM exam_questions
       ORDER BY id`,
    )
    .all();

  if (!rows || rows.length === 0) {
    throw new Error("No questions found in exam_questions table");
  }

  return rows.map((row) => mapRowToQuestion(row, includeCorrectAnswer));
}

function getQuestionsForExam() {
  return getAllQuestions(false);
}

function getCorrectAnswer(questionId) {
  const row = db
    .prepare("SELECT correct_answer FROM exam_questions WHERE id = ?")
    .get(questionId);
  return row ? row.correct_answer : null;
}

/**
 * Seed the exam_questions table from the legacy questions.json
 * (only when the table is empty). This keeps backwards compatibility.
 */
function seedQuestionsFromFileIfEmpty() {
  try {
    const countRow = db
      .prepare("SELECT COUNT(*) as count FROM exam_questions")
      .get();
    if (countRow.count > 0) {
      return;
    }
  } catch (err) {
    console.error("Unable to check exam_questions table:", err);
    return;
  }

  const filePath = path.join(__dirname, "questions.json");
  if (!fs.existsSync(filePath)) {
    console.warn(
      "questions.json not found; skipping seed of exam_questions table",
    );
    return;
  }

  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const normalized = raw.map((q, idx) => {
      const options = q.options || {};
      return {
        question: q.question || `Question ${idx + 1}`,
        options: {
          A: options.A || options.a || options[0] || "",
          B: options.B || options.b || options[1] || "",
          C: options.C || options.c || options[2] || "",
          D: options.D || options.d || options[3] || "",
        },
        correctAnswer: (q.correctAnswer || q.correct_option || "A")
          .toString()
          .trim()
          .toUpperCase(),
        diagram_file: q.diagram_file || null,
      };
    });

    replaceAllQuestions(normalized);
    console.log(
      `Seeded ${normalized.length} questions from questions.json into exam_questions`,
    );
  } catch (err) {
    console.error("Error seeding questions from legacy questions.json:", err);
  }
}

// Perform seed on module load for compatibility with existing deployments
seedQuestionsFromFileIfEmpty();

module.exports = {
  getQuestionsForExam,
  getCorrectAnswer,
  replaceAllQuestions,
  getAllQuestions,
};
