/**
 * allocator.js
 * Orchestrator — runs all three algorithms against the same server snapshot,
 * compares results, picks a winner, and commits the winning assignments.
 *
 * Efficiency score formula:
 *   placementRate  = tasksPlaced / tasksTotal
 *   utilVariance   = variance of per-server utilScore across all servers
 *                    (utilScore = 0.6*cpuPct + 0.4*ramPct, 0–100 scale)
 *   maxVariance    = 100^2 (theoretical maximum variance, for normalisation)
 *   balanceScore   = 1 – (utilVariance / maxVariance)
 *   efficiencyScore = placementRate * balanceScore            (0–1)
 *
 * Tie-break rules:
 *   If algorithms are within 5% efficiency of the best score, the AI advisor's
 *   pick is chosen. If no AI pick fits, falls back to: genetic > binPacking > greedy.
 */

'use strict';

const { runGreedy }     = require('../algorithms/greedy');
const { runBinPacking } = require('../algorithms/binPacking');
const { runGenetic }    = require('../algorithms/genetic');

const pool    = require('./serverPool');
const advisor = require('../ai/advisor');

// ─── Types ────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} AlgorithmMeta
 * @property {string} algorithm
 * @property {import('../algorithms/shared').AlgorithmResult} result
 * @property {number} executionTimeMs
 * @property {number} efficiencyScore   0–1
 */

/**
 * @typedef {Object} AllocationComparison
 * @property {AlgorithmMeta[]} algorithms      - One entry per algorithm
 * @property {string}          winner          - Algorithm name that won
 * @property {number}          tasksSubmitted
 * @property {string[]}        committed       - Task IDs actually committed to the pool
 * @property {string[]}        unassignable    - Task IDs no algorithm could place
 * @property {object}          [aiRecommendation]
 * @property {object}          [aiAnalysis]
 */

// ─── Efficiency scoring ───────────────────────────────────────────────────────

function serverUtilScore(report) {
  return 0.6 * report.cpuPercent + 0.4 * report.ramPercent;
}

function computeEfficiency(result) {
  if (result.tasksTotal === 0) return 0;

  const placementRate = result.tasksPlaced / result.tasksTotal;

  const reports = Object.values(result.serverReports);
  if (reports.length === 0) return 0;
  
  const scores  = reports.map(serverUtilScore);
  const mean    = scores.reduce((a, b) => a + b, 0) / scores.length;
  const variance = scores.reduce((sum, s) => sum + (s - mean) ** 2, 0) / scores.length;

  const balanceScore = 1 - variance / 10000;
  return +(placementRate * Math.max(0, balanceScore)).toFixed(6);
}

// ─── Runner ───────────────────────────────────────────────────────────────────

function timed(fn, tasks, servers, opts) {
  const start  = process.hrtime.bigint();
  const result = fn(tasks, servers, opts);
  const end    = process.hrtime.bigint();
  const ms     = Number(end - start) / 1_000_000;

  return {
    algorithm:       result.algorithm,
    result,
    executionTimeMs: +ms.toFixed(3),
    efficiencyScore: computeEfficiency(result),
  };
}

const TIE_BREAK_ORDER = ['greedy', 'binPacking', 'genetic'];

/**
 * Pick the winning algorithm from a list of AlgorithmMeta entries.
 * Incorporates the AI advisor's pick if scores are within 5%.
 */
function pickWinner(metas, aiPick) {
  const bestScore = Math.max(...metas.map(m => m.efficiencyScore));
  
  // Find all algorithms within 5% of the best score
  const threshold = bestScore * 0.95;
  const competitive = metas.filter(m => m.efficiencyScore >= threshold);

  // If the AI's pick is among the competitive algorithms, use it!
  if (aiPick) {
    const aiWinner = competitive.find(m => m.algorithm === aiPick);
    if (aiWinner) return aiWinner;
  }

  // Otherwise, strict tie-breaking among the highest scorers
  return metas.reduce((best, current) => {
    if (current.efficiencyScore > best.efficiencyScore) return current;
    if (current.efficiencyScore === best.efficiencyScore) {
      return TIE_BREAK_ORDER.indexOf(current.algorithm) >
             TIE_BREAK_ORDER.indexOf(best.algorithm)
        ? current
        : best;
    }
    return best;
  });
}

// ─── Commit ───────────────────────────────────────────────────────────────────

function commitAssignments(winnerResult, tasks) {
  const taskMap = Object.fromEntries(tasks.map(t => [t.id, t]));
  const committed    = [];
  const unassignable = [...winnerResult.unassignable];

  for (const [taskId, serverId] of Object.entries(winnerResult.assignments)) {
    if (serverId === null) continue;
    const task = taskMap[taskId];
    if (!task) continue;

    try {
      pool.assignTask(serverId, taskId, task.requiredCPU, task.requiredRAM);
      committed.push(taskId);
    } catch (err) {
      console.error(`[allocator] Failed to commit task ${taskId} to ${serverId}: ${err.message}`);
      unassignable.push(taskId);
    }
  }

  return { committed, unassignable };
}

// ─── Main export ──────────────────────────────────────────────────────────────

/**
 * Allocate a batch of pending tasks using all three algorithms, compare, and commit.
 *
 * @param {import('../algorithms/shared').TaskInput[]} tasks
 * @param {{ gaOptions?: { seed?: number }, commit?: boolean }} [options]
 * @returns {Promise<AllocationComparison>}
 */
async function allocate(tasks, options = {}) {
  if (!tasks || tasks.length === 0) {
    return {
      algorithms:      [],
      winner:          null,
      tasksSubmitted:  0,
      committed:       [],
      unassignable:    [],
    };
  }

  const { commit = true, gaOptions = {} } = options;

  // 1. Ask the AI advisor for a recommendation BEFORE running
  console.log('[allocator] Requesting AI advisor recommendation...');
  const aiRecommendation = await advisor.getRecommendation(tasks);
  const aiPick = (aiRecommendation && aiRecommendation.recommendation) ? aiRecommendation.recommendation.toLowerCase().replace(/[^a-z]/g, '') : null;
  // normalize 'greedy' vs 'Greedy' vs 'greedy algorithm' -> 'greedy' 'binPacking' -> 'binpacking'
  const normalizedAiPick = aiPick && aiPick.includes('genetic') ? 'genetic' : 
                           aiPick && aiPick.includes('bin') ? 'binPacking' : 
                           aiPick && aiPick.includes('greedy') ? 'greedy' : null;
  
  if (normalizedAiPick) {
    console.log(`[allocator] AI Recommendation: ${normalizedAiPick} (${Math.round(aiRecommendation.confidence*100)}% confidence)`);
  }

  // 2. Take a consistent snapshot of server state ONCE
  const servers = pool.getAll();

  // 3. Run all three algorithms
  const greedyMeta  = timed(runGreedy,     tasks, servers);
  const bpMeta      = timed(runBinPacking, tasks, servers);
  const gaMeta      = timed(runGenetic,    tasks, servers, gaOptions);

  const metas   = [greedyMeta, bpMeta, gaMeta];
  const winner  = pickWinner(metas, normalizedAiPick);

  console.log(
    `[allocator] Greedy=${greedyMeta.efficiencyScore.toFixed(4)} | ` +
    `BinPacking=${bpMeta.efficiencyScore.toFixed(4)} | ` +
    `Genetic=${gaMeta.efficiencyScore.toFixed(4)} | ` +
    `Winner=${winner.algorithm}`
  );

  // 4. Commit the best result to the live pool (unless dry-run)
  let committed    = [];
  let unassignable = [...winner.result.unassignable];

  if (commit) {
    const c = commitAssignments(winner.result, tasks);
    committed    = c.committed;
    unassignable = c.unassignable;
    pool.integrityCheck();
  }

  const comparison = {
    algorithms: metas.map(m => ({
      algorithm:       m.algorithm,
      executionTimeMs: m.executionTimeMs,
      efficiencyScore: m.efficiencyScore,
      tasksPlaced:     m.result.tasksPlaced,
      tasksTotal:      m.result.tasksTotal,
      serversUsed:     m.result.serversUsed,
      serverReports:   m.result.serverReports,
      assignments:     m.result.assignments,
      unassignable:    m.result.unassignable,
    })),
    winner:          winner.algorithm,
    tasksSubmitted:  tasks.length,
    committed,
    unassignable,
    aiRecommendation,
  };

  // 5. Ask the AI advisor for a post-allocation analysis
  console.log('[allocator] Requesting AI post-allocation analysis...');
  const aiAnalysis = await advisor.analyzeResult(comparison);
  comparison.aiAnalysis = aiAnalysis;

  return comparison;
}

module.exports = {
  allocate,
  computeEfficiency,
  pickWinner,
};
