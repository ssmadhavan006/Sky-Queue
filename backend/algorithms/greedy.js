/**
 * greedy.js
 * Greedy Load Balancer — pure, stateless module.
 *
 * Strategy: for each task (in the order given), assign it to the server with
 * the lowest utilization score that still has enough free CPU and RAM.
 *
 * Utilization score = 0.6 * cpuPercent + 0.4 * ramPercent
 *
 * The working state is mutated locally — the caller's snapshot is never modified.
 */

'use strict';

const {
  buildServerWorkingCopy,
  buildServerReports,
  applyAssignment,
  countServersUsed,
  ALGORITHM_NAMES,
} = require('./shared');

// ─── Weight constants ─────────────────────────────────────────────────────────

const CPU_WEIGHT = 0.6;
const RAM_WEIGHT = 0.4;

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Compute the utilization score (0–100 scale) for a working server state entry.
 * @param {{ usedCPU: number, totalCPU: number, usedRAM: number, totalRAM: number }} srv
 * @returns {number}
 */
function utilizationScore(srv) {
  const cpuPct = (srv.usedCPU / srv.totalCPU) * 100;
  const ramPct = (srv.usedRAM / srv.totalRAM) * 100;
  return CPU_WEIGHT * cpuPct + RAM_WEIGHT * ramPct;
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
 * Run the greedy allocation algorithm.
 *
 * @param {import('./shared').TaskInput[]} tasks   - Ordered list of tasks to allocate
 * @param {import('./shared').ServerSnapshot[]} servers - Server state snapshots (not mutated)
 * @returns {import('./shared').AlgorithmResult}
 */
function runGreedy(tasks, servers) {
  // Deep-clone server state so we can update load without touching the original
  const working = buildServerWorkingCopy(servers);

  /** @type {Record<string, string|null>} */
  const assignments = {};
  const unassignable = [];

  for (const task of tasks) {
    let bestServerId = null;
    let bestScore = Infinity;

    for (const [serverId, srv] of Object.entries(working)) {
      if (srv.status === 'offline') continue;
      if (!canFit(srv, task)) continue;
      const score = utilizationScore(srv);
      if (score < bestScore) {
        bestScore = score;
        bestServerId = serverId;
      }
    }

    if (bestServerId !== null) {
      assignments[task.id] = bestServerId;
      applyAssignment(working, bestServerId, task);
    } else {
      assignments[task.id] = null;
      unassignable.push(task.id);
    }
  }

  return {
    algorithm: ALGORITHM_NAMES.GREEDY,
    assignments,
    unassignable,
    serverReports: buildServerReports(working),
    serversUsed: countServersUsed(working),
    serversAvailable: servers.length,
    tasksPlaced: tasks.length - unassignable.length,
    tasksTotal: tasks.length,
  };
}

module.exports = { runGreedy, utilizationScore, canFit };
