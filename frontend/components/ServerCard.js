/**
 * components/ServerCard.js
 * Vanilla JS component for rendering and updating server cards with smooth CSS transitions.
 */

window.App = window.App || {};

App.ServerCard = {
  containerId: 'server-grid',
  cards: new Map(),

  /** 
   * Determine the color hue based on percentage 
   */
  getColorMap(pct) {
    if (pct < 60) return { bg: 'var(--color-emerald)', class: 'idle' };
    if (pct <= 85) return { bg: 'var(--color-amber)', class: 'busy' };
    return { bg: 'var(--color-rose-dark)', class: 'overloaded' };
  },

  /**
   * Normalise server objects from both REST (/api/v1/servers → {id})
   * and WebSocket SERVER_UPDATE payloads ({serverId}).
   */
  normalise(s) {
    return {
      ...s,
      serverId: s.serverId || s.id,
      name:     s.name     || s.serverId || s.id,
      region:   s.region   || 'unknown',
      cpuPercent: s.cpuPercent ?? (s.usedCPU / s.totalCPU * 100) ?? 0,
      ramPercent: s.ramPercent ?? (s.usedRAM / s.totalRAM * 100) ?? 0,
    };
  },

  /**
   * Main render function called on SERVER_UPDATE
   * @param {Array} serverList Array of server objects + utilization
   */
  renderAll(serverList) {
    const container = document.getElementById(this.containerId);

    // Handle the REST response envelope: { success, data: { servers: [] } }
    const rawList = Array.isArray(serverList)
      ? serverList
      : (serverList?.servers ?? []);
    
    rawList.forEach(raw => {
      const server = this.normalise(raw);
      if (!server.serverId) return; // skip if still undefined

      if (!this.cards.has(server.serverId)) {
        const node = this.buildCardDOM(server);
        container.appendChild(node);
        this.cards.set(server.serverId, {
          node,
          cpuFill:     node.querySelector('.cpu-fill'),
          ramFill:     node.querySelector('.ram-fill'),
          cpuText:     node.querySelector('.cpu-text'),
          ramText:     node.querySelector('.ram-text'),
          statusBadge: node.querySelector('.status-badge'),
          taskList:    node.querySelector('.mini-task-list')
        });
      }

      this.updateCardDOM(server);
      this.fetchAssignedTasks(server.serverId);
    });
  },

  buildCardDOM(s) {
    const div = document.createElement('div');
    div.className = 'server-card';
    div.id = `server-${s.serverId}`;
    
    div.innerHTML = `
      <div class="server-header">
        <div>
          <div class="server-name">${s.name || s.serverId}</div>
          <div class="server-region">${s.region || "REGION-UNKNOWN"}</div>
        </div>
        <div class="status-badge idle">IDLE</div>
      </div>
      
      <div class="resource-row">
        <div class="resource-label">
          <span>CPU</span>
          <span class="val cpu-text">0.0%</span>
        </div>
        <div class="bar-bg">
          <div class="bar-fill cpu-fill" style="width: 0%; background-color: var(--color-emerald)"></div>
        </div>
      </div>

      <div class="resource-row">
        <div class="resource-label">
          <span>RAM</span>
          <span class="val ram-text">0.0%</span>
        </div>
        <div class="bar-bg">
          <div class="bar-fill ram-fill" style="width: 0%; background-color: var(--color-emerald)"></div>
        </div>
      </div>

      <div class="assigned-tasks">
        <div class="assigned-tasks-title">Recent Tasks</div>
        <div class="mini-task-list"></div>
      </div>
    `;
    return div;
  },

  updateCardDOM(s) {
    const ref = this.cards.get(s.serverId);
    if (!ref) return;

    // CPU Update
    const cpuColors = this.getColorMap(s.cpuPercent);
    ref.cpuFill.style.width = `${Math.min(100, s.cpuPercent)}%`;
    ref.cpuFill.style.backgroundColor = cpuColors.bg;
    ref.cpuText.textContent = `${s.cpuPercent.toFixed(1)}%`;

    // RAM Update
    const ramColors = this.getColorMap(s.ramPercent);
    ref.ramFill.style.width = `${Math.min(100, s.ramPercent)}%`;
    ref.ramFill.style.backgroundColor = ramColors.bg;
    ref.ramText.textContent = `${s.ramPercent.toFixed(1)}%`;

    // Status logic (take the worse of the two)
    const isOverloaded = s.cpuPercent > 85 || s.ramPercent > 85;
    const isBusy = s.cpuPercent > 0 || s.ramPercent > 0;
    
    ref.statusBadge.className = 'status-badge ' + (isOverloaded ? 'overloaded' : (isBusy ? 'busy' : 'idle'));
    ref.statusBadge.textContent = isOverloaded ? 'OVERLOADED' : (isBusy ? 'BUSY' : 'IDLE');
  },

  async fetchAssignedTasks(serverId) {
    // This provides the 3 latest assigned tasks lazily. 
    // Optimization: only fetch if this server just took an assignment or periodically.
    // For this architecture we'll pull it raw.
    try {
      const res = await fetch(`${App.State.apiUrl}/servers/${serverId}`);
      const body = await res.json();
      if (body.success && body.data && body.data.assignedTasks) {
        const tasks = body.data.assignedTasks.slice(-3).reverse();
        const ref = this.cards.get(serverId);
        if (ref) {
          ref.taskList.innerHTML = tasks.length === 0 ? 
            `<div class="mini-task" style="justify-content:center;color:var(--text-muted)">None</div>` :
            tasks.map(t => `
            <div class="mini-task">
              <span>${t.name || 'Task'}</span>
              <span class="mini-task-id">${t.id}</span>
            </div>
          `).join('');
        }
      }
    } catch (e) {
      // suppress
    }
  },

  pulse(serverId) {
    const ref = this.cards.get(serverId);
    if (ref) {
      ref.node.classList.remove('pulse');
      // Trigger reflow
      void ref.node.offsetWidth;
      ref.node.classList.add('pulse');
    }
  }
};
