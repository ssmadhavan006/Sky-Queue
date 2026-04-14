/**
 * shared.js
 * Shared types, helpers, and constants used by all three algorithm modules.
 * Centralising these keeps algorithm files clean and guarantees a uniform output shape.
 */

'use strict';

// ─── Algorithm name constants ─────────────────────────────────────────────────

const ALGORITHM_NAMES = {
  GREEDY:      'greedy',
  BIN_PACKING: 'binPacking',
  GENETIC:     'genetic',
};

// ─── JSDoc Types ──────────────────────────────────────────────────────────────

/**
 * @typedef {Object} TaskInput
 * @property {string} id
 * @property {string} name
 * @property {number} requiredCPU   - Cores (fractional allowed)
 * @property {number} requiredRAM   - GB
 * @property {number} priority      - 1–5
 * @property {string} type          - web | batch | ml | database | streaming
 */

/**
 * @typedef {Object} ServerSnapshot
 * @property {string}   id
 * @property {string}   name
 * @property {number}   totalCPU
 * @property {number}   totalRAM
 * @property {number}   usedCPU
 * @property {number}   usedRAM
 * @property {string}   status
 * @property {string[]} assignedTaskIds
 * @property {string}   region
 */

/**
 * @typedef {Object} ServerReport
 * @property {string} id
 * @property {string} name
 * @property {number} totalCPU
 * @property {number} totalRAM
 * @property {number} finalUsedCPU
 * @property {number} finalUsedRAM
 * @property {number} cpuPercent     - 0–100
 * @property {number} ramPercent     - 0–100
 * @property {number} assignedTaskCount
 * @property {boolean} isActive      - true if ≥1 new task assigned this run
 */

/**
 * @typedef {Object} AlgorithmResult
 * @property {string}                        algorithm
 * @property {Record<string, string|null>}   assignments      - taskId → serverId | null
 * @property {string[]}                      unassignable     - task IDs that could not be placed
 * @property {Record<string, ServerReport>}  serverReports
 * @property {number}                        serversUsed      - servers that received ≥1 new task
 * @property {number}                        serversAvailable - total servers in the snapshot
 * @property {number}                        tasksPlaced
 * @property {number}                        tasksTotal
 */

// ─── Shared Helpers ───────────────────────────────────────────────────────────

/**
 * Build a shallow working copy of server states keyed by server ID.
 * Stores `baseUsedCPU` and `baseUsedRAM` so algorithms can detect newly added load.
 *
 * @param {ServerSnapshot[]} servers
 * @returns {Record<string, object>}
 */
function buildServerWorkingCopy(servers) {
  const working = {};
  for (const s of servers) {
    working[s.id] = {
      id:          s.id,
      name:        s.name,
      totalCPU:    s.totalCPU,
      totalRAM:    s.totalRAM,
      usedCPU:     s.usedCPU,
      usedRAM:     s.usedRAM,
      status:      s.status,
      baseUsedCPU: s.usedCPU,   // pre-run baseline — never changed
      baseUsedRAM: s.usedRAM,
      newTaskCount: 0,           // tasks added in this algorithm run
    };
  }
  return working;
}

/**
 * Build the serverReports section of AlgorithmResult from a working copy.
 *
 * @param {Record<string, object>} working
 * @returns {Record<string, ServerReport>}
 */
function buildServerReports(working) {
  const reports = {};
  for (const [id, s] of Object.entries(working)) {
    reports[id] = {
      id,
      name:              s.name,
      totalCPU:          s.totalCPU,
      totalRAM:          s.totalRAM,
      finalUsedCPU:      +s.usedCPU.toFixed(4),
      finalUsedRAM:      +s.usedRAM.toFixed(4),
      cpuPercent:        +((s.usedCPU / s.totalCPU) * 100).toFixed(2),
      ramPercent:        +((s.usedRAM / s.totalRAM) * 100).toFixed(2),
      assignedTaskCount: s.newTaskCount,
      isActive:          s.newTaskCount > 0,
    };
  }
  return reports;
}

/**
 * Helper used inside algorithms: assign a task to a working-copy server.
 * Mutates `working[serverId]` in place.
 * @param {Record<string, object>} working
 * @param {string} serverId
 * @param {TaskInput} task
 */
function applyAssignment(working, serverId, task) {
  working[serverId].usedCPU     += task.requiredCPU;
  working[serverId].usedRAM     += task.requiredRAM;
  working[serverId].newTaskCount += 1;
}

/**
 * Count how many servers in a working copy received at least one new task.
 * @param {Record<string, object>} working
 * @returns {number}
 */
function countServersUsed(working) {
  return Object.values(working).filter(s => s.newTaskCount > 0).length;
}

module.exports = {
  ALGORITHM_NAMES,
  buildServerWorkingCopy,
  buildServerReports,
  applyAssignment,
  countServersUsed,
};
