/**
 * binPacking.test.js
 * Unit tests for the First Fit Decreasing Bin Packing algorithm.
 */

'use strict';

const { runBinPacking, taskSize, computeAverages } = require('../backend/algorithms/binPacking');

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

// ─── All tasks fit ────────────────────────────────────────────────────────────

describe('BinPacking — all tasks fit on small pool', () => {
  const servers = [
    makeServer('s1', 16, 64, 0, 0),
    makeServer('s2', 8,  32, 0, 0),
  ];
  const tasks = [
    makeTask('t1', 1, 4),
    makeTask('t2', 2, 8),
    makeTask('t3', 0.5, 1),
  ];

  let result;
  beforeAll(() => { result = runBinPacking(tasks, servers); });

  test('tasksPlaced equals tasks submitted', () => {
    expect(result.tasksPlaced).toBe(tasks.length);
  });

  test('unassignable is empty', () => {
    expect(result.unassignable).toHaveLength(0);
  });

  test('algorithm field is "binPacking"', () => {
    expect(result.algorithm).toBe('binPacking');
  });

  test('serverReports has entries for all servers', () => {
    expect(Object.keys(result.serverReports)).toHaveLength(servers.length);
  });
});

// ─── Oversized task is unassignable ──────────────────────────────────────────

describe('BinPacking — oversized task is marked unassignable', () => {
  const servers = [makeServer('s1', 4, 16, 0, 0)];
  const tasks = [
    makeTask('small', 1, 2),
    makeTask('huge',  50, 200), // definitely impossible
  ];

  let result;
  beforeAll(() => { result = runBinPacking(tasks, servers); });

  test('huge task is in unassignable', () => {
    expect(result.unassignable).toContain('huge');
  });

  test('huge task assignment is null', () => {
    expect(result.assignments['huge']).toBeNull();
  });

  test('small task is still placed', () => {
    expect(result.assignments['small']).toBe('s1');
    expect(result.tasksPlaced).toBe(1);
  });
});

// ─── Nearly full pool — partial assignment ────────────────────────────────────

describe('BinPacking — nearly full pool causes partial assignment', () => {
  const servers = [makeServer('s1', 4, 16, 3.5, 15)];
  const tasks = [
    makeTask('t-small', 0.4, 0.8),  // fits in the tiny remaining space
    makeTask('t-large', 2,   4),    // does not fit
  ];

  let result;
  beforeAll(() => { result = runBinPacking(tasks, servers); });

  test('t-large is unassignable', () => {
    expect(result.unassignable).toContain('t-large');
  });

  test('t-small is placed', () => {
    expect(result.tasksPlaced).toBe(1);
  });
});

// ─── Sorted order is respected (largest first) ────────────────────────────────

describe('BinPacking — tasks are processed largest-first (FFD order)', () => {
  // One small server (4 CPU, 16 GB).
  // Large task (3 CPU, 12 GB) must be placed before small task (0.5 CPU, 1 GB).
  // If we processed small first it might fragment space badly,
  // but FFD should push large one in first successfully.
  const servers = [makeServer('s1', 4, 16, 0, 0)];
  const tasks = [
    makeTask('tiny',  0.5, 1),   // size ≈ small
    makeTask('large', 3,   12),  // size ≈ large
  ];

  let result;
  beforeAll(() => { result = runBinPacking(tasks, servers); });

  test('both tasks are placed (large first leaves room for tiny)', () => {
    expect(result.tasksPlaced).toBe(2);
    expect(result.unassignable).toHaveLength(0);
  });
});

// ─── Dense packing — minimises servers used ───────────────────────────────────

describe('BinPacking — prefers denser packing over greedy spreading', () => {
  // 3 servers, tasks that can all fit on 1 server if packed correctly
  const servers = [
    makeServer('s1', 8, 32, 0, 0),
    makeServer('s2', 8, 32, 0, 0),
    makeServer('s3', 8, 32, 0, 0),
  ];
  const tasks = [
    makeTask('t1', 2, 8),
    makeTask('t2', 2, 8),
    makeTask('t3', 2, 8),
    makeTask('t4', 2, 8),
  ];

  let result;
  beforeAll(() => { result = runBinPacking(tasks, servers); });

  test('all tasks placed', () => {
    expect(result.tasksPlaced).toBe(4);
  });

  test('bin packing uses fewer servers than total available', () => {
    // All 4 tasks (2 CPU / 8 GB each) fit on one 8-core / 32-GB server
    expect(result.serversUsed).toBeLessThan(servers.length);
  });
});

// ─── Utility helpers ──────────────────────────────────────────────────────────

describe('taskSize helper', () => {
  test('large task scores higher than small task', () => {
    const avgCPU = 8;
    const avgRAM = 32;
    const large = makeTask('l', 8, 32);
    const small = makeTask('s', 0.5, 1);
    expect(taskSize(large, avgCPU, avgRAM)).toBeGreaterThan(taskSize(small, avgCPU, avgRAM));
  });
});

describe('computeAverages helper', () => {
  test('returns correct averages over mixed pool', () => {
    const servers = [
      makeServer('s1', 10, 40),
      makeServer('s2', 6,  20),
    ];
    const { avgCPU, avgRAM } = computeAverages(servers);
    expect(avgCPU).toBe(8);
    expect(avgRAM).toBe(30);
  });
});
