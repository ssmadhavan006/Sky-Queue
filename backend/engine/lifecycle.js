/**
 * lifecycle.js
 * Daemon process that sweeps assigned tasks and completes them dynamically based on their TTL.
 */

'use strict';

const pool = require('./serverPool');
const taskStore = require('./taskStore');
const wsEvents = require('../websocket/events');
const { LIFECYCLE_INTERVAL_MS } = require('../config/constants');

let _intervalId = null;

function sweep() {
  const servers = pool.getAll();
  const now = Date.now();
  let serverChanged = false;

  for (const server of servers) {
    // iterate over a copy since we may mutate assignedTaskIds
    for (const taskId of [...server.assignedTaskIds]) {
      const task = taskStore.getById(taskId);

      if (!task) {
        // Pre-seeded task not in store — release it so servers don't stay permanently loaded
        const srv = pool.getById(server.id);
        if (srv) {
          // We don't know CPU/RAM of pre-seeded task, so just scrub from assignedTaskIds directly
          srv.assignedTaskIds = srv.assignedTaskIds.filter(id => id !== taskId);
          serverChanged = true;
        }
        continue;
      }

      if (task.status === 'assigned' && task.startedMs) {
        if (now > task.startedMs + task.ttlMs) {
          pool.releaseTask(server.id, taskId, task.requiredCPU, task.requiredRAM);
          taskStore.updateStatus(taskId, 'completed');
          serverChanged = true;
        }
      }
    }
  }

  if (serverChanged) {
    wsEvents.broadcast(wsEvents.EVENTS.SERVER_UPDATE, pool.getAllUtilization());
  }
}

function start() {
  if (_intervalId) return;
  // Sweep every 1 second
  _intervalId = setInterval(sweep, LIFECYCLE_INTERVAL_MS);
}

function stop() {
  if (_intervalId) {
    clearInterval(_intervalId);
    _intervalId = null;
  }
}

module.exports = { start, stop, sweep };
