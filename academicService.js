/**
 * Academic Services - Database operations for departments, levels, courses
 */

const db = require("../database");
const { v4: uuidv4 } = require("uuid");

/**
 * Create a new department
 */
function createDepartment(name, code) {
  try {
    const id = uuidv4();
    const created_at = new Date().toISOString();

    db.prepare(
      `INSERT INTO departments (id, name, code, created_at)
       VALUES (?, ?, ?, ?)`,
    ).run(id, name, code, created_at);

    return { id, name, code, created_at };
  } catch (error) {
    if (error.message.includes("UNIQUE constraint failed")) {
      throw new Error(
        `Department with name "${name}" or code "${code}" already exists`,
      );
    }
    throw error;
  }
}

/**
 * Get all departments
 */
function getAllDepartments() {
  try {
    return db
      .prepare(
        "SELECT id, name, code, created_at FROM departments ORDER BY name",
      )
      .all();
  } catch (error) {
    console.error("Error fetching departments:", error);
    throw error;
  }
}

/**
 * Get department by ID
 */
function getDepartmentById(id) {
  try {
    return db
      .prepare(
        "SELECT id, name, code, created_at FROM departments WHERE id = ?",
      )
      .get(id);
  } catch (error) {
    console.error("Error fetching department:", error);
    throw error;
  }
}

/**
 * Create a new level
 */
function createLevel(name, code) {
  try {
    const id = uuidv4();
    const created_at = new Date().toISOString();

    db.prepare(
      `INSERT INTO levels (id, name, code, created_at)
       VALUES (?, ?, ?, ?)`,
    ).run(id, name, code, created_at);

    return { id, name, code, created_at };
  } catch (error) {
    if (error.message.includes("UNIQUE constraint failed")) {
      throw new Error(
        `Level with name "${name}" or code "${code}" already exists`,
      );
    }
    throw error;
  }
}

/**
 * Get all levels
 */
function getAllLevels() {
  try {
    return db
      .prepare("SELECT id, name, code, created_at FROM levels ORDER BY name")
      .all();
  } catch (error) {
    console.error("Error fetching levels:", error);
    throw error;
  }
}

/**
 * Get level by ID
 */
function getLevelById(id) {
  try {
    return db
      .prepare("SELECT id, name, code, created_at FROM levels WHERE id = ?")
      .get(id);
  } catch (error) {
    console.error("Error fetching level:", error);
    throw error;
  }
}

/**
 * Create a new course
 */
function createCourse(
  departmentId,
  levelId,
  courseCode,
  courseTitle,
  semester,
) {
  try {
    // Validate department and level exist
    const dept = getDepartmentById(departmentId);
    const level = getLevelById(levelId);

    if (!dept)
      throw new Error(`Department with ID "${departmentId}" not found`);
    if (!level) throw new Error(`Level with ID "${levelId}" not found`);

    const id = uuidv4();
    const created_at = new Date().toISOString();

    db.prepare(
      `INSERT INTO courses (id, department_id, level_id, course_code, course_title, semester, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      departmentId,
      levelId,
      courseCode,
      courseTitle,
      semester || null,
      created_at,
    );

    return {
      id,
      department_id: departmentId,
      level_id: levelId,
      course_code: courseCode,
      course_title: courseTitle,
      semester: semester || null,
      created_at,
    };
  } catch (error) {
    if (error.message.includes("UNIQUE constraint failed")) {
      throw new Error("Course code already exists for this department/level");
    }
    throw error;
  }
}

/**
 * Get all courses
 */
function getAllCourses() {
  try {
    return db
      .prepare(
        `SELECT 
         c.id, c.department_id, c.level_id, c.course_code, c.course_title, c.semester, c.created_at,
         d.name as department_name, d.code as department_code,
         l.name as level_name, l.code as level_code
       FROM courses c
       LEFT JOIN departments d ON c.department_id = d.id
       LEFT JOIN levels l ON c.level_id = l.id
       ORDER BY d.name, l.name, c.course_code`,
      )
      .all();
  } catch (error) {
    console.error("Error fetching courses:", error);
    throw error;
  }
}

/**
 * Get course by ID
 */
function getCourseById(id) {
  try {
    return db
      .prepare(
        `SELECT 
         c.id, c.department_id, c.level_id, c.course_code, c.course_title, c.semester, c.created_at,
         d.name as department_name, d.code as department_code,
         l.name as level_name, l.code as level_code
       FROM courses c
       LEFT JOIN departments d ON c.department_id = d.id
       LEFT JOIN levels l ON c.level_id = l.id
       WHERE c.id = ?`,
      )
      .get(id);
  } catch (error) {
    console.error("Error fetching course:", error);
    throw error;
  }
}

/**
 * Update course title
 */
function updateCourseTitle(courseId, courseTitle) {
  try {
    const course = getCourseById(courseId);
    if (!course) throw new Error(`Course with ID "${courseId}" not found`);

    db.prepare(`UPDATE courses SET course_title = ? WHERE id = ?`).run(
      courseTitle,
      courseId,
    );

    return getCourseById(courseId);
  } catch (error) {
    console.error("Error updating course title:", error);
    throw error;
  }
}

/**
 * Update course code
 */
function updateCourseCode(courseId, courseCode) {
  try {
    const course = getCourseById(courseId);
    if (!course) throw new Error(`Course with ID "${courseId}" not found`);

    db.prepare(`UPDATE courses SET course_code = ? WHERE id = ?`).run(
      courseCode,
      courseId,
    );

    return getCourseById(courseId);
  } catch (error) {
    if (error.message.includes("UNIQUE constraint failed")) {
      throw new Error("Course code already exists for this department/level");
    }
    console.error("Error updating course code:", error);
    throw error;
  }
}

/**
 * Assign department to course
 */
function assignDepartmentToCourse(courseId, departmentId) {
  try {
    const course = getCourseById(courseId);
    if (!course) throw new Error(`Course with ID "${courseId}" not found`);

    const dept = getDepartmentById(departmentId);
    if (!dept)
      throw new Error(`Department with ID "${departmentId}" not found`);

    db.prepare(`UPDATE courses SET department_id = ? WHERE id = ?`).run(
      departmentId,
      courseId,
    );

    return getCourseById(courseId);
  } catch (error) {
    if (error.message.includes("UNIQUE constraint failed")) {
      throw new Error("Course code already exists for this department/level");
    }
    console.error("Error assigning department:", error);
    throw error;
  }
}

/**
 * Assign level to course
 */
function assignLevelToCourse(courseId, levelId) {
  try {
    const course = getCourseById(courseId);
    if (!course) throw new Error(`Course with ID "${courseId}" not found`);

    const level = getLevelById(levelId);
    if (!level) throw new Error(`Level with ID "${levelId}" not found`);

    db.prepare(`UPDATE courses SET level_id = ? WHERE id = ?`).run(
      levelId,
      courseId,
    );

    return getCourseById(courseId);
  } catch (error) {
    if (error.message.includes("UNIQUE constraint failed")) {
      throw new Error("Course code already exists for this department/level");
    }
    console.error("Error assigning level:", error);
    throw error;
  }
}

/**
 * Link exam to course (updates exam_config)
 */
function linkExamToCourse(courseId) {
  try {
    const course = getCourseById(courseId);
    if (!course) throw new Error(`Course with ID "${courseId}" not found`);

    // Update the first exam config record with this course_id
    db.prepare(`UPDATE exam_config SET course_id = ? WHERE id = 1`).run(
      courseId,
    );

    return {
      status: "success",
      message: `Exam linked to course: ${course.course_code}`,
      course,
    };
  } catch (error) {
    console.error("Error linking exam to course:", error);
    throw error;
  }
}

/**
 * Get current exam course details
 */
function getExamCourseInfo() {
  try {
    const examConfig = db
      .prepare("SELECT course_id FROM exam_config WHERE id = 1")
      .get();

    if (!examConfig || !examConfig.course_id) {
      return null;
    }

    return getCourseById(examConfig.course_id);
  } catch (error) {
    console.error("Error fetching exam course info:", error);
    throw error;
  }
}

module.exports = {
  createDepartment,
  getAllDepartments,
  getDepartmentById,
  createLevel,
  getAllLevels,
  getLevelById,
  createCourse,
  getAllCourses,
  getCourseById,
  updateCourseTitle,
  updateCourseCode,
  assignDepartmentToCourse,
  assignLevelToCourse,
  linkExamToCourse,
  getExamCourseInfo,
};
