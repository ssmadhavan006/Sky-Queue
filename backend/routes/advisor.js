/**
 * routes/advisor.js
 * Read-only AI advisor endpoints.
 *
 * GET /api/v1/advisor/recommend — Recommend an algorithm for the current pending queue
 * GET /api/v1/advisor/anomalies — Detect anomalies in current pool/history
 * POST /api/v1/advisor/reset    — Force-reset the circuit breaker
 */

'use strict';

const express = require('express');
const router  = express.Router();

const advisor   = require('../ai/advisor');
const taskQueue = require('../engine/taskQueue');

/**
 * GET /api/v1/advisor/recommend
 */
router.get('/recommend', async (req, res) => {
  const queue = taskQueue.peek();
  const recommendation = await advisor.getRecommendation(queue);

  return res.json({
    status: advisor.isHealthy() ? 'ok' : 'circuit_open',
    queueSize: queue.length,
    ...recommendation,
  });
});

/**
 * GET /api/v1/advisor/anomalies
 */
router.get('/anomalies', async (req, res) => {
  const anomalyReport = await advisor.detectAnomalies();

  return res.json({
    status: advisor.isHealthy() ? 'ok' : 'circuit_open',
    ...anomalyReport,
  });
});

/**
 * POST /api/v1/advisor/reset
 */
router.post('/reset', (req, res) => {
  advisor.resetBreaker();
  return res.json({
    message: 'Advisor circuit breaker reset',
    status: 'ok',
  });
});

module.exports = router;
