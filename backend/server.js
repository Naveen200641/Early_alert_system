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
// WEBSOCKET BROADCASTER
// ==========================================

function broadcast(type, data) {
  const message = JSON.stringify({ type, data });
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

wss.on('connection', (ws) => {
  console.log('🔌 Client connected to live WebSocket updates');
  
  // Instantly send initial state to the client upon connecting
  ws.send(JSON.stringify({
    type: 'init',
    data: {
      targets: outagesModel.getAllTargets(),
      alerts: outagesModel.getAllAlerts().filter(a => a.active),
      logs: outagesModel.getRecentLogs(30)
    }
  }));
});

// ==========================================
// BACKGROUND PING POLLER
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

    // Log the ping
    const log = outagesModel.addLog(target.id, target.url, status, responseTime, isOnline ? 0 : 100);
    broadcast('log', log);

    // Handle alert state transitions
    if (status === 'OFFLINE') {
      const alert = outagesModel.triggerAlert(target.id, target.url, target.name, errorReason || 'Ping timeout / connection error');
      if (oldStatus !== 'OFFLINE') {
        broadcast('alert', alert);
        broadcast('target-status', updatedTarget);
      }
    } else {
      const resolved = outagesModel.resolveAlert(target.id);
      if (resolved) {
        broadcast('alert-resolved', resolved);
      }
      if (oldStatus !== 'ONLINE') {
        broadcast('target-status', updatedTarget);
      }
    }
  };

  try {
    const url = new URL(urlString);
    const clientModule = url.protocol === 'https:' ? https : http;

    const req = clientModule.get({
      hostname: url.hostname,
      port: url.port || undefined,
      path: url.pathname + url.search,
      timeout: 4500, // Timeout slightly before the interval
      headers: { 'User-Agent': 'EarlyAlertSystemPoller/1.0' }
    }, (res) => {
      const responseTime = Date.now() - startTime;
      // HTTP Status >= 400 indicates system failure/outage
      if (res.statusCode >= 400) {
        handleResult(false, responseTime, `HTTP Error ${res.statusCode}`);
      } else {
        handleResult(true, responseTime);
      }
      // Consume response data to free up memory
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
    // Malformed URL or host resolving failure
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
    // Re-load target to make sure it wasn't deleted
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

// Start pollers for all configured targets on startup
function initPollers() {
  const targets = outagesModel.getAllTargets();
  console.log(`📡 Initializing background network pollers for ${targets.length} targets...`);
  targets.forEach(target => {
    startMonitoring(target);
  });
}

// ==========================================
// REST EXPRESS ROUTERS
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
    id: Date.now().toString(36),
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
      name: user.name,
      email: user.email
    }
  });
});

// MONITORING TARGETS ROUTERS
app.get('/api/targets', (req, res) => {
  res.json(outagesModel.getAllTargets());
});

app.post('/api/targets', (req, res) => {
  const { url, name, interval } = req.body;
  if (!url) {
    return res.status(400).json({ error: 'Target URL/address is required.' });
  }

  try {
    const target = outagesModel.addTarget(url, name, interval);
    startMonitoring(target);
    broadcast('target-added', target);
    res.status(201).json(target);
  } catch (err) {
    res.status(500).json({ error: 'Failed to create and schedule target.' });
  }
});

app.delete('/api/targets/:id', (req, res) => {
  const { id } = req.params;
  const deleted = outagesModel.deleteTarget(id);
  if (deleted) {
    stopMonitoring(id);
    broadcast('target-deleted', id);
    res.json({ success: true, message: 'Target monitoring stopped and deleted.' });
  } else {
    res.status(404).json({ error: 'Target not found.' });
  }
});

// ALERTS & TELEMETRY LOGS ROUTERS
app.get('/api/alerts', (req, res) => {
  res.json(outagesModel.getAllAlerts());
});

app.get('/api/logs', (req, res) => {
  res.json(outagesModel.getRecentLogs(50));
});

// Fallback: serve home.html for root path or single page app routing
app.get('*any', (req, res, next) => {
  // If request is an API request, return 404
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
