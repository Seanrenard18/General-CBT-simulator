/**
 * Exam Sessions Service - Single attempt per student logic
 * Manages exam_sessions table for session tracking and validation
 */

const db = require("../database");
const { v4: uuidv4 } = require("uuid");

/**
 * Create a new exam session (single attempt per student)
 */
function createExamSession(studentMatric, studentName, examId) {
  try {
    // Check if student already has an active session for this exam
    const existingSession = db
      .prepare(
        `SELECT id, session_uuid, status FROM exam_sessions 
       WHERE student_matric = ? AND exam_id = ?`,
      )
      .get(studentMatric, examId);

    if (existingSession) {
      // If previous session exists but is expired, allow new one
      const isExpired = existingSession.status === "expired";
      if (!isExpired) {
        throw new Error(
          `Student already has an active session for this exam. Session: ${existingSession.session_uuid}`,
        );
      }
    }

    const id = uuidv4();
    const sessionUuid = uuidv4();
    const createdAt = new Date().toISOString();

    db.prepare(
      `INSERT INTO exam_sessions (id, student_matric, student_name, exam_id, session_uuid, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      studentMatric,
      studentName,
      examId,
      sessionUuid,
      "pending",
      createdAt,
    );

    return {
      id,
      student_matric: studentMatric,
      student_name: studentName,
      exam_id: examId,
      session_uuid: sessionUuid,
      status: "pending",
      created_at: createdAt,
    };
  } catch (error) {
    console.error("Error creating exam session:", error);
    throw error;
  }
}

/**
 * Activate an exam session
 */
function activateExamSession(sessionUuid) {
  try {
    const session = db
      .prepare(`SELECT id FROM exam_sessions WHERE session_uuid = ?`)
      .get(sessionUuid);

    if (!session) {
      throw new Error(`Session not found: ${sessionUuid}`);
    }

    db.prepare(
      `UPDATE exam_sessions SET status = ?, start_time = ?, last_seen_at = ? WHERE session_uuid = ?`,
    ).run(
      "active",
      new Date().toISOString(),
      new Date().toISOString(),
      sessionUuid,
    );

    return getExamSessionByUuid(sessionUuid);
  } catch (error) {
    console.error("Error activating exam session:", error);
    throw error;
  }
}

/**
 * Validate exam session exists and is active
 */
function validateExamSession(sessionUuid) {
  try {
    const session = db
      .prepare(
        `SELECT id, student_matric, student_name, exam_id, status, start_time FROM exam_sessions 
       WHERE session_uuid = ?`,
      )
      .get(sessionUuid);

    if (!session) {
      return { valid: false, error: "Session not found" };
    }

    if (session.status === "submitted") {
      return { valid: false, error: "Exam already submitted" };
    }

    if (session.status === "expired") {
      return { valid: false, error: "Session expired" };
    }

    if (session.status === "locked") {
      return { valid: false, error: "Session locked" };
    }

    return { valid: true, session };
  } catch (error) {
    console.error("Error validating exam session:", error);
    return { valid: false, error: "Failed to validate session" };
  }
}

/**
 * Update last seen timestamp (heartbeat)
 */
function updateSessionHeartbeat(sessionUuid) {
  try {
    db.prepare(
      `UPDATE exam_sessions SET last_seen_at = ? WHERE session_uuid = ?`,
    ).run(new Date().toISOString(), sessionUuid);
  } catch (error) {
    console.error("Error updating session heartbeat:", error);
    // Don't throw - this is not critical
  }
}

/**
 * Mark session as disconnected
 */
function markSessionDisconnected(sessionUuid) {
  try {
    db.prepare(
      `UPDATE exam_sessions SET status = ?, disconnect_time = ? WHERE session_uuid = ?`,
    ).run("disconnected", new Date().toISOString(), sessionUuid);

    return getExamSessionByUuid(sessionUuid);
  } catch (error) {
    console.error("Error marking session disconnected:", error);
    throw error;
  }
}

/**
 * Mark session as submitted
 */
function markSessionSubmitted(sessionUuid) {
  try {
    db.prepare(
      `UPDATE exam_sessions SET status = ? WHERE session_uuid = ?`,
    ).run("submitted", sessionUuid);

    return getExamSessionByUuid(sessionUuid);
  } catch (error) {
    console.error("Error marking session submitted:", error);
    throw error;
  }
}

/**
 * Mark session as expired
 */
function markSessionExpired(sessionUuid) {
  try {
    db.prepare(
      `UPDATE exam_sessions SET status = ? WHERE session_uuid = ?`,
    ).run("expired", sessionUuid);

    return getExamSessionByUuid(sessionUuid);
  } catch (error) {
    console.error("Error marking session expired:", error);
    throw error;
  }
}

/**
 * Mark session as locked
 */
function markSessionLocked(sessionUuid) {
  try {
    db.prepare(
      `UPDATE exam_sessions SET status = ? WHERE session_uuid = ?`,
    ).run("locked", sessionUuid);

    return getExamSessionByUuid(sessionUuid);
  } catch (error) {
    console.error("Error marking session locked:", error);
    throw error;
  }
}

/**
 * Get exam session by UUID
 */
function getExamSessionByUuid(sessionUuid) {
  try {
    return db
      .prepare(`SELECT * FROM exam_sessions WHERE session_uuid = ?`)
      .get(sessionUuid);
  } catch (error) {
    console.error("Error fetching exam session:", error);
    throw error;
  }
}

/**
 * Get exam session by ID
 */
function getExamSessionById(sessionId) {
  try {
    return db
      .prepare(`SELECT * FROM exam_sessions WHERE id = ?`)
      .get(sessionId);
  } catch (error) {
    console.error("Error fetching exam session:", error);
    throw error;
  }
}

/**
 * Check if student can attempt exam
 */
function canStudentAttemptExam(studentMatric, examId) {
  try {
    const session = db
      .prepare(
        `SELECT id, status FROM exam_sessions 
       WHERE student_matric = ? AND exam_id = ?
       LIMIT 1`,
      )
      .get(studentMatric, examId);

    if (!session) {
      return { allowed: true, reason: null };
    }

    // Allow if session is expired
    if (session.status === "expired") {
      return { allowed: true, reason: null };
    }

    return {
      allowed: false,
      reason: `Student already has a ${session.status} session for this exam`,
    };
  } catch (error) {
    console.error("Error checking student attempt:", error);
    throw error;
  }
}

/**
 * Get all sessions for a student
 */
function getStudentSessions(studentMatric) {
  try {
    return db
      .prepare(
        `SELECT * FROM exam_sessions WHERE student_matric = ? ORDER BY created_at DESC`,
      )
      .all(studentMatric);
  } catch (error) {
    console.error("Error fetching student sessions:", error);
    throw error;
  }
}

/**
 * Get all sessions for an exam
 */
function getExamSessions(examId) {
  try {
    return db
      .prepare(
        `SELECT id, student_matric, student_name, status, start_time, created_at 
       FROM exam_sessions WHERE exam_id = ? ORDER BY created_at DESC`,
      )
      .all(examId);
  } catch (error) {
    console.error("Error fetching exam sessions:", error);
    throw error;
  }
}

module.exports = {
  createExamSession,
  activateExamSession,
  validateExamSession,
  updateSessionHeartbeat,
  markSessionDisconnected,
  markSessionSubmitted,
  markSessionExpired,
  markSessionLocked,
  getExamSessionByUuid,
  getExamSessionById,
  canStudentAttemptExam,
  getStudentSessions,
  getExamSessions,
};
