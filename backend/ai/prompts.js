/**
 * prompts.js
 * Prompt templates for the local AI advisor.
 *
 * Each template is a function that receives a context object and returns a
 * fully-populated prompt string. Every prompt instructs the AI to reply
 * with a fenced JSON block that the agent can parse reliably.
 *
 * Output schema (all three prompts share this envelope):
 * {
 *   "recommendation": string,  // primary recommendation or finding
 *   "reasoning":      string,  // 2-3 sentence explanation
 *   "confidence":     number,  // 0.0 – 1.0
 *   "flags":          string[],// optional warnings / attention items
 *   "affectedServerIds": string[] // mostly for anomaly detector
 * }
 */

'use strict';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Render a utilization row compactly */
function fmtServer(u) {
  return `${u.serverId.padEnd(10)} CPU:${u.cpuPercent.toFixed(1).padStart(5)}%  RAM:${u.ramPercent.toFixed(1).padStart(5)}%  [${u.status}]`;
}

function fmtTask(t) {
  return `${t.id} | ${t.name} | CPU:${t.requiredCPU}c  RAM:${t.requiredRAM}GB | priority:${t.priority} | type:${t.type}`;
}

const JSON_INSTRUCTION = `
Respond with ONLY a JSON code block in this exact format — no prose before or after:
\`\`\`json
{
  "recommendation": "<primary recommendation>",
  "reasoning":      "<2-3 sentences>",
  "confidence":     <0.0 to 1.0>,
  "flags":          ["<optional warning>", ...],
  "affectedServerIds": ["<server ID>", ...]
}
\`\`\``;

// ─── Template functions ───────────────────────────────────────────────────────

/**
 * ALLOCATION_ADVISOR_PROMPT
 * Given server states, pending tasks, and past performance, recommend an algorithm.
 *
 * @param {{ servers: object[], tasks: object[], algorithmWins: object, averageEfficiency: object, historyCount: number }} ctx
 * @returns {string}
 */
function ALLOCATION_ADVISOR_PROMPT(ctx) {
  const serverLines = (ctx.servers || []).map(fmtServer).join('\n');
  const taskLines   = (ctx.tasks  || []).map(fmtTask).slice(0, 15).join('\n');
  const moreMsg     = ctx.tasks.length > 15 ? `\n… and ${ctx.tasks.length - 15} more tasks` : '';

  const wins = ctx.algorithmWins ?? {};
  const eff  = ctx.averageEfficiency ?? {};
  const totalWins = Object.values(wins).reduce((a, b) => a + b, 0) || 1;

  const algoStats = ['greedy', 'binPacking', 'genetic'].map(a => {
    const winPct = ((wins[a] ?? 0) / totalWins * 100).toFixed(1);
    const avgEff = eff[a] != null ? (eff[a] * 100).toFixed(1) + '%' : 'n/a';
    return `  ${a.padEnd(12)} wins:${winPct.padStart(5)}%  avg_efficiency:${avgEff}`;
  }).join('\n');

  return `You are an expert cloud resource scheduler. Analyse the current state and recommend which allocation algorithm to use for the next batch.

CURRENT SERVER POOL
-------------------
${serverLines || '(no servers)'}

PENDING TASKS (${ctx.tasks.length} total)
------------------------------
${taskLines}${moreMsg}

HISTORICAL ALGORITHM PERFORMANCE (${ctx.historyCount ?? 0} total allocation runs)
------------------------------------------------------
${algoStats}

ALGORITHMS AVAILABLE
  greedy      — fastest, picks lowest utilisation server per task; good for small heterogeneous batches
  binPacking  — sorts tasks largest-first, fills servers densely; minimises active server count
  genetic     — evolutionary search over 50 generations; best for large or complex batches with tight constraints

Based on the server load distribution, task profile, and historical win rates, recommend ONE algorithm for this batch.${JSON_INSTRUCTION}`;
}

/**
 * ANOMALY_DETECTOR_PROMPT
 * Identify overload trends or unusual workload patterns.
 *
 * @param {{ servers: object[], recentHistory: object[] }} ctx
 * @returns {string}
 */
function ANOMALY_DETECTOR_PROMPT(ctx) {
  const serverLines = (ctx.servers || []).map(u => {
    const trend = u.cpuPercent > 80 || u.ramPercent > 80 ? '⚠ HIGH' :
                  u.cpuPercent > 60 || u.ramPercent > 60 ? '~ ELEVATED' : '✓ OK';
    return `${fmtServer(u)}  ${trend}`;
  }).join('\n');

  const recentEvents = (ctx.recentHistory || []).slice(-10).map((e, i) =>
    `  [${i + 1}] ${e.timestamp}  winner:${e.winner}  placed:${e.tasksPlaced}/${e.batchSize}  unassignable:${e.tasksUnassignable}`
  ).join('\n');

  return `You are a cloud infrastructure monitoring agent. Detect anomalies, overload trends, or unusual patterns in the server pool and recent workload history.

CURRENT SERVER STATES
---------------------
${serverLines || '(no servers)'}

RECENT ALLOCATION EVENTS (last 10)
-----------------------------------
${recentEvents || '(no history yet)'}

Analyse:
1. Are any servers trending toward overload or showing resource pressure?
2. Is the unassignable task rate unusually high?
3. Is there an abnormal pattern in algorithm performance or switching?
4. Are there any capacity planning concerns?${JSON_INSTRUCTION}`;
}

/**
 * POST_ALLOCATION_ANALYST_PROMPT
 * Given just-completed comparison object, explain what happened and what to watch.
 *
 * @param {{ comparison: object, winner: string }} ctx
 * @returns {string}
 */
function POST_ALLOCATION_ANALYST_PROMPT(ctx) {
  const c = ctx.comparison || {};
  const algos = (c.algorithms || []).map(a =>
    `  ${a.algorithm.padEnd(12)} efficiency:${(a.efficiencyScore * 100).toFixed(2).padStart(6)}%  placed:${a.tasksPlaced}/${a.tasksTotal}  servers_used:${a.serversUsed}  time:${a.executionTimeMs}ms`
  ).join('\n');

  const unassignable = (c.unassignable || []).length;

  return `You are a post-allocation performance analyst. Explain the results of a cloud task allocation run in plain English.

ALLOCATION RESULTS
------------------
Winner:           ${c.winner ?? 'unknown'}
Tasks submitted:  ${c.tasksSubmitted ?? 0}
Tasks committed:  ${(c.committed || []).length}
Unassignable:     ${unassignable}

ALGORITHM COMPARISON
--------------------
${algos || '(no data)'}

In the "recommendation" field, state ONE specific action for the next batch (e.g. "Increase server capacity in eu-west" or "Continue using binPacking for this workload profile").
In "reasoning", explain in 2-3 sentences: why ${c.winner ?? 'the winner'} won, what the others missed, and one thing to watch in the next batch.
In "flags", list any concerns (unassignable tasks, tight margins, server hotspots, etc).${JSON_INSTRUCTION}`;
}

// ─── Export ───────────────────────────────────────────────────────────────────

const PROMPT_TYPES = {
  ALLOCATION_ADVISOR:       'ALLOCATION_ADVISOR',
  ANOMALY_DETECTOR:         'ANOMALY_DETECTOR',
  POST_ALLOCATION_ANALYST:  'POST_ALLOCATION_ANALYST',
};

module.exports = {
  PROMPT_TYPES,
  ALLOCATION_ADVISOR_PROMPT,
  ANOMALY_DETECTOR_PROMPT,
  POST_ALLOCATION_ANALYST_PROMPT,
};
