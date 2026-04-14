/**
 * validateTask.js
 * Express middleware — validates individual task objects in route bodies.
 *
 * Rejects with HTTP 400 and a field-specific error message if any constraint fails.
 * Expected to run BEFORE the route handler.
 *
 * Constraints:
 *   requiredCPU  — required, number > 0, ≤ 32
 *   requiredRAM  — required, number > 0, ≤ 128
 *   priority     — required, integer 1–5
 *   type         — required, one of VALID_TYPES
 *   name         — required, non-empty string
 */

'use strict';

const VALID_TYPES = new Set(['web', 'batch', 'ml', 'database', 'streaming']);

const MAX_CPU = 32;
const MAX_RAM = 128;

/**
 * Validate a single task plain object.
 * Returns an array of error strings (empty = valid).
 * @param {*} task
 * @returns {string[]}
 */
function validateTaskObject(task) {
  const errors = [];

  if (!task || typeof task !== 'object') {
    return ['Task must be a JSON object'];
  }

  // name
  if (!task.name || typeof task.name !== 'string' || task.name.trim() === '') {
    errors.push('"name" is required and must be a non-empty string');
  }

  // requiredCPU
  if (task.requiredCPU === undefined || task.requiredCPU === null) {
    errors.push('"requiredCPU" is required');
  } else if (typeof task.requiredCPU !== 'number' || isNaN(task.requiredCPU)) {
    errors.push('"requiredCPU" must be a number');
  } else if (task.requiredCPU <= 0) {
    errors.push('"requiredCPU" must be greater than 0');
  } else if (task.requiredCPU > MAX_CPU) {
    errors.push(`"requiredCPU" exceeds the simulator limit of ${MAX_CPU} cores`);
  }

  // requiredRAM
  if (task.requiredRAM === undefined || task.requiredRAM === null) {
    errors.push('"requiredRAM" is required');
  } else if (typeof task.requiredRAM !== 'number' || isNaN(task.requiredRAM)) {
    errors.push('"requiredRAM" must be a number');
  } else if (task.requiredRAM <= 0) {
    errors.push('"requiredRAM" must be greater than 0');
  } else if (task.requiredRAM > MAX_RAM) {
    errors.push(`"requiredRAM" exceeds the simulator limit of ${MAX_RAM} GB`);
  }

  // priority
  if (task.priority === undefined || task.priority === null) {
    errors.push('"priority" is required');
  } else if (!Number.isInteger(task.priority)) {
    errors.push('"priority" must be an integer');
  } else if (task.priority < 1 || task.priority > 5) {
    errors.push('"priority" must be between 1 (low) and 5 (critical)');
  }

  // type
  if (!task.type) {
    errors.push('"type" is required');
  } else if (!VALID_TYPES.has(task.type)) {
    errors.push(`"type" must be one of: ${[...VALID_TYPES].join(', ')} — got "${task.type}"`);
  }

  return errors;
}

/**
 * Express middleware for POST /tasks/submit.
 * Accepts either a single task object or an array of task objects in req.body.
 * Attaches sanitised tasks to req.validatedTasks on success.
 *
 * @type {import('express').RequestHandler}
 */
function validateTaskSubmission(req, res, next) {
  const body = req.body;

  if (!body) {
    return res.status(400).json({ error: 'Request body is missing or not JSON' });
  }

  // Normalise to array
  const rawTasks = Array.isArray(body) ? body : [body];

  if (rawTasks.length === 0) {
    return res.status(400).json({ error: 'At least one task must be provided' });
  }

  const fieldErrors = [];

  rawTasks.forEach((task, idx) => {
    const prefix = rawTasks.length > 1 ? `Task[${idx}]: ` : '';
    const errs = validateTaskObject(task);
    errs.forEach(e => fieldErrors.push(`${prefix}${e}`));
  });

  if (fieldErrors.length > 0) {
    return res.status(400).json({
      error: 'Validation failed',
      details: fieldErrors,
    });
  }

  req.validatedTasks = rawTasks;
  next();
}

/**
 * Express middleware for POST /tasks/batch (validates template request).
 * @type {import('express').RequestHandler}
 */
function validateBatchRequest(req, res, next) {
  const { templateId, count } = req.body || {};
  const errors = [];

  if (!templateId || typeof templateId !== 'string') {
    errors.push('"templateId" is required and must be a string');
  }

  if (count === undefined || count === null) {
    errors.push('"count" is required');
  } else if (!Number.isInteger(count) || count < 1 || count > 100) {
    errors.push('"count" must be an integer between 1 and 100');
  }

  if (errors.length > 0) {
    return res.status(400).json({ error: 'Validation failed', details: errors });
  }

  next();
}

module.exports = { validateTaskSubmission, validateBatchRequest, validateTaskObject, VALID_TYPES };
