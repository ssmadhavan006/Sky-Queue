/**
 * routes/servers.js
 * Server state query and control endpoints.
 *
 * GET  /api/v1/servers                   — all servers with utilization
 * GET  /api/v1/servers/region/:region    — servers filtered by region tag
 * GET  /api/v1/servers/:id              — single server with expanded task objects
 * POST /api/v1/servers/reset            — reset pool to initial state
 */

'use strict';

const express = require('express');
const router  = express.Router();

const pool         = require('../engine/serverPool');
const taskStore    = require('../engine/taskStore');
const taskQueue    = require('../engine/taskQueue');
const metricsStore = require('../engine/metricsStore');
const wsEvents     = require('../websocket/events');

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * GET /api/v1/servers
 * Returns all servers enriched with current utilization percentages.
 */
router.get('/', (req, res) => {
  const servers = pool.getAll();
  const utilization = pool.getAllUtilization();

  // Merge server data with utilization snapshot
  const utilByServerId = Object.fromEntries(utilization.map(u => [u.serverId, u]));

  const result = servers.map(s => ({
    ...s,
    utilization: utilByServerId[s.id] ?? null,
  }));

  return res.json({
    count: result.length,
    servers: result,
  });
});

/**
 * GET /api/v1/servers/region/:region
 * Returns servers matching the given region tag.
 * Must appear BEFORE /:id to avoid "region" being captured as an ID.
 */
router.get('/region/:region', (req, res) => {
  const { region } = req.params;
  const servers = pool.getAll().filter(s => s.region === region);

  if (servers.length === 0) {
    return res.status(404).json({
      error: `No servers found for region "${region}"`,
      availableRegions: [...new Set(pool.getAll().map(s => s.region))],
    });
  }

  return res.json({
    region,
    count: servers.length,
    servers,
  });
});

/**
 * POST /api/v1/servers/reset
 * Resets the server pool to the initial servers.json state.
 * Clears all in-memory task data and metrics.
 * Broadcasts an updated SERVER_UPDATE event.
 * Must appear BEFORE /:id to avoid "reset" being captured as an ID.
 */
router.post('/reset', (req, res) => {
  try {
    // Re-init the pool from disk
    pool.init();

    // Clear all task state
    taskStore.clear();
    taskQueue.clear();

    // Reset metrics
    metricsStore.reset();

    // Broadcast fresh server state
    wsEvents.broadcast(wsEvents.EVENTS.SERVER_UPDATE, pool.getAllUtilization());

    console.log('[servers/reset] Pool, task store, queue, and metrics reset');

    return res.json({
      success: true,
      message: 'Pool reset to initial state from servers.json',
      servers: pool.getAll(),
    });
  } catch (err) {
    console.error('[servers/reset] Error:', err.message);
    return res.status(500).json({ error: `Reset failed: ${err.message}` });
  }
});

/**
 * GET /api/v1/servers/:id
 * Returns a single server with all assigned task objects expanded (not just IDs).
 */
router.get('/:id', (req, res) => {
  const server = pool.getById(req.params.id);

  if (!server) {
    return res.status(404).json({ error: `Server "${req.params.id}" not found` });
  }

  // Expand assigned task IDs → full task objects
  const expandedTasks = server.assignedTaskIds.map(taskId => {
    const task = taskStore.getById(taskId);
    return task ?? { id: taskId, _note: 'pre-seeded task — not in task store' };
  });

  const utilization = pool.getUtilization(server.id);

  return res.json({
    ...server,
    utilization,
    assignedTasks: expandedTasks,
  });
});
/**
 * POST /api/v1/servers/:id/offline
 * Manually force a server offline for testing algorithms.
 */
router.post('/:id/offline', (req, res) => {
  const { id } = req.params;
  try {
    pool.setStatus(id, pool.SERVER_STATUS.OFFLINE);
    wsEvents.broadcast(wsEvents.EVENTS.SERVER_UPDATE, pool.getAllUtilization());
    return res.json({ success: true, message: `Server ${id} is now offline` });
  } catch (err) {
    return res.status(404).json({ error: err.message });
  }
});

module.exports = router;
