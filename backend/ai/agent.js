/**
 * agent.js
 * Low-level Ollama API wrapper.
 *
 * Responsibilities:
 *   - Accept a prompt type + context object
 *   - Look up the correct template, build the full prompt
 *   - Call local ollama model with max_tokens: 400
 *   - Parse the JSON block from the AI's response
 *   - Return a normalised { recommendation, reasoning, confidence, flags } object
 *   - Cache the last MAX_CACHE (5) responses by context hash to avoid redundant calls
 */

'use strict';
// removed Anthropic

const {
  PROMPT_TYPES,
  ALLOCATION_ADVISOR_PROMPT,
  ANOMALY_DETECTOR_PROMPT,
  POST_ALLOCATION_ANALYST_PROMPT,
} = require('./prompts');

// ─── Config ───────────────────────────────────────────────────────────────────

const MODEL             = process.env.OLLAMA_MODEL || 'gemma4:31b-cloud';
const MAX_TOKENS        = 400;
const MAX_CACHE_SIZE    = 5;
const OLLAMA_TIMEOUT_MS = parseInt(process.env.OLLAMA_TIMEOUT_MS ?? '15000', 10);

// ─── Client (Ollama fetch) ───────────────
const OLLAMA_URL = process.env.OLLAMA_API_URL || 'http://localhost:11434';

// ─── Template lookup ──────────────────────────────────────────────────────────

const TEMPLATE_MAP = {
  [PROMPT_TYPES.ALLOCATION_ADVISOR]:      ALLOCATION_ADVISOR_PROMPT,
  [PROMPT_TYPES.ANOMALY_DETECTOR]:        ANOMALY_DETECTOR_PROMPT,
  [PROMPT_TYPES.POST_ALLOCATION_ANALYST]: POST_ALLOCATION_ANALYST_PROMPT,
};

// ─── Response cache ───────────────────────────────────────────────────────────

/** @type {Array<{hash: string, response: AgentResponse}>} */
const _cache = [];

/**
 * Cheap deterministic hash of any JSON-serialisable object.
 * Not cryptographic — just for cache keying.
 * @param {*} obj
 * @returns {string}
 */
function hashContext(promptType, ctx) {
  const raw = promptType + '::' + JSON.stringify(ctx);
  let h = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = (Math.imul(h, 0x01000193) >>> 0);
  }
  return h.toString(16);
}

function cacheGet(hash) {
  return _cache.find(e => e.hash === hash)?.response ?? null;
}

function cachePut(hash, response) {
  // Remove existing entry if present
  const idx = _cache.findIndex(e => e.hash === hash);
  if (idx !== -1) _cache.splice(idx, 1);
  // Prepend (most-recently-used at front)
  _cache.unshift({ hash, response });
  // Evict oldest if over limit
  if (_cache.length > MAX_CACHE_SIZE) _cache.pop();
}

// ─── Response parser ──────────────────────────────────────────────────────────

/**
 * @typedef {Object} AgentResponse
 * @property {string}   recommendation
 * @property {string}   reasoning
 * @property {number}   confidence      0–1
 * @property {string[]} flags
 * @property {string[]} affectedServerIds
 * @property {boolean}  cached
 */

const FALLBACK_RESPONSE = {
  recommendation: 'greedy',
  reasoning:      'Could not parse AI response — defaulting to greedy algorithm.',
  confidence:     0,
  flags:          ['parse_error'],
  affectedServerIds: [],
  cached:         false,
};

/**
 * Extract the JSON block from the AI's raw text response.
 * The AI is instructed to wrap its output in ```json ... ``` fences.
 * @param {string} text
 * @returns {AgentResponse}
 */
function parseResponse(text) {
  try {
    // Try to find a fenced JSON block first
    const fenceMatch = text.match(/```json\s*([\s\S]*?)```/i);
    const jsonStr    = fenceMatch ? fenceMatch[1].trim() : text.trim();
    const parsed     = JSON.parse(jsonStr);

    return {
      recommendation: String(parsed.recommendation ?? 'greedy'),
      reasoning:      String(parsed.reasoning      ?? ''),
      confidence:     Math.min(1, Math.max(0, Number(parsed.confidence ?? 0))),
      flags:          Array.isArray(parsed.flags) ? parsed.flags.map(String) : [],
      affectedServerIds: Array.isArray(parsed.affectedServerIds) ? parsed.affectedServerIds.map(String) : [],
      cached:         false,
    };
  } catch (err) {
    console.warn('[agent] Failed to parse AI response JSON:', err.message);
    console.warn('[agent] Raw response was:', text.slice(0, 300));
    return { ...FALLBACK_RESPONSE };
  }
}

// ─── Main call ────────────────────────────────────────────────────────────────

/**
 * Call the AI model with the given prompt type and context.
 * Returns a cached result if the context hash matches a recent call.
 *
 * @param {string} promptType   - One of PROMPT_TYPES values
 * @param {object} context      - Data to inject into the prompt template
 * @returns {Promise<AgentResponse>}
 */
async function call(promptType, context) {
  const templateFn = TEMPLATE_MAP[promptType];
  if (!templateFn) {
    throw new Error(`[agent] Unknown prompt type: "${promptType}"`);
  }

  const hash = hashContext(promptType, context);

  // Cache hit
  const cached = cacheGet(hash);
  if (cached) {
    console.log(`[agent] Cache hit for ${promptType} (hash=${hash})`);
    return { ...cached, cached: true };
  }

  const prompt = templateFn(context);

  console.log(`[agent] Calling ${MODEL} for ${promptType}...`);
  const start = Date.now();

  const controller = new AbortController();
  const timeoutId  = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS);

  let responseBody;
  try {
    responseBody = await fetch(`${OLLAMA_URL}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        prompt: prompt,
        stream: false,
        options: { num_predict: MAX_TOKENS }
      }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new Error(`Ollama timed out after ${OLLAMA_TIMEOUT_MS}ms`);
    }
    throw err;
  }
  clearTimeout(timeoutId);

  if (!responseBody.ok) {
    throw new Error(`[agent] Ollama call failed: ${responseBody.statusText}`);
  }

  const resultData = await responseBody.json();

  const elapsed = Date.now() - start;
  console.log(`[agent] Response received in ${elapsed}ms`);

  const text     = resultData.response || '';
  const response = parseResponse(text);

  cachePut(hash, response);
  return response;
}

/**
 * Returns the current cache size (for diagnostics).
 */
function cacheSize() {
  return _cache.length;
}

/**
 * Flush the entire response cache (for testing / reset).
 */
function clearCache() {
  _cache.length = 0;
}

module.exports = { call, cacheSize, clearCache, PROMPT_TYPES };
