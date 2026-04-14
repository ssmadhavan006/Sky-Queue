/**
 * serverPool.js
 * Manages the live in-memory state of all servers.
 * Source of truth for server utilization and status.
 */

'use strict';

const fs = require('fs');
const path = require('path');

// ─── Constants ────────────────────────────────────────────────────────────────

const SERVERS_JSON_PATH = path.join(__dirname, '../data/servers.json');

const { UTILIZATION_THRESHOLDS } = require('../config/constants');

const SERVER_STATUS = {
  IDLE: 'idle',
  BUSY: 'busy',
  OVERLOADED: 'overloaded',
  OFFLINE: 'offline',
};

// ─── In-Memory Store ──────────────────────────────────────────────────────────

/** @type {Map<string, Server>} */
const _pool = new Map();

// ─── Types (JSDoc) ────────────────────────────────────────────────────────────

/**
 * @typedef {Object} Server
 * @property {string}   id              - Unique server identifier (e.g. "srv-001")
 * @property {string}   name            - Human-readable name (e.g. "srv-us-east-01")
 * @property {number}   totalCPU        - Total CPU capacity in cores
 * @property {number}   totalRAM        - Total RAM capacity in GB
 * @property {number}   usedCPU         - Currently allocated CPU in cores
 * @property {number}   usedRAM         - Currently allocated RAM in GB
 * @property {string}   status          - One of: idle | busy | overloaded | offline
 * @property {string[]} assignedTaskIds - IDs of tasks currently on this server
 * @property {string}   region          - Region tag (e.g. "us-east", "eu-west", "ap-south")
 * @property {string}   lastUpdated     - ISO timestamp of last mutation
 */

/**
 * @typedef {Object} UtilizationSnapshot
 * @property {string} serverId
 * @property {number} cpuUsedCores
 * @property {number} ramUsedGB
 * @property {number} cpuPercent     - 0-100
 * @property {number} ramPercent     - 0-100
 * @property {string} status
 */

// ─── Internal Helpers ─────────────────────────────────────────────────────────

/**
 * Derive the correct status string from a server's current utilization.
 * If the server is offline, that status is preserved.
 * @param {Server} server
 * @returns {string}
 */
function _deriveStatus(server) {
  if (server.status === SERVER_STATUS.OFFLINE) return SERVER_STATUS.OFFLINE;

  const cpuRatio = server.usedCPU / server.totalCPU;
  const ramRatio = server.usedRAM / server.totalRAM;

  if (cpuRatio > UTILIZATION_THRESHOLDS.OVERLOADED || ramRatio > UTILIZATION_THRESHOLDS.OVERLOADED) {
    return SERVER_STATUS.OVERLOADED;
  }
  if (cpuRatio > UTILIZATION_THRESHOLDS.BUSY || ramRatio > UTILIZATION_THRESHOLDS.BUSY) {
    return SERVER_STATUS.BUSY;
  }
  return SERVER_STATUS.IDLE;
}

/**
 * Stamp the lastUpdated field with current UTC time and recompute status.
 * Mutates the server object in place.
 * @param {Server} server
 */
function _touch(server) {
  server.status = _deriveStatus(server);
  server.lastUpdated = new Date().toISOString();
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Load servers from servers.json into the in-memory pool.
 * Recalculates status for every server on load to ensure consistency.
 * @returns {void}
 */
function init() {
  let raw;
  try {
    raw = fs.readFileSync(SERVERS_JSON_PATH, 'utf-8');
  } catch (err) {
    throw new Error(`[serverPool] Failed to read servers.json: ${err.message}`);
  }

  let servers;
  try {
    servers = JSON.parse(raw);
  } catch (err) {
    throw new Error(`[serverPool] servers.json is not valid JSON: ${err.message}`);
  }

  if (!Array.isArray(servers)) {
    throw new Error('[serverPool] servers.json must be an array of server objects');
  }

  _pool.clear();

  for (const server of servers) {
    _validateServerShape(server);
    // Recompute status from raw data — do not trust the stored string
    server.status = _deriveStatus(server);
    _pool.set(server.id, { ...server });
  }

  console.log(`[serverPool] Initialized with ${_pool.size} servers`);
}

/**
 * Lightweight shape check so bad data fails loud at startup.
 * @param {*} s
 */
function _validateServerShape(s) {
  const required = ['id', 'name', 'totalCPU', 'totalRAM', 'usedCPU', 'usedRAM',
    'status', 'assignedTaskIds', 'region', 'lastUpdated'];
  for (const field of required) {
    if (s[field] === undefined) {
      throw new Error(`[serverPool] Server "${s.id || '?'}" is missing required field: ${field}`);
    }
  }
  if (!Array.isArray(s.assignedTaskIds)) {
    throw new Error(`[serverPool] Server "${s.id}" — assignedTaskIds must be an array`);
  }
}

/**
 * Return a single server by ID, or null if not found.
 * @param {string} id
 * @returns {Server|null}
 */
function getById(id) {
  return _pool.get(id) ?? null;
}

/**
 * Return a shallow copy of all servers as an array.
 * @returns {Server[]}
 */
function getAll() {
  return Array.from(_pool.values());
}

/**
 * Assign a task to a server — increments CPU and RAM usage,
 * appends the task ID, and recomputes status.
 * @param {string} serverId
 * @param {string} taskId
 * @param {number} cpuCores  - CPU required by the task (may be fractional)
 * @param {number} ramGB     - RAM required by the task in GB
 * @returns {Server}         - The mutated server object
 */
function assignTask(serverId, taskId, cpuCores, ramGB) {
  const server = _pool.get(serverId);
  if (!server) throw new Error(`[serverPool] Unknown server id: ${serverId}`);

  if (server.usedCPU + cpuCores > server.totalCPU) {
    throw new Error(`[serverPool] Not enough CPU on ${serverId} (need ${cpuCores}, have ${server.totalCPU - server.usedCPU})`);
  }
  if (server.usedRAM + ramGB > server.totalRAM) {
    throw new Error(`[serverPool] Not enough RAM on ${serverId} (need ${ramGB}GB, have ${server.totalRAM - server.usedRAM}GB)`);
  }

  server.usedCPU = +(server.usedCPU + cpuCores).toFixed(4);
  server.usedRAM = +(server.usedRAM + ramGB).toFixed(4);

  if (!server.assignedTaskIds.includes(taskId)) {
    server.assignedTaskIds.push(taskId);
  }

  _touch(server);
  return server;
}

/**
 * Release a task from a server — decrements CPU and RAM usage,
 * removes the task ID, and recomputes status.
 * @param {string} serverId
 * @param {string} taskId
 * @param {number} cpuCores
 * @param {number} ramGB
 * @returns {Server}
 */
function releaseTask(serverId, taskId, cpuCores, ramGB) {
  const server = _pool.get(serverId);
  if (!server) throw new Error(`[serverPool] Unknown server id: ${serverId}`);

  server.usedCPU = Math.max(0, +(server.usedCPU - cpuCores).toFixed(4));
  server.usedRAM = Math.max(0, +(server.usedRAM - ramGB).toFixed(4));
  server.assignedTaskIds = server.assignedTaskIds.filter(id => id !== taskId);

  _touch(server);
  return server;
}

/**
 * Manually set a server's status (e.g., to "offline").
 * @param {string} serverId
 * @param {string} status - One of SERVER_STATUS values
 */
function setStatus(serverId, status) {
  const server = _pool.get(serverId);
  if (!server) throw new Error(`[serverPool] Unknown server id: ${serverId}`);
  if (!Object.values(SERVER_STATUS).includes(status)) {
    throw new Error(`[serverPool] Invalid status: ${status}`);
  }
  server.status = status;
  server.lastUpdated = new Date().toISOString();
}

/**
 * Return a utilization snapshot (percentages) for a single server.
 * @param {string} serverId
 * @returns {UtilizationSnapshot}
 */
function getUtilization(serverId) {
  const server = _pool.get(serverId);
  if (!server) throw new Error(`[serverPool] Unknown server id: ${serverId}`);

  return {
    serverId: server.id,
    totalCPU: server.totalCPU,
    totalRAM: server.totalRAM,
    cpuUsedCores: server.usedCPU,
    ramUsedGB: server.usedRAM,
    cpuPercent: +((server.usedCPU / server.totalCPU) * 100).toFixed(2),
    ramPercent: +((server.usedRAM / server.totalRAM) * 100).toFixed(2),
    status: server.status,
  };
}

/**
 * Return utilization snapshots for all servers.
 * @returns {UtilizationSnapshot[]}
 */
function getAllUtilization() {
  return Array.from(_pool.keys()).map(getUtilization);
}

// ─── Integrity Check ──────────────────────────────────────────────────────────

/**
 * Verify the pool's internal consistency.
 * Pass an optional task-lookup function so task references can be validated.
 *
 * @param {Function} [taskExistsFn] - (taskId: string) => boolean
 * @returns {{ valid: boolean, errors: string[] }}
 */
function integrityCheck(taskExistsFn) {
  const errors = [];

  for (const server of _pool.values()) {
    // 1. Resource bounds
    if (server.usedCPU > server.totalCPU) {
      errors.push(`[${server.id}] usedCPU (${server.usedCPU}) exceeds totalCPU (${server.totalCPU})`);
    }
    if (server.usedRAM > server.totalRAM) {
      errors.push(`[${server.id}] usedRAM (${server.usedRAM}) exceeds totalRAM (${server.totalRAM})`);
    }

    // 2. Dangling task references
    if (typeof taskExistsFn === 'function') {
      for (const taskId of server.assignedTaskIds) {
        if (!taskExistsFn(taskId)) {
          errors.push(`[${server.id}] references unknown task "${taskId}"`);
        }
      }
    }

    // 3. Status consistency
    const expectedStatus = _deriveStatus(server);
    if (server.status !== SERVER_STATUS.OFFLINE && server.status !== expectedStatus) {
      errors.push(
        `[${server.id}] status is "${server.status}" but utilization suggests "${expectedStatus}"`
      );
    }
  }

  if (errors.length === 0) {
    console.log('[serverPool] Integrity check passed ✓');
  } else {
    console.warn(`[serverPool] Integrity check found ${errors.length} issue(s):`);
    errors.forEach(e => console.warn('  •', e));
  }

  return { valid: errors.length === 0, errors };
}

// ─── Export ───────────────────────────────────────────────────────────────────

module.exports = {
  init,
  getById,
  getAll,
  assignTask,
  releaseTask,
  setStatus,
  getUtilization,
  getAllUtilization,
  integrityCheck,
  SERVER_STATUS,
  UTILIZATION_THRESHOLDS,
};
