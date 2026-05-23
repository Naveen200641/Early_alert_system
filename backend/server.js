const express = require('express');
const http = require('http');
const https = require('https');
const WebSocket = require('ws');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const db = require('./config/db');
const outagesModel = require('./models/outages');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = process.env.PORT || 3000;

// Enable CORS and JSON parsing
app.use(cors());
app.use(express.json());

// Serve static frontend assets
app.use(express.static(path.join(__dirname, '../frontend')));

// Helper to hash passwords using node-native crypto
function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

// Active background ping intervals grouped by target ID
const activeIntervals = {};

// ==========================================
// WEBSOCKET BROADCASTER (USER SCOPED)
// ==========================================

/**
 * Broadcasts a live telemetry message only to connected WebSocket clients
 * that are authenticated and match the target user ID.
 */
function broadcastToUser(userId, type, data) {
  const message = JSON.stringify({ type, data });
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN && client.userId === userId) {
      client.send(message);
    }
  });
}

wss.on('connection', (ws) => {
  console.log('🔌 Client connected to live WebSocket updates');
  
  ws.on('message', (messageStr) => {
    try {
      const message = JSON.parse(messageStr);
      const { type, userId } = message;

      if (type === 'auth' && userId) {
        // Bind userId to this specific socket connection
        ws.userId = userId;
        console.log(`🔐 Socket authenticated successfully for user: ${userId}`);

        // Instantly stream user-scoped initial state upon login
        ws.send(JSON.stringify({
          type: 'init',
          data: {
            targets: outagesModel.getUserTargets(userId),
            alerts: outagesModel.getUserAlerts(userId).filter(a => a.active),
            logs: outagesModel.getUserRecentLogs(userId, 30)
          }
        }));
      }
    } catch (err) {
      console.error('Failed to parse WebSocket authentication message:', err);
    }
  });
});

// ==========================================
// BACKGROUND PING POLLER (USER SCOPED)
// ==========================================

/**
 * Performs a real HTTP/HTTPS request to test if a target is online and measure latency.
 */
function probeTarget(target) {
  const urlString = target.url;
  const startTime = Date.now();
  let completed = false;

  const handleResult = (isOnline, responseTime, errorReason = '') => {
    if (completed) return;
    completed = true;

    const status = isOnline ? 'ONLINE' : 'OFFLINE';
    const oldStatus = target.status;

    // Update target status in memory and DB
    const updatedTarget = outagesModel.updateTargetStatus(target.id, status, responseTime);
    if (!updatedTarget) return;

    // Log the ping, scoped to target's owning user
    const log = outagesModel.addLog(target.userId, target.id, target.url, status, responseTime, isOnline ? 0 : 100);
    broadcastToUser(target.userId, 'log', log);

    // Handle alert state transitions
    if (status === 'OFFLINE') {
      const alert = outagesModel.triggerAlert(target.userId, target.id, target.url, target.name, errorReason || 'Ping timeout / connection error');
      if (oldStatus !== 'OFFLINE') {
        broadcastToUser(target.userId, 'alert', alert);
        broadcastToUser(target.userId, 'target-status', updatedTarget);
      }
    } else {
      const resolved = outagesModel.resolveAlert(target.id);
      if (resolved) {
        broadcastToUser(target.userId, 'alert-resolved', resolved);
      }
      if (oldStatus !== 'ONLINE') {
        broadcastToUser(target.userId, 'target-status', updatedTarget);
      }
    }
  };

  try {
    const url = new URL(urlString);
    const clientModule = url.protocol === 'https:' ? 'https' : 'http';
    const netModule = clientModule === 'https' ? https : http;

    const req = netModule.get({
      hostname: url.hostname,
      port: url.port || undefined,
      path: url.pathname + url.search,
      timeout: 4500, // Timeout slightly before the interval
      headers: { 'User-Agent': 'EarlyAlertSystemPoller/1.0' }
    }, (res) => {
      const responseTime = Date.now() - startTime;
      if (res.statusCode >= 400) {
        handleResult(false, responseTime, `HTTP Error ${res.statusCode}`);
      } else {
        handleResult(true, responseTime);
      }
      res.resume();
    });

    req.on('error', (err) => {
      const responseTime = Date.now() - startTime;
      handleResult(false, responseTime, err.message || 'Connection refused');
    });

    req.on('timeout', () => {
      req.destroy();
      handleResult(false, 0, 'Connection Timeout');
    });

  } catch (err) {
    handleResult(false, 0, 'Invalid Host/URL structure');
  }
}

/**
 * Starts a background periodic poller for a target.
 */
function startMonitoring(target) {
  // Clear any existing poller for safety
  if (activeIntervals[target.id]) {
    clearInterval(activeIntervals[target.id]);
  }

  // Run initial probe immediately
  probeTarget(target);

  // Schedule periodic probes
  activeIntervals[target.id] = setInterval(() => {
    const targets = outagesModel.getAllTargets();
    const current = targets.find(t => t.id === target.id);
    if (!current) {
      stopMonitoring(target.id);
      return;
    }
    probeTarget(current);
  }, target.interval);
}

function stopMonitoring(targetId) {
  if (activeIntervals[targetId]) {
    clearInterval(activeIntervals[targetId]);
    delete activeIntervals[targetId];
  }
}

// Start pollers for all configured targets in DB on startup
function initPollers() {
  const targets = outagesModel.getAllTargets();
  console.log(`📡 Initializing background network pollers for ${targets.length} targets...`);
  targets.forEach(target => {
    startMonitoring(target);
  });
}

// ==========================================
// REST EXPRESS ROUTERS (USER SCOPED)
// ==========================================

// AUTH ROUTERS
app.post('/api/auth/signup', (req, res) => {
  const { name, email, password } = req.body;
  if (!email || !password || !name) {
    return res.status(400).json({ error: 'All fields are required.' });
  }

  const users = db.readData('users');
  if (users.some(u => u.email.toLowerCase() === email.toLowerCase())) {
    return res.status(400).json({ error: 'An account with this email already exists.' });
  }

  const newUser = {
    id: Date.now().toString(36) + Math.random().toString(36).substr(2, 4),
    name: name.trim(),
    email: email.trim().toLowerCase(),
    password: hashPassword(password)
  };

  users.push(newUser);
  db.writeData('users', users);
  
  res.status(201).json({ success: true, message: 'Account created successfully.' });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const users = db.readData('users');
  const user = users.find(u => u.email.toLowerCase() === email.toLowerCase());

  if (!user || user.password !== hashPassword(password)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  res.json({
    success: true,
    user: {
      id: user.id, // Return ID for dashboard isolation
      name: user.name,
      email: user.email
    }
  });
});

// MONITORING TARGETS ROUTERS (USER SCOPED)
app.get('/api/targets', (req, res) => {
  const userId = req.headers['x-user-id'];
  if (!userId) return res.status(401).json({ error: 'Unauthorized user context.' });
  res.json(outagesModel.getUserTargets(userId));
});

app.post('/api/targets', (req, res) => {
  const userId = req.headers['x-user-id'];
  if (!userId) return res.status(401).json({ error: 'Unauthorized user context.' });

  const { url, name, interval } = req.body;
  if (!url) {
    return res.status(400).json({ error: 'Target URL/address is required.' });
  }

  try {
    const target = outagesModel.addTarget(userId, url, name, interval);
    startMonitoring(target);
    broadcastToUser(userId, 'target-added', target);
    res.status(201).json(target);
  } catch (err) {
    res.status(500).json({ error: 'Failed to create and schedule target.' });
  }
});

app.delete('/api/targets/:id', (req, res) => {
  const userId = req.headers['x-user-id'];
  if (!userId) return res.status(401).json({ error: 'Unauthorized user context.' });

  const { id } = req.params;
  const deleted = outagesModel.deleteTarget(id, userId);
  if (deleted) {
    stopMonitoring(id);
    broadcastToUser(userId, 'target-deleted', id);
    res.json({ success: true, message: 'Target monitoring stopped and deleted.' });
  } else {
    res.status(404).json({ error: 'Target not found or unauthorized.' });
  }
});

// ALERTS & TELEMETRY LOGS ROUTERS (USER SCOPED)
app.get('/api/alerts', (req, res) => {
  const userId = req.headers['x-user-id'];
  if (!userId) return res.status(401).json({ error: 'Unauthorized user context.' });
  res.json(outagesModel.getUserAlerts(userId));
});

app.get('/api/logs', (req, res) => {
  const userId = req.headers['x-user-id'];
  if (!userId) return res.status(401).json({ error: 'Unauthorized user context.' });
  res.json(outagesModel.getUserRecentLogs(userId, 50));
});

// Fallback: serve home.html for root path or single page app routing
app.get('*any', (req, res, next) => {
  if (req.path.startsWith('/api')) {
    return next();
  }
  res.sendFile(path.join(__dirname, '../frontend/pages/home.html'));
});

// Start the integrated HTTP and WebSockets Server
server.listen(PORT, () => {
  console.log(`🚀 Early Alert Server running on http://localhost:${PORT}`);
  initPollers();
});
