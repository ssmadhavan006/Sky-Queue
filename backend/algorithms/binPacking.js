/**
 * binPacking.js
 * First Fit Decreasing (FFD) Bin Packing — pure, stateless module.
 *
 * Strategy:
 *   1. Compute a "size" for each task: (cpu / avgServerCPU) + (ram / avgServerRAM)
 *   2. Sort tasks descending by size (largest first)
 *   3. For each task in that order, place it in the FIRST server that can fit it
 *      (not the best — first is intentional to create dense packing)
 *
 * Secondary objective: minimise the number of active servers.
 */

'use strict';

const {
  buildServerWorkingCopy,
  buildServerReports,
  applyAssignment,
  countServersUsed,
  ALGORITHM_NAMES,
} = require('./shared');

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Compute the average total CPU and RAM across all servers.
 * @param {import('./shared').ServerSnapshot[]} servers
 * @returns {{ avgCPU: number, avgRAM: number }}
 */
function computeAverages(servers) {
  const totalCPU = servers.reduce((sum, s) => sum + s.totalCPU, 0);
  const totalRAM = servers.reduce((sum, s) => sum + s.totalRAM, 0);
  return {
    avgCPU: totalCPU / servers.length,
    avgRAM: totalRAM / servers.length,
  };
}

/**
 * Compute the combined size metric for a task.
 * @param {import('./shared').TaskInput} task
 * @param {number} avgCPU
 * @param {number} avgRAM
 * @returns {number}
 */
function taskSize(task, avgCPU, avgRAM) {
  return (task.requiredCPU / avgCPU) + (task.requiredRAM / avgRAM);
}

/**
 * Return true if the server has enough free capacity for the task.
 * @param {{ usedCPU: number, totalCPU: number, usedRAM: number, totalRAM: number }} srv
 * @param {{ requiredCPU: number, requiredRAM: number }} task
 * @returns {boolean}
 */
function canFit(srv, task) {
  return (
    srv.usedCPU + task.requiredCPU <= srv.totalCPU &&
    srv.usedRAM + task.requiredRAM <= srv.totalRAM
  );
}

// ─── Main export ──────────────────────────────────────────────────────────────

/**
 * Run the First Fit Decreasing bin-packing algorithm.
 *
 * @param {import('./shared').TaskInput[]} tasks
 * @param {import('./shared').ServerSnapshot[]} servers
 * @returns {import('./shared').AlgorithmResult}
 */
function runBinPacking(tasks, servers) {
  const working = buildServerWorkingCopy(servers);
  const { avgCPU, avgRAM } = computeAverages(servers);

  // Sort tasks by size descending — FFD guarantees large tasks placed first,
  // which leads to better overall packing.
  const sortedTasks = [...tasks].sort(
    (a, b) => taskSize(b, avgCPU, avgRAM) - taskSize(a, avgCPU, avgRAM)
  );

  // Keep an ordered list of server IDs so "first" is deterministic.
  const serverOrder = servers.map(s => s.id);

  /** @type {Record<string, string|null>} */
  const assignments = {};
  const unassignable = [];

  for (const task of sortedTasks) {
    let placed = false;

    for (const serverId of serverOrder) {
      const srv = working[serverId];
      if (srv.status === 'offline') continue;
      if (canFit(srv, task)) {
        assignments[task.id] = serverId;
        applyAssignment(working, serverId, task);
        placed = true;
        break; // First fit — stop at first valid server
      }
    }

    if (!placed) {
      assignments[task.id] = null;
      unassignable.push(task.id);
    }
  }

  return {
    algorithm: ALGORITHM_NAMES.BIN_PACKING,
    assignments,
    unassignable,
    serverReports: buildServerReports(working),
    serversUsed: countServersUsed(working),
    serversAvailable: servers.length,
    tasksPlaced: tasks.length - unassignable.length,
    tasksTotal: tasks.length,
  };
}

module.exports = { runBinPacking, taskSize, computeAverages, canFit };
