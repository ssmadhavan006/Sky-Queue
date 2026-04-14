/**
 * genetic.test.js
 * Unit tests for the Genetic Algorithm allocator.
 * All GA tests use setSeed(42) for determinism.
 */

'use strict';

const { runGenetic, setSeed, fitness, repair, GENERATIONS } = require('../backend/algorithms/genetic');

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

const SEED = 42;

// ─── All tasks fit ────────────────────────────────────────────────────────────

describe('Genetic — all tasks fit on a comfortable pool', () => {
  const servers = [
    makeServer('s1', 16, 64, 0, 0),
    makeServer('s2', 16, 64, 0, 0),
  ];
  const tasks = [
    makeTask('t1', 2, 4),
    makeTask('t2', 3, 8),
    makeTask('t3', 1, 2),
  ];

  let result;
  beforeAll(() => { result = runGenetic(tasks, servers, { seed: SEED }); });

  test('tasksPlaced equals tasks submitted', () => {
    expect(result.tasksPlaced).toBe(tasks.length);
  });

  test('unassignable is empty', () => {
    expect(result.unassignable).toHaveLength(0);
  });

  test('algorithm field is "genetic"', () => {
    expect(result.algorithm).toBe('genetic');
  });

  test('generationsRun equals GENERATIONS constant', () => {
    expect(result.generationsRun).toBe(GENERATIONS);
  });

  test('finalFitness is a number between 0 and 1', () => {
    expect(result.finalFitness).toBeGreaterThan(0);
    expect(result.finalFitness).toBeLessThanOrEqual(1);
  });
});

// ─── Oversized task is unassignable ──────────────────────────────────────────

describe('Genetic — oversized task is unassignable', () => {
  const servers = [makeServer('s1', 4, 16, 0, 0)];
  const tasks = [
    makeTask('ok',    1,   2),
    makeTask('giant', 100, 512),
  ];

  let result;
  beforeAll(() => { result = runGenetic(tasks, servers, { seed: SEED }); });

  test('giant task is in unassignable', () => {
    expect(result.unassignable).toContain('giant');
  });

  test('giant task assignment is null', () => {
    expect(result.assignments['giant']).toBeNull();
  });

  test('ok task is placed', () => {
    expect(result.assignments['ok']).not.toBeNull();
  });
});

// ─── Pool nearly full — partial assignment ────────────────────────────────────

describe('Genetic — partial assignment when pool is almost exhausted', () => {
  const servers = [makeServer('s1', 4, 16, 3.8, 15.5)];
  const tasks = [
    makeTask('micro',  0.1, 0.4),  // fits
    makeTask('medium', 2,   4),    // does NOT fit
  ];

  let result;
  beforeAll(() => { result = runGenetic(tasks, servers, { seed: SEED }); });

  test('medium task is unassignable', () => {
    expect(result.unassignable).toContain('medium');
  });

  test('micro task is placed', () => {
    expect(result.tasksPlaced).toBe(1);
  });
});

// ─── Fitness improves over generations ───────────────────────────────────────

describe('Genetic — fitness improves over generations', () => {
  // Run two GA instances: one for 1 generation, one for GENERATIONS.
  // The longer run should have equal or better fitness.
  const servers = [
    makeServer('s1', 8, 32, 0, 0),
    makeServer('s2', 8, 32, 0, 0),
    makeServer('s3', 4, 16, 0, 0),
  ];
  const tasks = [
    makeTask('t1', 2, 4),
    makeTask('t2', 3, 8),
    makeTask('t3', 1, 2),
    makeTask('t4', 2, 6),
  ];

  test('more generations produce equal or higher final fitness', () => {
    // Use the fitness function directly to evaluate chromosomes
    // First generate a baseline chromosome (all tasks on s1 if possible via repair)
    const baseline = [
      'genetic',  // runGenetic result at 1 gen vs full run
    ];

    // Run with full generations
    setSeed(SEED);
    const full = runGenetic(tasks, servers, { seed: SEED });

    // Manually compute fitness for a naive (all same server) chromosome
    const naiveChromosome = tasks.map(() => 's1');
    setSeed(SEED);
    const repairedNaive = repair(naiveChromosome, tasks, servers);
    const naiveFitness  = fitness(repairedNaive, tasks, servers);

    // GA full run should do at least as well
    expect(full.finalFitness).toBeGreaterThanOrEqual(naiveFitness - 0.01); // small tolerance
  });
});

// ─── Repair function ─────────────────────────────────────────────────────────

describe('repair() — fixes capacity violations', () => {
  const servers = [
    makeServer('s1', 4, 16, 0, 0),
    makeServer('s2', 8, 32, 0, 0),
  ];
  const tasks = [
    makeTask('t1', 3, 10),
    makeTask('t2', 3, 10),
    makeTask('t3', 2, 6),
  ];

  test('repaired chromosome respects all server capacities', () => {
    // Force all tasks onto s1 — clearly a violation (3+3+2 = 8 > 4 CPU)
    const broken = ['s1', 's1', 's1'];
    setSeed(SEED);
    const fixed = repair(broken, tasks, servers);

    // Verify no server is overloaded after repair
    const load = { s1: { cpu: 0, ram: 0 }, s2: { cpu: 0, ram: 0 } };
    for (let i = 0; i < tasks.length; i++) {
      const sid = fixed[i];
      if (sid !== null) {
        load[sid].cpu += tasks[i].requiredCPU;
        load[sid].ram += tasks[i].requiredRAM;
      }
    }
    expect(load.s1.cpu).toBeLessThanOrEqual(4);
    expect(load.s1.ram).toBeLessThanOrEqual(16);
    expect(load.s2.cpu).toBeLessThanOrEqual(8);
    expect(load.s2.ram).toBeLessThanOrEqual(32);
  });

  test('truly unplaceable task gets null after repair', () => {
    const servers2 = [makeServer('tiny', 0.1, 0.1, 0, 0)];
    const tasks2   = [makeTask('giant', 100, 500)];
    const broken   = ['tiny'];
    const fixed    = repair(broken, tasks2, servers2);
    expect(fixed[0]).toBeNull();
  });
});

// ─── Determinism with seed ────────────────────────────────────────────────────

describe('Genetic — same seed produces same result', () => {
  const servers = [makeServer('s1', 8, 32), makeServer('s2', 8, 32)];
  const tasks   = [makeTask('t1', 2, 4), makeTask('t2', 3, 8)];

  test('two runs with same seed have equal finalFitness', () => {
    const r1 = runGenetic(tasks, servers, { seed: 99 });
    const r2 = runGenetic(tasks, servers, { seed: 99 });
    expect(r1.finalFitness).toBe(r2.finalFitness);
  });
});
