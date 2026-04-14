/**
 * scripts/state.js
 * Manages the WebSocket connection and global app state.
 */

window.App = window.App || {};

App.State = {
  ws: null,
  socketUrl: 'ws://localhost:3001/ws',
  apiUrl: 'http://localhost:3001/api/v1',
  connected: false,
  servers: [],
  queue: [],
  metrics: null,

  init() {
    this.connectWs();
  },

  connectWs() {
    this.ws = new WebSocket(this.socketUrl);

    this.ws.onopen = () => {
      this.connected = true;
      document.getElementById('ws-status').textContent = 'Connected';
      document.getElementById('ws-status').className = 'ws-status connected';
      
      // Fetch recent task activity on fresh connect
      this.fetchRecentTasks();
    };

    this.ws.onclose = () => {
      this.connected = false;
      document.getElementById('ws-status').textContent = 'Reconnecting...';
      document.getElementById('ws-status').className = 'ws-status disconnected';
      setTimeout(() => this.connectWs(), 3000);
    };

    this.ws.onmessage = (msg) => {
      try {
        const data = JSON.parse(msg.data);
        if (window.App.Renderer && window.App.Renderer.handleEvent) {
          window.App.Renderer.handleEvent(data.type, data.payload);
        }
      } catch (e) {
        console.error('WS Parse Error', e);
      }
    };
  },

  async fetchQueue() {
    try {
      const res = await fetch(`${this.apiUrl}/tasks/queue`);
      const body = await res.json();
      if (body.success && body.data) {
        this.queue = body.data.tasks || [];
        if (window.App.TaskQueue) window.App.TaskQueue.render(this.queue);
      }
    } catch (e) {
      console.warn('Failed to fetch queue', e);
    }
  },

  async fetchRecentTasks() {
    try {
      const res = await fetch(`${this.apiUrl}/tasks/recent`);
      const body = await res.json();
      if (body.success && body.data) {
        if (window.App.TaskQueue) window.App.TaskQueue.renderRecent(body.data.tasks || []);
      }
    } catch (e) {
      console.warn('Failed to fetch recent tasks', e);
    }
  }
};
