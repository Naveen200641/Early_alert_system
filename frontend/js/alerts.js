let testInterval = null;
let alertCount = 0;

function startTest() {
  const targetInput = document.getElementById('target');
  const target = targetInput.value.trim();
  const logsContainer = document.getElementById('logs');
  const alertsContainer = document.getElementById('alerts');

  if (!target) {
    alert('Please enter a website or IP address to test.');
    return;
  }

  // Clear previous test
  if (testInterval) {
    clearInterval(testInterval);
  }

  // Set up logs container
  logsContainer.innerHTML = '<p style="color: var(--primary);">📡 Initializing on-demand network test for: ' + target + '...</p>';
  alertsContainer.innerHTML = '';
  alertCount = 0;

  // Clean URL format for browser fetch
  let cleanUrl = target;
  if (!/^https?:\/\//i.test(cleanUrl)) {
    cleanUrl = 'https://' + cleanUrl;
  }

  logsContainer.scrollTop = logsContainer.scrollHeight;

  testInterval = setInterval(async () => {
    const startTime = Date.now();
    const timeStr = new Date().toLocaleTimeString();

    try {
      // Use no-cors mode so we don't get blocked by CORS policies.
      // This still performs a full TCP/HTTP roundtrip, giving us accurate response time measurement!
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);

      await fetch(cleanUrl, {
        mode: 'no-cors',
        cache: 'no-store',
        signal: controller.signal
      });

      clearTimeout(timeoutId);
      const latency = Date.now() - startTime;
      
      logTestingTerminal(`✅ ${timeStr} | Host: ${target} | Status: ONLINE | Latency: ${latency}ms`);

    } catch (err) {
      const elapsed = Date.now() - startTime;
      const reason = err.name === 'AbortError' ? 'Request Timeout (3.5s)' : 'Connection Refused / DNS Fail';
      
      logTestingTerminal(`❌ ${timeStr} | Host: ${target} | Status: OFFLINE | Latency: ${elapsed}ms | Reason: ${reason}`, true);
      triggerTestingAlert(target, reason);
    }
  }, 2500);
}

function logTestingTerminal(message, isError = false) {
  const logsContainer = document.getElementById('logs');
  if (!logsContainer) return;

  const p = document.createElement('p');
  if (isError) {
    p.style.color = 'var(--danger)';
  } else {
    p.style.color = '#fff';
  }
  p.innerText = message;
  logsContainer.appendChild(p);

  // Scroll to bottom
  logsContainer.scrollTop = logsContainer.scrollHeight;
}

function triggerTestingAlert(target, reason) {
  const alertsContainer = document.getElementById('alerts');
  if (!alertsContainer) return;

  const timeStr = new Date().toLocaleTimeString();
  const div = document.createElement('div');
  div.className = 'alert-entry';
  div.style.padding = '8px 12px';
  div.style.marginBottom = '8px';
  div.style.borderRadius = '8px';
  div.style.background = 'rgba(255, 51, 102, 0.1)';
  div.style.border = '1px solid var(--danger)';
  div.style.color = 'var(--danger)';
  
  div.innerHTML = `
    <strong>🚨 OUTAGE DETECTED</strong><br>
    Target: ${target}<br>
    Time: ${timeStr}<br>
    Reason: ${reason}
  `;

  alertsContainer.appendChild(div);
  alertsContainer.scrollTop = alertsContainer.scrollHeight;
}

// Ensure clean-up when leaving page
window.addEventListener('beforeunload', () => {
  if (testInterval) {
    clearInterval(testInterval);
  }
});
