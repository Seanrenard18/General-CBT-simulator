/**
 * app.js - Shared frontend utilities
 */

const API_BASE =
  window.CBT_API_BASE ||
  (window.location.hostname === "localhost"
    ? "http://localhost:3000"
    : "https://operating-system-cys-312-cbt-backend.onrender.com");

const API_URL = `${API_BASE}/api`;

async function apiCall(endpoint, method = "GET", body = null, headers = {}) {
  const options = {
    method,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  };

  if (body !== null) {
    options.body = JSON.stringify(body);
  }

  const response = await fetch(`${API_URL}${endpoint}`, options);
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || `HTTP ${response.status}`);
  }

  return data;
}

function formatTime(seconds) {
  const safeSeconds = Math.max(0, Number(seconds || 0));
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

window.CBT = {
  API_BASE,
  API_URL,
  apiCall,
  formatTime,
};
