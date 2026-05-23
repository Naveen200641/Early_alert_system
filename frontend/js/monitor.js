// Check authentication status immediately
const loggedInUser = localStorage.getItem('user');
let userId = null;
let userObj = null;

if (!loggedInUser) {
  window.location.href = 'login.html';
} else {
  userObj = JSON.parse(loggedInUser);
  userId = userObj.id;
  document.addEventListener('DOMContentLoaded', () => {
    const userBadge = document.getElementById('userBadge');
    if (userBadge) {
      userBadge.innerText = `👤 ${userObj.name}`;
    }
  });
}

let socket;
let responseChart;
const maxChartPoints = 25;

// Cohesive neon colors for multi-website graph representation
const colors = [
  { border: '#00f2fe', bg: 'rgba(0, 242, 254, 0.05)' }, // Neon Cyan
  { border: '#9d4edd', bg: 'rgba(157, 78, 221, 0.05)' }, // Neon Purple
  { border: '#00f5a0', bg: 'rgba(0, 245, 160, 0.05)' }, // Neon Green
  { border: '#ffb703', bg: 'rgba(255, 183, 3, 0.05)' },  // Neon Yellow
  { border: '#ff3366', bg: 'rgba(255, 51, 102, 0.05)' }  // Neon Red
];

// Map of last known latencies of all active targets
const lastLatencies = {};

// Local state: list of all active targets
let allTargets = [];

// ==========================================
// INITIALIZE RESPONSIVE MULTI-LINE CHART
// ==========================================
function initChart() {
  const ctx = document.getElementById('responseChart').getContext('2d');
  
  responseChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: [],
      datasets: [] // Dynamic datasets added for each target concurrently
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: true,
          position: 'top',
          labels: {
            color: '#8a99ad',
            font: { family: 'Space Grotesk', size: 11 }
          }
        }
      },
      scales: {
        x: {
          display: true,
          grid: { display: false },
          ticks: { color: '#8a99ad', font: { family: 'Space Grotesk' } }
        },
        y: {
          beginAtZero: true,
          grid: { color: 'rgba(255, 255, 255, 0.05)' },
          ticks: { color: '#8a99ad', font: { family: 'Space Grotesk' } }
        }
      }
    }
  });
}

// Helper to get or dynamically create a dataset for a target in ChartJS
function getOrCreateDataset(targetId, targetName) {
  if (!responseChart) return null;

  let dataset = responseChart.data.datasets.find(ds => ds.id === targetId);
  if (!dataset) {
    const index = responseChart.data.datasets.length;
    const color = colors[index % colors.length];

    dataset = {
      id: targetId,
      label: targetName,
      data: Array(responseChart.data.labels.length).fill(null), // Pad with nulls to match X-axis length
      borderColor: color.border,
      borderWidth: 2,
      backgroundColor: color.bg,
      tension: 0.4,
      fill: true,
      pointBackgroundColor: color.border,
      pointBorderColor: '#ffffff',
      pointRadius: 0,
      pointHoverRadius: 5
    };
    responseChart.data.datasets.push(dataset);
    responseChart.update();
  }
  return dataset;
}

// ==========================================
// WEBSOCKET TELEMETRY CONNECTOR
// ==========================================
function connectWebSocket() {
  const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${wsProtocol}//${window.location.host}`;
  
  socket = new WebSocket(wsUrl);

  socket.onopen = () => {
    // Authenticate WebSockets connection immediately with User ID
    if (userId) {
      socket.send(JSON.stringify({ type: 'auth', userId: userId }));
    }
    logTerminal('🟢 Connection established with live alert engine.');
  };

  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    const { type, data } = message;

    switch (type) {
      case 'init':
        handleInitState(data);
        break;
      case 'log':
        handleLiveLog(data);
        break;
      case 'alert':
        handleLiveAlert(data);
        break;
      case 'alert-resolved':
        handleAlertResolved(data);
        break;
      case 'target-added':
        appendTargetToList(data);
        break;
      case 'target-deleted':
        removeTargetFromList(data);
        break;
      case 'target-status':
        updateTargetStatusInList(data);
        break;
    }
  };

  socket.onclose = () => {
    logTerminal('🔴 Socket connection severed. Retrying in 5 seconds...');
    setTimeout(connectWebSocket, 5000);
  };
}

// ==========================================
// TELEMETRY LOG HANDLERS
// ==========================================

function handleInitState(state) {
  // Clear lists
  document.getElementById('alertsList').innerHTML = '';
  document.getElementById('log').innerHTML = '';

  // Initialize targets local state
  allTargets = state.targets;
  renderTargets();

  // Populate Active Alerts
  state.alerts.forEach(renderAlert);

  // Clear chart and reconstruct history
  if (responseChart) {
    responseChart.data.labels = [];
    responseChart.data.datasets = [];
  }

  // Prepopulate last known latencies
  state.targets.forEach(t => {
    lastLatencies[t.id] = t.lastResponseTime;
  });

  // Sort logs chronologically to draw the chart lines in order
  const sortedLogs = [...state.logs].reverse();

  sortedLogs.forEach(log => {
    const time = new Date(log.timestamp).toLocaleTimeString();
    
    // Log in terminal
    if (log.status === 'ONLINE') {
      logTerminal(`✅ ${time} | ${log.url} | Ping: ${log.responseTime}ms`);
    } else {
      logTerminal(`❌ ${time} | ${log.url} | Target Down/Timeout`, true);
    }

    const latency = log.status === 'ONLINE' ? log.responseTime : null;
    lastLatencies[log.targetId] = latency;

    if (responseChart) {
      // Find friendly name
      const target = state.targets.find(t => t.id === log.targetId);
      const targetName = target ? target.name : log.url;
      getOrCreateDataset(log.targetId, targetName);

      // Check if X label exists
      if (responseChart.data.labels[responseChart.data.labels.length - 1] !== time) {
        responseChart.data.labels.push(time);
        
        responseChart.data.datasets.forEach(ds => {
          const val = ds.id === log.targetId ? latency : (lastLatencies[ds.id] !== undefined ? lastLatencies[ds.id] : null);
          ds.data.push(val);
        });
      } else {
        // Just update point
        const ds = responseChart.data.datasets.find(d => d.id === log.targetId);
        if (ds) {
          ds.data[ds.data.length - 1] = latency;
        }
      }
    }
  });

  // Limit points
  if (responseChart && responseChart.data.labels.length > maxChartPoints) {
    const overflow = responseChart.data.labels.length - maxChartPoints;
    responseChart.data.labels = responseChart.data.labels.slice(overflow);
    responseChart.data.datasets.forEach(ds => {
      ds.data = ds.data.slice(overflow);
    });
  }

  if (responseChart) responseChart.update();

  updateSystemStateCards(state.targets, state.alerts.length);
}

function handleLiveLog(log) {
  const time = new Date(log.timestamp).toLocaleTimeString();
  const latency = log.status === 'ONLINE' ? log.responseTime : null;
  
  lastLatencies[log.targetId] = latency;

  // Retrieve friendly target name and update status in local targets array
  const target = allTargets.find(t => t.id === log.targetId);
  if (target) {
    target.status = log.status;
    target.lastResponseTime = log.status === 'ONLINE' ? log.responseTime : null;
    renderTargets();
  }

  const targetName = target ? target.name : log.url;

  if (log.status === 'ONLINE') {
    logTerminal(`✅ ${time} | ${targetName} | Ping: ${log.responseTime}ms`);
    
    // Update live latency card
    document.getElementById('responseTimeVal').innerText = `${log.responseTime}`;
    const targetCardName = document.getElementById('responseTargetName');
    if (targetCardName) {
      targetCardName.innerText = `(${targetName})`;
    }
    
    // Update live chart
    if (responseChart) {
      getOrCreateDataset(log.targetId, targetName);
      
      responseChart.data.labels.push(time);
      responseChart.data.datasets.forEach(ds => {
        const val = ds.id === log.targetId ? latency : (lastLatencies[ds.id] !== undefined ? lastLatencies[ds.id] : null);
        ds.data.push(val);
      });

      if (responseChart.data.labels.length > maxChartPoints) {
        responseChart.data.labels.shift();
        responseChart.data.datasets.forEach(ds => ds.data.shift());
      }
      responseChart.update();
    }
  } else {
    logTerminal(`❌ ${time} | ${targetName} | Status: Offline`, true);
    
    // Update latency card to Timeout
    document.getElementById('responseTimeVal').innerText = `Timeout`;
    const targetCardName = document.getElementById('responseTargetName');
    if (targetCardName) {
      targetCardName.innerText = `(${targetName})`;
    }
  }
}

function handleLiveAlert(alert) {
  renderAlert(alert);
  const time = new Date(alert.createdAt).toLocaleTimeString();
  logTerminal(`🚨 ALERT! Outage detected on ${alert.name} (${alert.url}) at ${time}!`, true);
  
  // Re-fetch targets and alerts to refresh numbers
  fetchTargetsAndAlerts();
}

function handleAlertResolved(alert) {
  const el = document.getElementById(`alert-${alert.id}`);
  if (el) el.remove();

  const time = new Date(alert.resolvedAt).toLocaleTimeString();
  logTerminal(`🟢 RESOLVED: ${alert.name} is back online at ${time}.`);

  // Check if any alerts left
  const alertsList = document.getElementById('alertsList');
  if (alertsList.children.length === 0) {
    alertsList.innerHTML = `<div class="no-alerts">All systems functional</div>`;
  }
  
  fetchTargetsAndAlerts();
}

// ==========================================
// TARGET VIEW UPDATERS (GROUPED ONLINE/OFFLINE)
// ==========================================

function renderTargets() {
  const offlineList = document.getElementById('offlineTargetsList');
  const onlineList = document.getElementById('onlineTargetsList');
  const offlineSection = document.getElementById('offlineSection');
  const onlineSection = document.getElementById('onlineSection');
  const placeholder = document.getElementById('noTargetsPlaceholder');
  const offlineCountEl = document.getElementById('offlineCount');
  const onlineCountEl = document.getElementById('onlineCount');

  // Clear lists
  offlineList.innerHTML = '';
  onlineList.innerHTML = '';

  if (allTargets.length === 0) {
    placeholder.style.display = 'block';
    offlineSection.style.display = 'none';
    onlineSection.style.display = 'none';
    return;
  }

  placeholder.style.display = 'none';

  const offlineTargets = allTargets.filter(t => t.status === 'OFFLINE');
  const onlineTargets = allTargets.filter(t => t.status !== 'OFFLINE');

  // 1. Render Offline Targets
  if (offlineTargets.length > 0) {
    offlineSection.style.display = 'block';
    offlineCountEl.innerText = offlineTargets.length;
    offlineTargets.forEach(target => {
      offlineList.appendChild(createTargetElement(target));
    });
  } else {
    offlineSection.style.display = 'none';
  }

  // 2. Render Online Targets
  if (onlineTargets.length > 0) {
    onlineSection.style.display = 'block';
    onlineCountEl.innerText = onlineTargets.length;
    onlineTargets.forEach(target => {
      onlineList.appendChild(createTargetElement(target));
    });
  } else {
    onlineSection.style.display = 'none';
  }
}

function createTargetElement(target) {
  const div = document.createElement('div');
  div.id = `target-${target.id}`;
  div.className = 'target-item';
  
  const statusBadgeClass = target.status.toLowerCase();
  const latencyDisplay = target.lastResponseTime !== null ? `${target.lastResponseTime}ms` : '--';

  div.innerHTML = `
    <div class="target-info">
      <span class="target-name">${target.name}</span>
      <span class="target-url">${target.url}</span>
      <div class="target-status-row">
        <span class="target-badge ${statusBadgeClass}">${target.status}</span>
        <span class="target-latency">${latencyDisplay}</span>
      </div>
    </div>
    <button class="delete-target-btn" onclick="deleteTarget('${target.id}')" title="Stop monitoring">🗑️</button>
  `;
  return div;
}

function appendTargetToList(target) {
  allTargets.push(target);
  renderTargets();
}

function removeTargetFromList(id) {
  allTargets = allTargets.filter(t => t.id !== id);
  renderTargets();

  // Remove dataset from chart
  if (responseChart) {
    responseChart.data.datasets = responseChart.data.datasets.filter(ds => ds.id !== id);
    responseChart.update();
  }
  delete lastLatencies[id];

  fetchTargetsAndAlerts();
}

function updateTargetStatusInList(target) {
  const index = allTargets.findIndex(t => t.id === target.id);
  if (index !== -1) {
    allTargets[index] = target;
    renderTargets();
  }

  // Refresh stats metrics based on updated targets list
  fetchTargetsAndAlerts();
}

function renderAlert(alert) {
  const list = document.getElementById('alertsList');
  
  // Remove "All systems functional" placeholder
  const placeholder = list.querySelector('.no-alerts');
  if (placeholder) placeholder.remove();

  const time = new Date(alert.createdAt).toLocaleTimeString();
  const div = document.createElement('div');
  div.id = `alert-${alert.id}`;
  div.className = 'alert-item';
  div.innerHTML = `
    <div class="alert-item-content">
      <div class="alert-item-title">⚠️ Outage Triggered</div>
      <div class="alert-item-detail">${alert.name} (${alert.url}) - ${alert.reason}</div>
    </div>
    <div class="alert-item-time">${time}</div>
  `;
  list.appendChild(div);
}

function updateSystemStateCards(targets, activeAlertsCount) {
  const statusEl = document.getElementById('systemStatus');
  const alertCountEl = document.getElementById('alertCount');
  const alertCard = document.getElementById('alertCard');

  if (alertCountEl) {
    alertCountEl.innerText = activeAlertsCount;
  }

  if (alertCard) {
    if (activeAlertsCount > 0) {
      alertCard.classList.add('active-alerts-present');
    } else {
      alertCard.classList.remove('active-alerts-present');
    }
  }

  if (statusEl) {
    if (targets.length === 0) {
      statusEl.className = 'card status-card';
      statusEl.innerText = 'NO TARGETS';
    } else {
      const hasOutage = targets.some(t => t.status === 'OFFLINE');
      if (hasOutage) {
        statusEl.className = 'card status-card offline';
        statusEl.innerText = 'SYSTEM OUTAGE';
      } else {
        statusEl.className = 'card status-card online';
        statusEl.innerText = 'SYSTEM ONLINE';
      }
    }
  }
}

// ==========================================
// TARGET CRUD OPERATIONS
// ==========================================
async function startMonitoring() {
  const urlInput = document.getElementById('url');
  const nameInput = document.getElementById('targetName');
  const intervalSelect = document.getElementById('interval');

  const url = urlInput.value.trim();
  const name = nameInput.value.trim();
  const interval = intervalSelect.value;

  if (!url) {
    alert('Please enter a target web address or IP.');
    return;
  }

  try {
    const response = await fetch('/api/targets', {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        'X-User-Id': userId
      },
      body: JSON.stringify({ url, name, interval })
    });

    if (response.ok) {
      urlInput.value = '';
      nameInput.value = '';
      logTerminal('➕ Target added and scheduled successfully.');
    } else {
      const err = await response.json();
      alert(err.error || 'Failed to add target.');
    }
  } catch (err) {
    console.error('Error adding target:', err);
  }
}

async function deleteTarget(id) {
  if (!confirm('Are you sure you want to stop monitoring this target?')) return;

  try {
    const response = await fetch(`/api/targets/${id}`, { 
      method: 'DELETE',
      headers: {
        'X-User-Id': userId
      }
    });
    if (response.ok) {
      logTerminal('🗑️ Target stopped and deleted successfully.');
    } else {
      alert('Failed to delete target.');
    }
  } catch (err) {
    console.error('Error deleting target:', err);
  }
}

async function fetchTargetsAndAlerts() {
  try {
    const [targetsRes, alertsRes] = await Promise.all([
      fetch('/api/targets', { headers: { 'X-User-Id': userId } }),
      fetch('/api/alerts', { headers: { 'X-User-Id': userId } })
    ]);

    if (targetsRes.ok && alertsRes.ok) {
      const targets = await targetsRes.json();
      const alerts = await alertsRes.json();
      const activeAlerts = alerts.filter(a => a.active);
      updateSystemStateCards(targets, activeAlerts.length);
    }
  } catch (err) {
    console.error('Error fetching targets status:', err);
  }
}

// ==========================================
// TERMINAL LOGGER
// ==========================================
function logTerminal(message, isError = false) {
  const terminal = document.getElementById('log');
  if (!terminal) return;

  const p = document.createElement('p');
  if (isError) {
    p.style.color = '#ff3366';
  }
  p.innerText = message;
  terminal.appendChild(p);

  // Scroll to bottom
  terminal.scrollTop = terminal.scrollHeight;
}

// Logout action
function logout() {
  localStorage.removeItem('user');
  window.location.href = '/';
}

// Page Startup Initializations
document.addEventListener('DOMContentLoaded', () => {
  initChart();
  connectWebSocket();
});