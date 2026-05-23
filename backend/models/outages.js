const db = require('../config/db');

// Helper to generate simple unique IDs
function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
}

// ==========================================
// TARGET MANAGEMENT
// ==========================================

function getAllTargets() {
  return db.readData('targets');
}

function addTarget(url, name, interval = 5000) {
  const targets = getAllTargets();
  
  // Clean up URL: ensure it starts with http:// or https:// if it looks like a domain name
  let cleanUrl = url.trim();
  if (!/^https?:\/\//i.test(cleanUrl) && !/^[0-9.]+$/.test(cleanUrl)) {
    cleanUrl = 'https://' + cleanUrl;
  }

  const newTarget = {
    id: generateId(),
    name: name ? name.trim() : cleanUrl,
    url: cleanUrl,
    status: 'UNKNOWN',
    lastChecked: null,
    lastResponseTime: null,
    interval: parseInt(interval, 10) || 5000
  };

  targets.push(newTarget);
  db.writeData('targets', targets);
  return newTarget;
}

function deleteTarget(id) {
  let targets = getAllTargets();
  const targetToDelete = targets.find(t => t.id === id);
  if (!targetToDelete) return false;

  targets = targets.filter(t => t.id !== id);
  db.writeData('targets', targets);

  // Also clean up any active alerts or logs associated with this target
  let alerts = db.readData('alerts');
  alerts = alerts.filter(a => a.targetId !== id);
  db.writeData('alerts', alerts);

  let logs = db.readData('logs');
  logs = logs.filter(l => l.targetId !== id);
  db.writeData('logs', logs);

  return true;
}

function updateTargetStatus(id, status, responseTime) {
  const targets = getAllTargets();
  const target = targets.find(t => t.id === id);
  if (!target) return null;

  target.status = status;
  target.lastChecked = new Date().toISOString();
  target.lastResponseTime = responseTime;

  db.writeData('targets', targets);
  return target;
}

// ==========================================
// PING TELEMETRY LOGS
// ==========================================

function addLog(targetId, url, status, responseTime, packetLoss = 0) {
  const logs = db.readData('logs');
  const newLog = {
    id: generateId(),
    targetId,
    url,
    timestamp: new Date().toISOString(),
    status,
    responseTime,
    packetLoss
  };

  logs.push(newLog);

  // Keep logs bounded to avoid massive JSON file growth (e.g. limit to last 200 logs)
  if (logs.length > 200) {
    logs.shift();
  }

  db.writeData('logs', logs);
  return newLog;
}

function getRecentLogs(limit = 50) {
  const logs = db.readData('logs');
  return logs.slice(-limit).reverse();
}

// ==========================================
// ALERT MANAGEMENT
// ==========================================

function getAllAlerts() {
  return db.readData('alerts');
}

/**
 * Creates an outage alert for a target if one is not already active.
 */
function triggerAlert(targetId, url, name, reason = 'Ping timeout') {
  const alerts = getAllAlerts();
  
  // Check if there is already an active alert for this target
  const activeAlert = alerts.find(a => a.targetId === targetId && a.active);
  if (activeAlert) {
    return activeAlert; // Already alerted, do not duplicate
  }

  const newAlert = {
    id: generateId(),
    targetId,
    url,
    name,
    reason,
    createdAt: new Date().toISOString(),
    resolvedAt: null,
    active: true
  };

  alerts.push(newAlert);
  db.writeData('alerts', alerts);
  return newAlert;
}

/**
 * Resolves an active outage alert when the target comes back online.
 */
function resolveAlert(targetId) {
  const alerts = getAllAlerts();
  const activeAlert = alerts.find(a => a.targetId === targetId && a.active);
  if (!activeAlert) {
    return null; // No active alert to resolve
  }

  activeAlert.active = false;
  activeAlert.resolvedAt = new Date().toISOString();

  db.writeData('alerts', alerts);
  return activeAlert;
}

module.exports = {
  getAllTargets,
  addTarget,
  deleteTarget,
  updateTargetStatus,
  addLog,
  getRecentLogs,
  getAllAlerts,
  triggerAlert,
  resolveAlert
};
