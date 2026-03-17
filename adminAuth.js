/**
 * Admin Authentication Middleware
 * Validates X-Admin-Password header against environment variable
 */

function adminAuth(req, res, next) {
  // Check header (case-insensitive) or body for backward compatibility
  const adminPassword =
    req.headers["x-admin-password"] ||
    req.headers["x-admin-token"] ||
    (req.body && req.body.adminToken);

  if (!adminPassword) {
    return res.status(401).json({
      success: false,
      error: "Admin authentication required",
      message: "Missing X-Admin-Password header",
    });
  }

  const expectedPassword = process.env.ADMIN_PASSWORD || "admin@123";

  if (adminPassword !== expectedPassword) {
    return res.status(403).json({
      success: false,
      error: "Invalid admin password",
      message: "Authentication failed",
    });
  }

  // Authentication successful, proceed
  next();
}

module.exports = adminAuth;
