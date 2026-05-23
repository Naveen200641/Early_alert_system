const db = require('../config/db');

// Helper to generate simple unique IDs
function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
}

// ==========================================
// TARGET MANAGEMENT (USER SCOPED)
// ==========================================

function getAllTargets() {
  return db.readData('targets');
}

function getUserTargets(userId) {
  const targets = getAllTargets();
  return targets.filter(t => t.userId === userId);
}

function addTarget(userId, url, name, interval = 5000) {
  const targets = getAllTargets();
  
  // Clean up URL: ensure it starts with http:// or https:// if it looks like a domain name
  let cleanUrl = url.trim();
  if (!/^https?:\/\//i.test(cleanUrl) && !/^[0-9.]+$/.test(cleanUrl)) {
    cleanUrl = 'https://' + cleanUrl;
  }

  const newTarget = {
    id: generateId(),
    userId, // Scoped to the creating user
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

function deleteTarget(id, userId) {
  let targets = getAllTargets();
  const targetToDelete = targets.find(t => t.id === id && t.userId === userId);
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
// PING TELEMETRY LOGS (USER SCOPED)
// ==========================================

function addLog(userId, targetId, url, status, responseTime, packetLoss = 0) {
  const logs = db.readData('logs');
  const newLog = {
    id: generateId(),
    userId, // Scoped
    targetId,
    url,
    timestamp: new Date().toISOString(),
    status,
    responseTime,
    packetLoss
  };

  logs.push(newLog);

  // Bounded telemetry array limits
  if (logs.length > 1000) {
    logs.shift();
  }

  db.writeData('logs', logs);
  return newLog;
}

function getUserRecentLogs(userId, limit = 50) {
  const logs = db.readData('logs');
  return logs.filter(l => l.userId === userId).slice(-limit).reverse();
}

// ==========================================
// ALERT MANAGEMENT (USER SCOPED)
// ==========================================

function getAllAlerts() {
  return db.readData('alerts');
}

function getUserAlerts(userId) {
  const alerts = getAllAlerts();
  return alerts.filter(a => a.userId === userId);
}

/**
 * Creates an outage alert for a user target if one is not already active.
 */
function triggerAlert(userId, targetId, url, name, reason = 'Ping timeout') {
  const alerts = getAllAlerts();
  
  // Check if there is already an active alert for this target
  const activeAlert = alerts.find(a => a.targetId === targetId && a.active);
  if (activeAlert) {
    return activeAlert;
  }

  const newAlert = {
    id: generateId(),
    userId, // Scoped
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
    return null;
  }

  activeAlert.active = false;
  activeAlert.resolvedAt = new Date().toISOString();

  db.writeData('alerts', alerts);
  return activeAlert;
}

module.exports = {
  getAllTargets,
  getUserTargets,
  addTarget,
  deleteTarget,
  updateTargetStatus,
  addLog,
  getUserRecentLogs,
  getAllAlerts,
  getUserAlerts,
  triggerAlert,
  resolveAlert
};
