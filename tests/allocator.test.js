/**
 * allocator.test.js
 * Unit tests for the allocator orchestrator.
 * These tests use dry-run mode (commit: false) so no live pool state is needed.
 */

'use strict';

const { computeEfficiency, pickWinner } = require('../backend/engine/allocator');

// ─── Fixtures ─────────────────────────────────────────────────────────────────

/**
 * Build a synthetic AlgorithmResult for use in allocator-level tests.
 */
function makeResult(algorithm, tasksTotal, tasksPlaced, serverReports = {}) {
  const assignments = {};
  // Fill unassignable slots with null
  for (let i = 0; i < tasksTotal; i++) {
    const id = `t${i}`;
    assignments[id] = i < tasksPlaced ? `s1` : null;
  }
  return {
    algorithm,
    assignments,
    unassignable: Object.entries(assignments)
      .filter(([, v]) => v === null)
      .map(([k]) => k),
    serverReports,
    serversUsed: tasksPlaced > 0 ? 1 : 0,
    serversAvailable: 2,
    tasksPlaced,
    tasksTotal,
  };
}

function makeServerReport(cpuPercent, ramPercent) {
  return {
    id: 's1', name: 's1',
    totalCPU: 8, totalRAM: 32,
    finalUsedCPU: (cpuPercent / 100) * 8,
    finalUsedRAM: (ramPercent / 100) * 32,
    cpuPercent, ramPercent,
    assignedTaskCount: 1,
    isActive: true,
  };
}

// ─── computeEfficiency ────────────────────────────────────────────────────────

describe('computeEfficiency()', () => {
  test('returns 0 when no tasks submitted', () => {
    const r = makeResult('greedy', 0, 0);
    expect(computeEfficiency(r)).toBe(0);
  });

  test('returns > 0 when all tasks placed with balanced servers', () => {
    const r = makeResult('greedy', 4, 4, {
      s1: makeServerReport(50, 50),
      s2: makeServerReport(50, 50),
    });
    expect(computeEfficiency(r)).toBeGreaterThan(0);
  });

  test('half placement gives lower score than full placement', () => {
    const full = makeResult('greedy', 4, 4, {
      s1: makeServerReport(40, 40),
    });
    const half = makeResult('greedy', 4, 2, {
      s1: makeServerReport(20, 20),
    });
    expect(computeEfficiency(full)).toBeGreaterThan(computeEfficiency(half));
  });

  test('high variance between servers lowers score', () => {
    const balanced = makeResult('greedy', 2, 2, {
      s1: makeServerReport(50, 50),
      s2: makeServerReport(50, 50),
    });
    const unbalanced = makeResult('greedy', 2, 2, {
      s1: makeServerReport(95, 95),
      s2: makeServerReport(5, 5),
    });
    expect(computeEfficiency(balanced)).toBeGreaterThan(computeEfficiency(unbalanced));
  });
});

// ─── pickWinner ───────────────────────────────────────────────────────────────

describe('pickWinner()', () => {
  function makeMeta(algorithm, efficiencyScore) {
    return {
      algorithm,
      result: makeResult(algorithm, 5, 5),
      executionTimeMs: 10,
      efficiencyScore,
    };
  }

  test('picks the algorithm with highest efficiency score', () => {
    const metas = [
      makeMeta('greedy',      0.5),
      makeMeta('binPacking',  0.7),
      makeMeta('genetic',     0.6),
    ];
    expect(pickWinner(metas).algorithm).toBe('binPacking');
  });

  test('on tie, prefers genetic over binPacking over greedy', () => {
    const metas = [
      makeMeta('greedy',     0.8),
      makeMeta('binPacking', 0.8),
      makeMeta('genetic',    0.8),
    ];
    expect(pickWinner(metas).algorithm).toBe('genetic');
  });

  test('on tie between greedy and binPacking, prefers binPacking', () => {
    const metas = [
      makeMeta('greedy',     0.75),
      makeMeta('binPacking', 0.75),
    ];
    expect(pickWinner(metas).algorithm).toBe('binPacking');
  });

  test('returns single algorithm when only one provided', () => {
    const metas = [makeMeta('greedy', 0.9)];
    expect(pickWinner(metas).algorithm).toBe('greedy');
  });

  test('uses AI pick if within 5% of best score', () => {
    const metas = [
      makeMeta('greedy',     0.90),
      makeMeta('binPacking', 0.88), // within 5% of 0.90 (threshold is 0.855)
      makeMeta('genetic',    0.80), // not within 5%
    ];
    // Normally greedy wins (0.90 > 0.88). But AI picks binPacking.
    expect(pickWinner(metas, 'binPacking').algorithm).toBe('binPacking');
    
    // AI picks genetic, but it's too far behind (0.80 < 0.855)
    expect(pickWinner(metas, 'genetic').algorithm).toBe('greedy');
  });
});
