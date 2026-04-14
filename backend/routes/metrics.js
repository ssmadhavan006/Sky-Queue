/**
 * routes/metrics.js
 * Metrics and analytics endpoints.
 *
 * GET /api/v1/metrics/summary — current pool + algorithm performance snapshot
 * GET /api/v1/metrics/history — last 100 allocation events time-series
 */

'use strict';

const express = require('express');
const router  = express.Router();

const metricsStore = require('../engine/metricsStore');
const pool         = require('../engine/serverPool');
const taskStore    = require('../engine/taskStore');

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * GET /api/v1/metrics/summary
 * Returns:
 *   - Total tasks processed and unassignable counts
 *   - Algorithm win counts and average efficiency scores
 *   - Current pool utilization snapshot
 *   - Task status breakdown from the task store
 */
router.get('/summary', (req, res) => {
  const summary = metricsStore.getSummary(pool);
  const taskCounts = taskStore.counts();

  return res.json({
    ...summary,
    taskCounts,
    generatedAt: new Date().toISOString(),
  });
});

/**
 * GET /api/v1/metrics/history
 * Returns the time-series of allocation events (last ≤100).
 * Each event includes: timestamp, batchSize, winner, placement counts,
 * efficiency scores per algorithm, and execution times per algorithm.
 */
router.get('/history', (req, res) => {
  const history = metricsStore.getHistory();

  return res.json(history);
});

/**
 * GET /api/v1/metrics
 * Convenience alias → /summary (used by frontend main.js)
 */
router.get('/', (req, res) => {
  const summary = metricsStore.getSummary(pool);
  const taskCounts = require('../engine/taskStore').counts();
  return res.json({
    ...summary,
    taskCounts,
    generatedAt: new Date().toISOString(),
  });
});

module.exports = router;
