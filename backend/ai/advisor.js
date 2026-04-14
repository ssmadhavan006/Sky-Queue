/**
 * advisor.js
 * High-level AI interface for the backend.
 *
 * Responsibilities:
 *   - Provide 3 clear async methods for the 3 prompt roles
 *   - Automatically gather context from the engine (pool, metrics, tasks)
 *   - Implement a circuit breaker (3 consecutive failures disables calls)
 *   - Fallback gracefully when disabled
 */

'use strict';

const agent        = require('./agent');
const pool         = require('../engine/serverPool');
const metricsStore = require('../engine/metricsStore');

// ─── Circuit Breaker State ────────────────────────────────────────────────────

let _failCount = 0;
const MAX_FAILS = 3;

function isCircuitOpen() {
  return _failCount >= MAX_FAILS;
}

function recordSuccess() {
  _failCount = 0;
}

function recordFailure(err) {
  _failCount++;
  console.warn(`[advisor] AI call failed (${_failCount}/${MAX_FAILS}): ${err.message}`);
  if (isCircuitOpen()) {
    console.error('[advisor] CRITICAL: Circuit breaker open. AI advisor disabled.');
  }
}

/**
 * Safely execute an agent call. Returns null if circuit open or call fails.
 */
async function safeCall(promptType, context) {
  if (isCircuitOpen()) return null;

  try {
    const response = await agent.call(promptType, context);
    if (!response.cached) recordSuccess();
    return response;
  } catch (err) {
    recordFailure(err);
    return null;
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * ALLOCATION_ADVISOR
 * Recommends an algorithm for the given pending tasks.
 *
 * @param {import('../algorithms/shared').TaskInput[]} pendingTasks
 * @returns {Promise<import('./agent').AgentResponse>}
 */
async function getRecommendation(pendingTasks) {
  const fallback = {
    recommendation: 'greedy',
    reasoning:      isCircuitOpen() ? 'AI advisor offline (circuit breaker)' : 'Pending tasks arrived',
    confidence:     0,
    flags:          [],
    affectedServerIds: [],
    cached:         false,
  };

  if (!pendingTasks || pendingTasks.length === 0) return fallback;

  const summary = metricsStore.getSummary(pool);
  const context = {
    servers:           pool.getAllUtilization(),
    tasks:             pendingTasks,
    algorithmWins:     summary.algorithmWins,
    averageEfficiency: summary.averageEfficiency,
    historyCount:      summary.historyCount,
  };

  const res = await safeCall(agent.PROMPT_TYPES.ALLOCATION_ADVISOR, context);
  return res || fallback;
}

/**
 * POST_ALLOCATION_ANALYST
 * Explains why one algorithm won over the others.
 *
 * @param {import('../engine/allocator').AllocationComparison} comparison
 * @returns {Promise<import('./agent').AgentResponse>}
 */
async function analyzeResult(comparison) {
  const fallback = {
    recommendation: 'No action needed',
    reasoning:      isCircuitOpen() ? 'AI advisor offline' : 'Comparison complete.',
    confidence:     0,
    flags:          [],
    affectedServerIds: [],
    cached:         false,
  };

  if (!comparison || !comparison.winner) return fallback;

  const context = {
    comparison,
    winner: comparison.winner,
  };

  const res = await safeCall(agent.PROMPT_TYPES.POST_ALLOCATION_ANALYST, context);
  return res || fallback;
}

/**
 * ANOMALY_DETECTOR
 * Detects overhead trends or unusual workload patterns.
 *
 * @returns {Promise<import('./agent').AgentResponse>}
 */
async function detectAnomalies() {
  const fallback = {
    recommendation: 'System OK',
    reasoning:      isCircuitOpen() ? 'AI advisor offline' : 'No anomalies detected.',
    confidence:     0,
    flags:          [],
    affectedServerIds: [],
    cached:         false,
  };

  const context = {
    servers:       pool.getAllUtilization(),
    recentHistory: metricsStore.getHistory(),
  };

  const res = await safeCall(agent.PROMPT_TYPES.ANOMALY_DETECTOR, context);
  return res || fallback;
}

/**
 * Check if the advisor is currently functional.
 */
function isHealthy() {
  return !isCircuitOpen();
}

/**
 * Force-reset the circuit breaker.
 */
function resetBreaker() {
  _failCount = 0;
  console.log('[advisor] Circuit breaker reset manually');
}

module.exports = {
  getRecommendation,
  analyzeResult,
  detectAnomalies,
  isHealthy,
  resetBreaker,
};
