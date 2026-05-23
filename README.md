# 📡 EarlyAlert: Network Outage Early Alert System

EarlyAlert is a premium, state-of-the-art full-stack network monitoring application designed to ensure high reliability for web servers and Digital India services. It continuously probes network health, aggregates latency analytics, isolates outages, and streams live telemetry to a futuristic dark-themed dashboard using WebSockets.

---

## 🌟 Key Features

*   **⚡ Real-Time WebSocket Telemetry**: Streams active pings, latencies, and outages instantly to all connected browser sessions without page reloads.
*   **📊 Dynamic Multi-Website Charting**: Integrates a responsive, gradient-filled multi-line area chart (powered by Chart.js) that maps separate colored latency lines for each active server.
*   **🚨 Isolated Online/Offline Groupings**: Automatically partitions monitored targets into dynamic lists:
    *   `🟢 Online Systems`: Healthy nodes with live green status badges and response latency.
    *   `🚨 Offline Outages`: Highlighted list of nodes undergoing downtime with automatic red-alert danger animations.
*   **🔑 Secure Local Authentication**: Built-in login and signup gates with node-native SHA-256 password hashing.
*   **📂 Atomic JSON Database**: Zero-dependency filesystem database manager (`backend/config/db.js`) keeping data persistent across server reboots.
*   **⚙️ On-Demand Diagnostic testing**: Dedicated playground for direct, abort-controlled browser HTTP pings to test any host at any moment.

---

## 🛠️ Technology Stack

*   **Frontend**: HTML5, Vanilla CSS3 (Custom Glassmorphic theme), JavaScript (ES6+), Chart.js
*   **Backend**: Node.js, Express.js, WebSockets (`ws` library)
*   **Database**: Custom File-based JSON Database (No database services required!)

---

## 🚀 Getting Started

### 📋 Prerequisites
*   Node.js (v18.0.0 or higher)
*   npm (v9.0.0 or higher)

### 📥 Installation
1.  Clone this repository to your local machine:
    ```bash
    git clone https://github.com/Naveen200641/Early_alert_system.git
    cd Early_alert_system
    ```
2.  Install the backend server dependencies:
    ```bash
    cd backend
    npm install
    ```

### 🏎️ Running the Application
1.  Start the integrated server from the `backend/` directory:
    ```bash
    npm start
    ```
2.  Open your web browser and navigate to:
    ```
    http://localhost:3000
    ```
3.  Register a new account and begin adding your servers (URLs or IP addresses) to monitor!

---

## 📄 License
This project is licensed under the ISC License.
