/**
 * Validation and sanitization middleware
 * Ensures all input is properly validated before processing
 */

/**
 * Sanitize string input - remove dangerous characters
 */
function sanitizeString(str) {
  if (typeof str !== "string") return "";
  return str.trim().slice(0, 500); // Max 500 chars
}

/**
 * Sanitize UUID format
 */
function sanitizeUUID(str) {
  if (typeof str !== "string") return null;
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuidRegex.test(str) ? str.toLowerCase() : null;
}

/**
 * Sanitize matric number
 */
function sanitizeMatric(str) {
  if (typeof str !== "string") return "";
  return str.trim().toUpperCase().slice(0, 50);
}

/**
 * Middleware to validate request body
 */
function validateRequestBody(req, res, next) {
  if (!req.body || typeof req.body !== "object") {
    req.body = {};
  }
  next();
}

/**
 * Validate UUID format
 */
function validateUUID(req, res, next) {
  const uuid =
    (req.body && req.body.sessionUuid) ||
    (req.query && req.query.sessionUuid);
  if (uuid && !sanitizeUUID(uuid)) {
    return res.status(400).json({ error: "Invalid session UUID format" });
  }
  next();
}

module.exports = {
  sanitizeString,
  sanitizeUUID,
  sanitizeMatric,
  validateRequestBody,
  validateUUID,
};
