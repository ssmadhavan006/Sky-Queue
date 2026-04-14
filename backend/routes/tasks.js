/**
 * routes/tasks.js
 * Task submission and query endpoints.
 *
 * POST /api/v1/tasks/submit    — submit 1 or more tasks, run allocator, return result
 * POST /api/v1/tasks/batch     — generate N tasks from a template, submit them
 * GET  /api/v1/tasks/queue     — current pending queue snapshot
 * GET  /api/v1/tasks/:id       — single task with full history
 */

'use strict';

const express  = require('express');
const path     = require('path');
const fs       = require('fs');

const router        = express.Router();
const taskStore     = require('../engine/taskStore');
const taskQueue     = require('../engine/taskQueue');
const allocator     = require('../engine/allocator');
const metricsStore  = require('../engine/metricsStore');
const wsEvents      = require('../websocket/events');
const pool          = require('../engine/serverPool');

const {
  validateTaskSubmission,
  validateBatchRequest,
} = require('../middleware/validateTask');

// ─── Template data ────────────────────────────────────────────────────────────

const TEMPLATES_PATH = path.join(__dirname, '../data/taskTemplates.json');
let _templates = null;

function getTemplates() {
  if (!_templates) {
    try {
      _templates = JSON.parse(fs.readFileSync(TEMPLATES_PATH, 'utf-8'));
    } catch {
      _templates = [];
    }
  }
  return _templates;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Convert a validated raw task body into a TaskInput ready for the allocator.
 * Generates a unique ID and stores the task.
 */
function buildAndStoreTask(raw) {
  const id = taskStore.generateId();
  const task = {
    id,
    name:        raw.name,
    requiredCPU: raw.requiredCPU,
    requiredRAM: raw.requiredRAM,
    priority:    raw.priority,
    type:        raw.type,
  };
  taskStore.add(task);
  taskQueue.push(task);
  return task;
}

/**
 * Run the allocator on the current queue contents and commit.
 * Updates task store statuses from the comparison result.
 * Broadcasts WebSocket events.
 * Returns the comparison object.
 */
async function runAllocationCycle(tasks) {
  const comparison = await allocator.allocate(tasks, { commit: true });

  // Update task store statuses based on allocation outcome
  const winnerMeta = comparison.algorithms.find(a => a.algorithm === comparison.winner);

  if (winnerMeta) {
    for (const [taskId, serverId] of Object.entries(winnerMeta.assignments)) {
      const status = serverId ? 'assigned' : 'unassignable';
      taskStore.updateStatus(taskId, status, serverId, comparison.winner);
    }
  }

  // Record in metrics
  metricsStore.record(comparison);

  // Broadcast over WebSocket
  wsEvents.broadcastAllocationResult(comparison, pool);

  return comparison;
}

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * POST /api/v1/tasks/submit
 * Body: single task object OR array of task objects.
 */
router.post('/submit', validateTaskSubmission, async (req, res) => {
  const rawTasks = req.validatedTasks; // set by middleware

  const tasks = rawTasks.map(buildAndStoreTask);

  // Drain the queue in priority order for allocation
  const toAllocate = [];
  let t;
  while ((t = taskQueue.pop()) !== null) {
    toAllocate.push(t);
  }

  const comparison = await runAllocationCycle(toAllocate);

  return res.status(200).json({
    success: true,
    tasksSubmitted: tasks.length,
    comparison,
  });
});

/**
 * POST /api/v1/tasks/batch
 * Body: { templateId: string, count: number }
 * Generates `count` tasks from the named template with slight randomization.
 */
router.post('/batch', validateBatchRequest, async (req, res) => {
  const { templateId, count } = req.body;
  const templates = getTemplates();
  const template  = templates.find(t => t.templateId === templateId);

  if (!template) {
    return res.status(404).json({
      error: `Template "${templateId}" not found`,
      available: templates.map(t => t.templateId),
    });
  }

  const tasks = [];

  for (let i = 0; i < count; i++) {
    // ±15% randomization on CPU and RAM
    const jitter = () => 1 + (Math.random() - 0.5) * 0.3;
    const cpuRaw = +(template.requiredCPU * jitter()).toFixed(2);
    const ramRaw = +(template.requiredRAM * jitter()).toFixed(2);

    const raw = {
      name:        `${template.name} #${i + 1}`,
      requiredCPU: Math.min(32,  Math.max(0.1, cpuRaw)),
      requiredRAM: Math.min(128, Math.max(0.1, ramRaw)),
      priority:    template.priority,
      type:        template.type,
    };

    tasks.push(buildAndStoreTask(raw));
  }

  // Drain queue in priority order
  const toAllocate = [];
  let t;
  while ((t = taskQueue.pop()) !== null) {
    toAllocate.push(t);
  }

  const comparison = await runAllocationCycle(toAllocate);

  return res.status(200).json({
    success: true,
    templateUsed: templateId,
    tasksGenerated: count,
    comparison,
  });
});

/**
 * GET /api/v1/tasks/queue
 * Returns the current pending queue (does not modify it).
 */
router.get('/queue', (req, res) => {
  const queue = taskQueue.peek();
  return res.json({
    size: queue.length,
    tasks: queue,
  });
});

/**
 * GET /api/v1/tasks/recent
 * Returns the 20 most recently submitted tasks across all statuses.
 * Used by the queue panel to show live task activity.
 */
router.get('/recent', (req, res) => {
  const all = taskStore.getAll()
    .sort((a, b) => b.submittedAt - a.submittedAt)
    .slice(0, 20);
  return res.json({ count: all.length, tasks: all });
});

/**
 * GET /api/v1/tasks/:id
 * Returns a single task with its full history.
 */
router.get('/:id', (req, res) => {
  const task = taskStore.getById(req.params.id);
  if (!task) {
    return res.status(404).json({ error: `Task "${req.params.id}" not found` });
  }
  return res.json(task);
});

module.exports = router;
