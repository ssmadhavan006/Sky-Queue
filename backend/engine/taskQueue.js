/**
 * taskQueue.js
 * In-memory priority queue for tasks awaiting allocation.
 * Ordering: highest priority first; submission time as tiebreaker (FIFO within same priority).
 */

'use strict';

// ─── Types (JSDoc) ────────────────────────────────────────────────────────────

/**
 * @typedef {Object} Task
 * @property {string}      id                - Unique task identifier (e.g. "task-0001")
 * @property {string}      name              - Human-readable label
 * @property {number}      requiredCPU       - CPU cores required (fractional allowed, e.g. 0.5)
 * @property {number}      requiredRAM       - RAM required in GB
 * @property {number}      priority          - 1 (low) – 5 (critical)
 * @property {string}      type              - One of: web | batch | ml | database | streaming
 * @property {string}      submittedAt       - ISO timestamp set at push time
 * @property {string}      status            - One of: pending | assigned | running | completed | failed
 * @property {string|null} assignedServerId  - Server ID once allocated, else null
 * @property {string|null} assignedAlgorithm - Algorithm that placed the task, else null
 */

const TASK_STATUS = {
  PENDING:   'pending',
  ASSIGNED:  'assigned',
  RUNNING:   'running',
  COMPLETED: 'completed',
  FAILED:    'failed',
};

const VALID_TYPES = new Set(['web', 'batch', 'ml', 'database', 'streaming']);

// ─── In-Memory Store ──────────────────────────────────────────────────────────

/** @type {Task[]} — kept in sorted order at all times */
let _queue = [];

// ─── Internal Helpers ─────────────────────────────────────────────────────────

/**
 * Compare two tasks for priority-queue ordering.
 * Higher priority comes first; older submissions break ties.
 * @param {Task} a
 * @param {Task} b
 * @returns {number}
 */
function _compare(a, b) {
  if (b.priority !== a.priority) return b.priority - a.priority; // descending priority
  return new Date(a.submittedAt) - new Date(b.submittedAt);      // ascending time (older first)
}

/**
 * Insert a task while maintaining sorted order (binary insertion).
 * O(n) overall due to splice but queue sizes are bounded in practice.
 * @param {Task} task
 */
function _insertSorted(task) {
  let lo = 0;
  let hi = _queue.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (_compare(_queue[mid], task) <= 0) lo = mid + 1;
    else hi = mid;
  }
  _queue.splice(lo, 0, task);
}

/**
 * Validate a task object has all required fields and sane values.
 * @param {*} task
 */
function _validate(task) {
  if (!task || typeof task !== 'object') throw new Error('[taskQueue] Task must be a plain object');
  if (!task.id || typeof task.id !== 'string') throw new Error('[taskQueue] Task.id must be a non-empty string');
  if (!task.name || typeof task.name !== 'string') throw new Error('[taskQueue] Task.name must be a non-empty string');
  if (typeof task.requiredCPU !== 'number' || task.requiredCPU <= 0) {
    throw new Error('[taskQueue] Task.requiredCPU must be a positive number');
  }
  if (typeof task.requiredRAM !== 'number' || task.requiredRAM <= 0) {
    throw new Error('[taskQueue] Task.requiredRAM must be a positive number');
  }
  if (!Number.isInteger(task.priority) || task.priority < 1 || task.priority > 5) {
    throw new Error('[taskQueue] Task.priority must be an integer between 1 and 5');
  }
  if (!VALID_TYPES.has(task.type)) {
    throw new Error(`[taskQueue] Task.type must be one of: ${[...VALID_TYPES].join(', ')}`);
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Push a new task onto the queue.
 * Stamps submittedAt and sets status to "pending" automatically.
 * Throws if a task with the same ID already exists in the queue.
 *
 * @param {Omit<Task, 'submittedAt'|'status'|'assignedServerId'|'assignedAlgorithm'>} taskInput
 * @returns {Task} The fully-formed task object added to the queue
 */
function push(taskInput) {
  _validate(taskInput);

  const duplicate = _queue.find(t => t.id === taskInput.id);
  if (duplicate) {
    throw new Error(`[taskQueue] Task with id "${taskInput.id}" is already in the queue`);
  }

  /** @type {Task} */
  const task = {
    id:                taskInput.id,
    name:              taskInput.name,
    requiredCPU:       taskInput.requiredCPU,
    requiredRAM:       taskInput.requiredRAM,
    priority:          taskInput.priority,
    type:              taskInput.type,
    submittedAt:       new Date().toISOString(),
    status:            TASK_STATUS.PENDING,
    assignedServerId:  null,
    assignedAlgorithm: null,
  };

  _insertSorted(task);
  console.log(`[taskQueue] Pushed task "${task.id}" (priority ${task.priority}, type: ${task.type}). Queue size: ${_queue.length}`);
  return task;
}

/**
 * Pop the highest-priority pending task off the queue.
 * Returns null if the queue is empty.
 * @returns {Task|null}
 */
function pop() {
  if (_queue.length === 0) return null;
  const task = _queue.shift();
  console.log(`[taskQueue] Popped task "${task.id}" (priority ${task.priority}). Queue size: ${_queue.length}`);
  return task;
}

/**
 * Peek at the entire queue without mutating it.
 * Returns an ordered copy — do NOT mutate the returned array.
 * @returns {Task[]}
 */
function peek() {
  return [..._queue];
}

/**
 * Return the number of tasks currently in the queue.
 * @returns {number}
 */
function size() {
  return _queue.length;
}

/**
 * Mark a task as assigned once an algorithm has placed it on a server.
 * The task must be OUT of the queue at this point (already popped).
 * Updates the task object in place for callers that still hold a reference.
 *
 * @param {Task}   task              - The task object (should already be popped)
 * @param {string} serverId          - The server it was assigned to
 * @param {string} algorithmName     - Name of the algorithm that made the decision
 * @returns {Task}                   - The mutated task object
 */
function markAssigned(task, serverId, algorithmName) {
  if (!task || typeof task !== 'object') throw new Error('[taskQueue] markAssigned: invalid task object');
  if (!serverId) throw new Error('[taskQueue] markAssigned: serverId is required');
  if (!algorithmName) throw new Error('[taskQueue] markAssigned: algorithmName is required');

  task.status            = TASK_STATUS.ASSIGNED;
  task.assignedServerId  = serverId;
  task.assignedAlgorithm = algorithmName;
  console.log(`[taskQueue] Task "${task.id}" assigned to server "${serverId}" via ${algorithmName}`);
  return task;
}

/**
 * Remove a specific task from the queue by ID (e.g., on cancellation).
 * Returns true if found and removed, false if not present.
 * @param {string} taskId
 * @returns {boolean}
 */
function remove(taskId) {
  const before = _queue.length;
  _queue = _queue.filter(t => t.id !== taskId);
  const removed = _queue.length < before;
  if (removed) console.log(`[taskQueue] Removed task "${taskId}" from queue`);
  return removed;
}

/**
 * Flush the entire queue (used in tests / disaster recovery).
 * @returns {void}
 */
function clear() {
  const count = _queue.length;
  _queue = [];
  console.log(`[taskQueue] Queue cleared (${count} tasks removed)`);
}

// ─── Export ───────────────────────────────────────────────────────────────────

module.exports = {
  push,
  pop,
  peek,
  size,
  remove,
  clear,
  markAssigned,
  TASK_STATUS,
  VALID_TYPES,
};
