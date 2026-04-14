/**
 * metricsStore.js
 * In-memory metrics accumulator.
 *
 * Tracks:
 *   - Algorithm win counts
 *   - Per-algorithm efficiency score history (rolling average)
 *   - Total tasks processed and total unassignable
 *   - Allocation event history (last 100 events)
 */

'use strict';

const { METRICS_HISTORY_MAX } = require('../config/constants');

// ─── State ────────────────────────────────────────────────────────────────────

const MAX_HISTORY = METRICS_HISTORY_MAX;

const _state = {
  totalTasksProcessed: 0,
  totalUnassignable:   0,

  algorithmWins: {
    greedy:      0,
    binPacking:  0,
    genetic:     0,
  },

  /** Running sum + count for rolling average efficiency per algorithm */
  algorithmEfficiency: {
    greedy:     { sum: 0, count: 0 },
    binPacking: { sum: 0, count: 0 },
    genetic:    { sum: 0, count: 0 },
  },

  /** @type {AllocationEvent[]} */
  history: [],
};

// ─── Types ────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} AllocationEvent
 * @property {string} timestamp
 * @property {number} batchSize
 * @property {string} winner
 * @property {number} tasksPlaced
 * @property {number} tasksUnassignable
 * @property {{ greedy: number, binPacking: number, genetic: number }} efficiencyScores
 * @property {{ greedy: number, binPacking: number, genetic: number }} executionTimesMs
 */

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Record the outcome of one allocator run.
 * @param {import('./allocator').AllocationComparison} comparison
 */
function record(comparison) {
  if (!comparison || !comparison.algorithms || comparison.algorithms.length === 0) return;

  _state.totalTasksProcessed += comparison.tasksSubmitted;
  _state.totalUnassignable   += comparison.unassignable.length;

  // Track algorithm win
  if (comparison.winner && _state.algorithmWins[comparison.winner] !== undefined) {
    _state.algorithmWins[comparison.winner]++;
  }

  // Build a lookup for quick access
  const byAlgo = {};
  const efficiencyScores    = {};
  const executionTimesMs    = {};

  for (const meta of comparison.algorithms) {
    byAlgo[meta.algorithm] = meta;
    efficiencyScores[meta.algorithm] = meta.efficiencyScore;
    executionTimesMs[meta.algorithm] = meta.executionTimeMs;

    // Rolling efficiency average
    if (_state.algorithmEfficiency[meta.algorithm]) {
      _state.algorithmEfficiency[meta.algorithm].sum   += meta.efficiencyScore;
      _state.algorithmEfficiency[meta.algorithm].count += 1;
    }
  }

  /** @type {AllocationEvent} */
  const event = {
    timestamp:          new Date().toISOString(),
    batchSize:          comparison.tasksSubmitted,
    winner:             comparison.winner,
    tasksPlaced:        comparison.committed.length,
    tasksUnassignable:  comparison.unassignable.length,
    efficiencyScores,
    executionTimesMs,
    algorithms:         comparison.algorithms,
  };

  _state.history.push(event);

  // Keep only the last MAX_HISTORY events
  if (_state.history.length > MAX_HISTORY) {
    _state.history.shift();
  }
}

/**
 * Compute and return the current summary snapshot.
 * @param {import('./serverPool')} pool   — pass the pool module so we can pull live utilization
 * @returns {object}
 */
function getSummary(pool) {
  const avgEfficiency = {};
  for (const [algo, data] of Object.entries(_state.algorithmEfficiency)) {
    avgEfficiency[algo] = data.count === 0
      ? null
      : +(data.sum / data.count).toFixed(6);
  }

  const poolUtilization = pool.getAllUtilization();

  const totalCPU = poolUtilization.reduce((s, u) => s + u.totalCPU, 0);
  const usedCPU  = poolUtilization.reduce((s, u) => s + u.cpuUsedCores, 0);
  const totalRAM = poolUtilization.reduce((s, u) => s + u.totalRAM, 0);
  const usedRAM  = poolUtilization.reduce((s, u) => s + u.ramUsedGB, 0);

  return {
    totalTasksProcessed: _state.totalTasksProcessed,
    totalUnassignable:   _state.totalUnassignable,
    algorithmWins:       { ..._state.algorithmWins },
    averageEfficiency:   avgEfficiency,
    poolUtilization,
    globalCpuPercent:    totalCPU > 0 ? +((usedCPU / totalCPU) * 100).toFixed(1) : 0,
    globalRamPercent:    totalRAM > 0 ? +((usedRAM / totalRAM) * 100).toFixed(1) : 0,
    historyCount:        _state.history.length,
  };
}

/**
 * Return the allocation event history (up to last 100).
 * @returns {AllocationEvent[]}
 */
function getHistory() {
  return [..._state.history];
}

/**
 * Reset all metrics (called on pool reset).
 */
function reset() {
  _state.totalTasksProcessed = 0;
  _state.totalUnassignable   = 0;
  _state.algorithmWins.greedy     = 0;
  _state.algorithmWins.binPacking = 0;
  _state.algorithmWins.genetic    = 0;
  _state.algorithmEfficiency.greedy     = { sum: 0, count: 0 };
  _state.algorithmEfficiency.binPacking = { sum: 0, count: 0 };
  _state.algorithmEfficiency.genetic    = { sum: 0, count: 0 };
  _state.history.length = 0;
  console.log('[metricsStore] Reset');
}

module.exports = { record, getSummary, getHistory, reset };
