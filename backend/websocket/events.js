/**
 * events.js
 * WebSocket broadcast layer.
 *
 * Runs a ws.Server attached to the SAME HTTP server as Express (upgrade handling).
 * All connected clients receive JSON messages of shape: { type, payload, timestamp }
 *
 * Event types:
 *   SERVER_UPDATE        — after every allocation, full updated server list
 *   TASK_ASSIGNED        — per-task assignment detail from winning algorithm
 *   ALLOCATION_COMPLETE  — full comparison object from allocator
 *   METRICS_UPDATE       — periodic (5 s) current metrics summary
 *
 * Usage:
 *   const ws = require('./websocket/events');
 *   ws.attach(httpServer);            // call once in server.js
 *   ws.broadcast(ws.EVENTS.SERVER_UPDATE, payload);
 */

'use strict';

const { WebSocketServer } = require('ws');
const { WS_METRICS_INTERVAL_MS } = require('../config/constants');

// ─── Event name constants ─────────────────────────────────────────────────────

const EVENTS = {
  SERVER_UPDATE:       'SERVER_UPDATE',
  TASK_ASSIGNED:       'TASK_ASSIGNED',
  ALLOCATION_COMPLETE: 'ALLOCATION_COMPLETE',
  METRICS_UPDATE:      'METRICS_UPDATE',
};

// ─── Module state ─────────────────────────────────────────────────────────────

/** @type {WebSocketServer|null} */
let _wss = null;
let _metricsInterval = null;

// ─── Attach to HTTP server ────────────────────────────────────────────────────

/**
 * Attach the WebSocket server to an existing Node HTTP server.
 * Must be called exactly once during startup.
 *
 * @param {import('http').Server} httpServer
 * @param {object} deps  — { pool, metricsStore } injected to avoid circular requires
 */
function attach(httpServer, deps = {}) {
  if (_wss) {
    console.warn('[ws] WebSocket server already attached — skipping');
    return;
  }

  _wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  _wss.on('connection', (socket, req) => {
    const ip = req.socket.remoteAddress || 'unknown';
    console.log(`[ws] Client connected: ${ip} (total: ${_wss.clients.size})`);

    // Send a welcome snapshot immediately on connect
    if (deps.pool) {
      _send(socket, EVENTS.SERVER_UPDATE, deps.pool.getAllUtilization());
    }

    socket.on('close', () => {
      console.log(`[ws] Client disconnected: ${ip} (total: ${_wss.clients.size})`);
    });

    socket.on('error', (err) => {
      console.error(`[ws] Socket error from ${ip}:`, err.message);
    });
  });

  _wss.on('error', (err) => {
    console.error('[ws] WebSocketServer error:', err.message);
  });

  // Start periodic metrics push (every 5 s)
  if (deps.pool && deps.metricsStore) {
    _metricsInterval = setInterval(() => {
      const summary = deps.metricsStore.getSummary(deps.pool);
      broadcast(EVENTS.METRICS_UPDATE, summary);
    }, WS_METRICS_INTERVAL_MS);

    // Allow the process to exit even if this interval is live
    _metricsInterval.unref();
  }

  console.log('[ws] WebSocket server attached at path /ws');
}

// ─── Sending helpers ──────────────────────────────────────────────────────────

/**
 * Send a typed event to a single socket.
 * @param {import('ws').WebSocket} socket
 * @param {string} type
 * @param {*} payload
 */
function _send(socket, type, payload) {
  if (socket.readyState !== 1 /* OPEN */) return;
  try {
    socket.send(JSON.stringify({ type, payload, timestamp: new Date().toISOString() }));
  } catch (err) {
    console.error(`[ws] Failed to send ${type}:`, err.message);
  }
}

/**
 * Broadcast a typed event to ALL connected clients.
 * Safe to call even before attach() — silently no-ops.
 * @param {string} type
 * @param {*} payload
 */
function broadcast(type, payload) {
  if (!_wss) return;
  const message = JSON.stringify({ type, payload, timestamp: new Date().toISOString() });
  for (const client of _wss.clients) {
    if (client.readyState === 1 /* OPEN */) {
      try {
        client.send(message);
      } catch (err) {
        console.error(`[ws] Broadcast error (${type}):`, err.message);
      }
    }
  }
}

/**
 * Broadcast the full suite of post-allocation events derived from a comparison object.
 *
 * @param {import('../engine/allocator').AllocationComparison} comparison
 * @param {import('../engine/serverPool')} pool
 */
function broadcastAllocationResult(comparison, pool) {
  // 1. Per-task assignment events from the winning algorithm
  const winnerMeta = comparison.algorithms.find(a => a.algorithm === comparison.winner);
  if (winnerMeta) {
    for (const [taskId, serverId] of Object.entries(winnerMeta.assignments)) {
      broadcast(EVENTS.TASK_ASSIGNED, {
        taskId,
        serverId,
        algorithm: comparison.winner,
        placed: serverId !== null,
      });
    }
  }

  // 2. Full comparison result
  broadcast(EVENTS.ALLOCATION_COMPLETE, comparison);

  // 3. Updated server utilization
  broadcast(EVENTS.SERVER_UPDATE, pool.getAllUtilization());
}

/**
 * Return the count of currently connected WebSocket clients.
 * @returns {number}
 */
function clientCount() {
  return _wss ? _wss.clients.size : 0;
}

/**
 * Gracefully close the WebSocket server and stop metrics interval.
 * @returns {Promise<void>}
 */
function close() {
  if (_metricsInterval) clearInterval(_metricsInterval);
  return new Promise((resolve, reject) => {
    if (!_wss) return resolve();
    _wss.close(err => (err ? reject(err) : resolve()));
  });
}

module.exports = {
  attach,
  broadcast,
  broadcastAllocationResult,
  clientCount,
  close,
  EVENTS,
};
