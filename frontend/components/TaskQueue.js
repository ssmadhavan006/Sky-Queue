/**
 * components/TaskQueue.js
 * Vanilla component resolving the pending queue visual stack
 */

window.App = window.App || {};

App.TaskQueue = {
  containerId: 'queue-container',
  countId: 'queue-count',

  _statusColor: {
    pending:     '#f59e0b',
    assigned:    '#10b981',
    completed:   '#6b7280',
    unassignable:'#ef4444',
  },

  render(queueArray) {
    const container  = document.getElementById(this.containerId);
    const countBadge = document.getElementById(this.countId);
    countBadge.textContent = queueArray.length;

    if (queueArray.length === 0) {
      container.innerHTML = `<div class="empty-state">Queue is empty</div>`;
      return;
    }

    container.innerHTML = queueArray.map(task => {
      const p = Math.floor(task.priority);
      return `
        <div class="q-item">
          <div>
            <div class="title">${task.name}</div>
            <div class="meta">CPU: ${task.requiredCPU} | RAM: ${task.requiredRAM}GB | Type: ${task.type}</div>
          </div>
          <div>
            <span class="pri-badge pri-${p}">P${task.priority}</span>
          </div>
        </div>
      `;
    }).join('');
  },

  renderRecent(tasks) {
    const container  = document.getElementById(this.containerId);
    const countBadge = document.getElementById(this.countId);

    const pending = tasks.filter(t => t.status === 'pending').length;
    countBadge.textContent = pending;

    if (tasks.length === 0) {
      container.innerHTML = `<div class="empty-state">No tasks yet</div>`;
      return;
    }

    container.innerHTML = tasks.map(task => {
      const p      = Math.floor(task.priority);
      const color  = this._statusColor[task.status] ?? '#6b7280';
      const server = task.assignedServerId ? `→ ${task.assignedServerId}` : '';
      return `
        <div class="q-item">
          <div style="flex:1;min-width:0">
            <div class="title" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${task.name}</div>
            <div class="meta">CPU:${task.requiredCPU} RAM:${task.requiredRAM}GB ${server}</div>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px">
            <span class="pri-badge pri-${p}">P${p}</span>
            <span style="font-size:10px;color:${color};text-transform:uppercase;font-weight:600">${task.status}</span>
          </div>
        </div>
      `;
    }).join('');
  }
};
