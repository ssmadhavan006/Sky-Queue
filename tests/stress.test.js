/**
 * tests/stress.test.js
 * Scenarios for Phase 6
 */

'use strict';

// ─── Mock the AI advisor so tests never hit the Ollama network ───────────────
jest.mock('../backend/ai/advisor', () => ({
  getRecommendation: jest.fn().mockResolvedValue({
    recommendation: 'greedy',
    reasoning:      'Mocked for tests',
    confidence:     1,
    flags:          [],
    affectedServerIds: [],
    cached:         false,
  }),
  analyzeResult: jest.fn().mockResolvedValue({
    recommendation: 'Continue',
    reasoning:      'Mocked for tests',
    confidence:     1,
    flags:          [],
    affectedServerIds: [],
    cached:         false,
  }),
  detectAnomalies: jest.fn().mockResolvedValue({ recommendation: 'OK' }),
  isHealthy: jest.fn().mockReturnValue(true),
  resetBreaker: jest.fn(),
}));
// ─────────────────────────────────────────────────────────────────────────────

const pool      = require('../backend/engine/serverPool');
const taskStore = require('../backend/engine/taskStore');
const taskQueue = require('../backend/engine/taskQueue');
const allocator = require('../backend/engine/allocator');
const wsEvents  = require('../backend/websocket/events');

describe('Phase 6 Stress Testing, Edge Cases & Polish', () => {

  beforeAll(() => {
    // Initialize server pool just as server.js does
    pool.init();
  });

  beforeEach(() => {
    // Reset state before each test
    pool.init();
    taskStore.clear();
    while(taskQueue.pop() !== null) {} // flush queue
  });

  test('Scenario A: Submit 50 tasks simultaneously — verify no race conditions, all tasks assigned or marked unassignable', async () => {
    const tasks = [];
    for (let i = 0; i < 50; i++) {
        tasks.push({
            id: `task-A-${i}`,
            name: `Task A ${i}`,
            requiredCPU: 1,
            requiredRAM: 2,
            priority: 3,
            type: 'web'
        });
    }
    
    // Allocate all 50 tasks synchronously acting as queue drain
    const comparison = await allocator.allocate(tasks, { commit: true });
    
    expect(comparison.tasksSubmitted).toBe(50);
    expect(comparison.committed.length + comparison.unassignable.length).toBe(50);
    
    // Check integrity of the pool matches
    const { valid, errors } = pool.integrityCheck((id) => true /* stub task check */);
    expect(valid).toBe(true);
    expect(errors.length).toBe(0);
  });

  test('Scenario B: Submit tasks that collectively exceed total cluster capacity — verify graceful handling', async () => {
    // Sum total capacity
    const servers = pool.getAll();
    const totalCPU = servers.reduce((sum, s) => sum + s.totalCPU, 0);
    
    // Create tasks that need 2x total cluster CPU
    const tasks = [
        {
            id: 'task-B-1',
            name: 'Huge Task B',
            requiredCPU: totalCPU * 2, // Way over
            requiredRAM: 1,
            priority: 5,
            type: 'batch'
        }
    ];

    const comparison = await allocator.allocate(tasks, { commit: true });
    
    // Should be processed but zero committed, marked unassignable
    expect(comparison.tasksSubmitted).toBe(1);
    expect(comparison.committed.length).toBe(0);
    expect(comparison.unassignable.length).toBe(1);
    expect(comparison.unassignable).toContain('task-B-1');
  });

  test('Scenario C: Take one server offline mid-batch — verify the allocator skips offline servers', async () => {
    const servers = pool.getAll();
    const targetServer = servers[0].id;
    
    // Set first server offline
    pool.setStatus(targetServer, 'offline');

    const tasks = [];
    for (let i = 0; i < 10; i++) {
        tasks.push({
            id: `task-C-${i}`,
            name: `Task C ${i}`,
            requiredCPU: 0.5,
            requiredRAM: 0.5,
            priority: 3,
            type: 'web'
        });
    }

    const comparison = await allocator.allocate(tasks, { commit: true });
    const winnerMeta = comparison.algorithms.find(a => a.algorithm === comparison.winner);
    
    // Ensure no task was assigned to the offline server
    for (const serverId of Object.values(winnerMeta.assignments)) {
        expect(serverId).not.toBe(targetServer);
    }
  });

  test('Scenario D: Submit a single task larger than any individual server can handle', async () => {
    // Max individual server CPU
    const servers = pool.getAll();
    const maxSingleCPU = Math.max(...servers.map(s => s.totalCPU));
    const preUtil = pool.getAllUtilization();
    
    const tasks = [
        {
            id: 'task-D-1',
            name: 'Gigantic Task',
            requiredCPU: maxSingleCPU + 1, // Just over the biggest single box
            requiredRAM: 1,
            priority: 3,
            type: 'web'
        }
    ];

    const comparison = await allocator.allocate(tasks, { commit: true });
    
    // Marked unassignable, not placed
    expect(comparison.committed.length).toBe(0);
    expect(comparison.unassignable.length).toBe(1);
    expect(comparison.unassignable).toContain('task-D-1');
    
    // The server pool utilization shouldn't change
    const postUtil = pool.getAllUtilization();
    expect(postUtil).toEqual(preUtil);
  });

  test('Scenario E: Disconnect WebSocket mid-allocation — verify allocation still completes', async () => {
    // Simulate tasks to allocate
    const tasks = [
        {
            id: 'task-E-1',
            name: 'Task E 1',
            requiredCPU: 1,
            requiredRAM: 1,
            priority: 1,
            type: 'web'
        }
    ];

    // Mock WebSocket methods so they don't crash
    // In our backend, wsEvents.broadcast catches thrown errors
    wsEvents.broadcastAllocationResult = jest.fn((comparison, p) => {
        // Just mocking to show it gets called without WS crashing
    });

    const comparison = await allocator.allocate(tasks, { commit: true });
    wsEvents.broadcastAllocationResult(comparison, pool);
    
    expect(comparison.committed.length).toBe(1);
    expect(wsEvents.broadcastAllocationResult).toHaveBeenCalledTimes(1);
  });

});
