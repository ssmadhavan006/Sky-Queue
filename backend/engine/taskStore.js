/**
 * taskStore.js
 * Persistent in-memory store for ALL tasks ever submitted in this session.
 *
 * Responsibilities:
 *   - Give every generated task a unique ID
 *   - Keep full task objects (including status history) accessible by ID
 *   - Expose aggregate queries used by routes and metrics
 *
 * The taskQueue (engine/taskQueue.js) handles ordering of PENDING tasks.
 * taskStore is the authoritative record for completed, assigned, failed tasks.
 */

'use strict';

const { TASK_TTL_MIN_MS, TASK_TTL_MAX_MS } = require('../config/constants');

// ─── In-memory store ──────────────────────────────────────────────────────────

/** @type {Map<string, StoredTask>} */
const _store = new Map();

let _counter = 1;

// ─── Types ────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} StatusEvent
 * @property {string} status
 * @property {string} timestamp
 * @property {string} [note]
 */

/**
 * @typedef {Object} StoredTask
 * @property {string}        id
 * @property {string}        name
 * @property {number}        requiredCPU
 * @property {number}        requiredRAM
 * @property {number}        priority
 * @property {string}        type
 * @property {string}        submittedAt
 * @property {string}        status              - latest status
 * @property {string|null}   assignedServerId
 * @property {string|null}   assignedAlgorithm
 * @property {StatusEvent[]} history             - full status timeline
 * @property {number}        ttlMs               - lifetime in milliseconds allocated for background simulation
 * @property {number|null}   startedMs           - epoch ms tracking when this started
 */

// ─── Helpers ──────────────────────────────────────────────────────────────────

function _now() {
  return new Date().toISOString();
}

function _padded(n) {
  return String(n).padStart(6, '0');
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Generate a unique task ID.
 * Format: task-<zero-padded-counter>  e.g. task-000001
 * @returns {string}
 */
function generateId() {
  return `task-${_padded(_counter++)}`;
}

/**
 * Add a new task to the store.
 * @param {object} taskInput  - Must include id, name, requiredCPU, requiredRAM, priority, type
 * @returns {StoredTask}
 */
function add(taskInput) {
  const now = _now();
  /** @type {StoredTask} */
  const task = {
    id:                taskInput.id,
    name:              taskInput.name,
    requiredCPU:       taskInput.requiredCPU,
    requiredRAM:       taskInput.requiredRAM,
    priority:          taskInput.priority,
    type:              taskInput.type,
    submittedAt:       now,
    status:            'pending',
    assignedServerId:  null,
    assignedAlgorithm: null,
    history:           [{ status: 'pending', timestamp: now }],
    ttlMs:             TASK_TTL_MIN_MS + Math.floor(Math.random() * (TASK_TTL_MAX_MS - TASK_TTL_MIN_MS)), // Variable interval
    startedMs:         null,
  };
  _store.set(task.id, task);
  return task;
}

/**
 * Look up a task by ID. Returns null if not found.
 * @param {string} id
 * @returns {StoredTask|null}
 */
function getById(id) {
  return _store.get(id) ?? null;
}

/**
 * Return all stored tasks as an array.
 * @returns {StoredTask[]}
 */
function getAll() {
  return Array.from(_store.values());
}

/**
 * Update a task's status, serverId, and algorithm after allocation.
 * @param {string}      id
 * @param {string}      status
 * @param {string|null} serverId
 * @param {string|null} algorithm
 * @param {string}      [note]
 * @returns {StoredTask|null}
 */
function updateStatus(id, status, serverId = null, algorithm = null, note) {
  const task = _store.get(id);
  if (!task) return null;

  task.status            = status;
  task.assignedServerId  = serverId  ?? task.assignedServerId;
  task.assignedAlgorithm = algorithm ?? task.assignedAlgorithm;

  if (status === 'assigned' && !task.startedMs) {
    task.startedMs = Date.now();
  }

  const event = { status, timestamp: _now() };
  if (note) event.note = note;
  task.history.push(event);

  return task;
}

/**
 * Clear all stored tasks (used by pool reset).
 */
function clear() {
  _store.clear();
  _counter = 1;
  console.log('[taskStore] Cleared all tasks');
}

/**
 * Return aggregate counts across all tasks.
 * @returns {{ total: number, pending: number, assigned: number, running: number, completed: number, failed: number, unassignable: number }}
 */
function counts() {
  const result = { total: 0, pending: 0, assigned: 0, running: 0, completed: 0, failed: 0, unassignable: 0 };
  for (const task of _store.values()) {
    result.total++;
    const key = task.status === 'unassignable' ? 'unassignable' : task.status;
    if (key in result) result[key]++;
  }
  return result;
}

module.exports = { generateId, add, getById, getAll, updateStatus, clear, counts };
