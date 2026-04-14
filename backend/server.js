/**
 * server.js
 * Express + WebSocket entry point for the Cloud-AI task allocator.
 *
 * HTTP API:  http://localhost:3001/api/v1/...
 * WebSocket: ws://localhost:3001/ws
 *
 * Startup sequence:
 *   1. Load environment variables
 *   2. Initialize server pool from servers.json
 *   3. Run pool integrity check
 *   4. Log pool summary
 *   5. Start HTTP server
 *   6. Attach WebSocket server to the same HTTP server
 */

'use strict';

require('dotenv').config();

const http    = require('http');
const express = require('express');
const cors    = require('cors');

const pool         = require('./engine/serverPool');
const metricsStore = require('./engine/metricsStore');
const lifecycle    = require('./engine/lifecycle');
const wsEvents     = require('./websocket/events');

const tasksRoute   = require('./routes/tasks');
const serversRoute = require('./routes/servers');
const metricsRoute = require('./routes/metrics');
const advisorRoute = require('./routes/advisor');

// ─── Config ───────────────────────────────────────────────────────────────────

const PORT            = parseInt(process.env.PORT ?? '3001', 10);
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN ?? 'http://localhost:3000';

// ─── Express app ──────────────────────────────────────────────────────────────

const app = express();

// ── CORS ──
app.use(cors({
  origin: [FRONTEND_ORIGIN, `http://localhost:${PORT}`],
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
}));

// ── Body parsing ──
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));

// ── Request logger ──
app.use((req, _res, next) => {
  req._startTime = process.hrtime.bigint();
  next();
});

app.use((req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = function (body) {
    const elapsed = Number(process.hrtime.bigint() - (req._startTime ?? process.hrtime.bigint())) / 1_000_000;
    console.log(`[${req.method}] ${req.originalUrl} → ${res.statusCode} (${elapsed.toFixed(1)} ms)`);

    // Standardize envelope
    let envelope;
    if (body && typeof body === 'object' && ('success' in body || 'error' in body)) {
      if (body.error !== undefined) {
        const { error, details, ...rest } = body;
        envelope = { success: false, data: Object.keys(rest).length ? rest : (details ? { details } : null), error };
      } else {
        const { success, data, error, ...rest } = body;
        if (data !== undefined && Object.keys(rest).length === 0) {
          envelope = { success, data, error: error || null };
        } else {
          envelope = { success, data: rest, error: null };
        }
      }
    } else {
      envelope = { success: res.statusCode < 400, data: body || null, error: null };
    }

    return originalJson(envelope);
  };
  next();
});

// ── Routes ──
app.use('/api/v1/tasks',   tasksRoute);
app.use('/api/v1/servers', serversRoute);
app.use('/api/v1/metrics', metricsRoute);
app.use('/api/v1/advisor', advisorRoute);

// ── Health check ──
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    wsClients: wsEvents.clientCount(),
    timestamp: new Date().toISOString(),
  });
});

// ── Serve Frontend ──
const path = require('path');
app.use(express.static(path.join(__dirname, '../frontend')));

// ── 404 catch-all ──
app.use((req, res) => {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
});

// ── Global error handler ──
app.use((err, req, res, _next) => {
  console.error('[server] Unhandled error:', err.message, err.stack);
  res.status(500).json({
    error: 'Internal server error',
    message: process.env.NODE_ENV === 'development' ? err.message : undefined,
  });
});

// ─── Startup ──────────────────────────────────────────────────────────────────

function logPoolSummary() {
  const servers = pool.getAll();
  const utilizations = pool.getAllUtilization();

  console.log('\n┌─ Server Pool ─────────────────────────────────────────────────');
  servers.forEach(s => {
    const u = utilizations.find(u => u.serverId === s.id);
    const cpuBar = u ? `CPU ${u.cpuPercent.toFixed(1).padStart(5)}%` : '';
    const ramBar = u ? `RAM ${u.ramPercent.toFixed(1).padStart(5)}%` : '';
    console.log(`│  ${s.name.padEnd(22)} ${s.region.padEnd(10)} ${s.status.padEnd(12)} ${cpuBar}  ${ramBar}`);
  });
  console.log('└────────────────────────────────────────────────────────────────\n');
}

async function start() {
  console.log('[server] Initializing server pool...');
  pool.init();

  console.log('[server] Running pool integrity check...');
  const { valid, errors } = pool.integrityCheck();
  if (!valid) {
    console.warn(`[server] Pool has ${errors.length} integrity issue(s) on startup — continuing`);
  }

  logPoolSummary();

  // Create HTTP server — WS will be attached to this same server
  const httpServer = http.createServer(app);

  // Attach WebSocket layer
  wsEvents.attach(httpServer, { pool, metricsStore });

  console.log('[server] Starting Task Lifecycle GC daemon...');
  lifecycle.start();

  httpServer.listen(PORT, () => {
    console.log(`[server] HTTP  → http://localhost:${PORT}`);
    console.log(`[server] WS   → ws://localhost:${PORT}/ws`);
    console.log(`[server] CORS → ${FRONTEND_ORIGIN}`);
    console.log('[server] Ready ✓\n');
  });

  // Graceful shutdown
  const shutdown = async (signal) => {
    console.log(`\n[server] ${signal} received — shutting down gracefully`);
    lifecycle.stop();
    
    // Force close after 1 second if graceful shutdown hangs on keep-alive connections
    setTimeout(() => {
      console.log('[server] Forcing raw exit');
      process.exit(0);
    }, 1000);

    try {
      await wsEvents.close();
      httpServer.close(() => {
        console.log('[server] HTTP server closed');
        process.exit(0);
      });
    } catch (err) {
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT',  () => shutdown('SIGINT'));
}

start().catch(err => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});

module.exports = app; // export for testing
