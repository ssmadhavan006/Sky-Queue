/**
 * greedy.test.js
 * Unit tests for the Greedy Load Balancer algorithm.
 */

'use strict';

const { runGreedy, utilizationScore, canFit } = require('../backend/algorithms/greedy');

// ─── Fixture helpers ──────────────────────────────────────────────────────────

function makeServer(id, totalCPU, totalRAM, usedCPU = 0, usedRAM = 0) {
  return {
    id,
    name: id,
    totalCPU,
    totalRAM,
    usedCPU,
    usedRAM,
    status: 'idle',
    assignedTaskIds: [],
    region: 'us-east',
  };
}

function makeTask(id, requiredCPU, requiredRAM, priority = 3, type = 'web') {
  return { id, name: id, requiredCPU, requiredRAM, priority, type };
}

// ─── Small pool — all tasks fit ───────────────────────────────────────────────

describe('Greedy — all tasks fit on small pool', () => {
  const servers = [
    makeServer('s1', 8, 32, 0, 0),
    makeServer('s2', 8, 32, 0, 0),
  ];
  const tasks = [
    makeTask('t1', 2, 4),
    makeTask('t2', 2, 4),
    makeTask('t3', 2, 4),
  ];

  let result;
  beforeAll(() => { result = runGreedy(tasks, servers); });

  test('tasksPlaced equals tasks submitted', () => {
    expect(result.tasksPlaced).toBe(tasks.length);
  });

  test('unassignable is empty', () => {
    expect(result.unassignable).toHaveLength(0);
  });

  test('every task has a non-null server assignment', () => {
    for (const t of tasks) {
      expect(result.assignments[t.id]).not.toBeNull();
    }
  });

  test('serverReports contains all servers', () => {
    expect(Object.keys(result.serverReports)).toHaveLength(servers.length);
  });

  test('algorithm field is "greedy"', () => {
    expect(result.algorithm).toBe('greedy');
  });
});

// ─── One task too large for any server ───────────────────────────────────────

describe('Greedy — oversized task is unassignable', () => {
  const servers = [makeServer('s1', 4, 16, 0, 0)];
  const tasks = [
    makeTask('small', 1, 2),
    makeTask('giant', 100, 512), // impossible
  ];

  let result;
  beforeAll(() => { result = runGreedy(tasks, servers); });

  test('giant task must be in unassignable list', () => {
    expect(result.unassignable).toContain('giant');
  });

  test('giant task assignment must be null', () => {
    expect(result.assignments['giant']).toBeNull();
  });

  test('small task is still placed', () => {
    expect(result.assignments['small']).not.toBeNull();
    expect(result.tasksPlaced).toBe(1);
  });
});

// ─── Pool nearly full — partial assignment ────────────────────────────────────

describe('Greedy — nearly full pool causes partial assignment', () => {
  // Server has only 1 CPU core free
  const servers = [makeServer('s1', 4, 16, 3, 14)];
  const tasks = [
    makeTask('fits', 0.5, 1),     // fits
    makeTask('nofit', 2, 4),      // too big
  ];

  let result;
  beforeAll(() => { result = runGreedy(tasks, servers); });

  test('only the fitting task is placed', () => {
    expect(result.tasksPlaced).toBe(1);
    expect(result.unassignable).toContain('nofit');
  });
});

// ─── Even distribution — identical tasks spread across servers ───────────────

describe('Greedy — identical tasks distribute evenly', () => {
  // Two equal servers, 4 identical tasks
  const servers = [
    makeServer('s1', 8, 32, 0, 0),
    makeServer('s2', 8, 32, 0, 0),
  ];
  const tasks = [
    makeTask('t1', 2, 4),
    makeTask('t2', 2, 4),
    makeTask('t3', 2, 4),
    makeTask('t4', 2, 4),
  ];

  let result;
  beforeAll(() => { result = runGreedy(tasks, servers); });

  test('all 4 tasks placed', () => {
    expect(result.tasksPlaced).toBe(4);
  });

  test('tasks are distributed across both servers', () => {
    const s1Count = Object.values(result.assignments).filter(sid => sid === 's1').length;
    const s2Count = Object.values(result.assignments).filter(sid => sid === 's2').length;
    // Greedy alternates between equal servers: 2-2 or similar
    expect(s1Count).toBeGreaterThan(0);
    expect(s2Count).toBeGreaterThan(0);
  });
});

// ─── Utility helpers ─────────────────────────────────────────────────────────

describe('utilizationScore helper', () => {
  test('idle server scores 0', () => {
    expect(utilizationScore({ usedCPU: 0, totalCPU: 8, usedRAM: 0, totalRAM: 32 })).toBe(0);
  });

  test('fully loaded server scores 100', () => {
    expect(utilizationScore({ usedCPU: 8, totalCPU: 8, usedRAM: 32, totalRAM: 32 })).toBe(100);
  });

  test('CPU-heavy system has score > 60 (CPU weighted higher)', () => {
    // CPU at 100%, RAM at 0%
    const score = utilizationScore({ usedCPU: 8, totalCPU: 8, usedRAM: 0, totalRAM: 32 });
    expect(score).toBe(60);
  });
});

describe('canFit helper', () => {
  const srv = { usedCPU: 2, totalCPU: 8, usedRAM: 8, totalRAM: 32 };

  test('task that fits returns true', () => {
    expect(canFit(srv, { requiredCPU: 4, requiredRAM: 16 })).toBe(true);
  });

  test('task that exceeds CPU returns false', () => {
    expect(canFit(srv, { requiredCPU: 7, requiredRAM: 4 })).toBe(false);
  });

  test('task that exceeds RAM returns false', () => {
    expect(canFit(srv, { requiredCPU: 1, requiredRAM: 30 })).toBe(false);
  });
});
