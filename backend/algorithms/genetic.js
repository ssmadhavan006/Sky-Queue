/**
 * genetic.js
 * Genetic Algorithm (GA) task allocator — pure, stateless module.
 *
 * Representation:
 *   chromosome = string[]   where chromosome[i] = serverId assigned to tasks[i]
 *                           null means task i is unassignable in this individual
 *
 * Pipeline per generation:
 *   1. Evaluate fitness for all chromosomes
 *   2. Select top 50% as parents
 *   3. Pair parents and apply single-point crossover → offspring
 *   4. Apply mutation (10% per task, reassign 1–2 tasks)
 *   5. Repair any constraint violations
 *   6. Combine parents + offspring → next population (elitism)
 *
 * Fitness rewards:
 *   + High placement rate (tasks placed / tasks total)
 *   + Low maximum server utilization (penalises hotspots)
 *   + Low number of active servers (consolidation)
 *
 * GA is capped at 50 generations to stay under ~2 s on commodity hardware.
 */

'use strict';

const {
  buildServerWorkingCopy,
  buildServerReports,
  countServersUsed,
  ALGORITHM_NAMES,
} = require('./shared');

// ─── Tuneable parameters ──────────────────────────────────────────────────────

const { GA } = require('../config/constants');

const POPULATION_SIZE  = GA.POPULATION_SIZE;
const GENERATIONS      = GA.GENERATIONS;
const MUTATION_RATE    = GA.MUTATION_RATE;   // probability per task position
const MAX_MUTATIONS    = GA.MAX_MUTATIONS;      // max tasks reassigned per mutation event
const ELITISM_RATIO    = GA.ELITISM_RATIO;   // keep best 50% as parents

// ─── Seedable PRNG (LCG) — enables deterministic tests ───────────────────────

let _seed = Date.now();

/**
 * Set a fixed seed for reproducible runs (call before runGenetic in tests).
 * @param {number} seed
 */
function setSeed(seed) {
  _seed = seed >>> 0;
}

/**
 * Returns a float in [0, 1) — replaces Math.random() throughout this module.
 */
function rand() {
  // Park-Miller LCG
  _seed = Math.imul(1664525, _seed) + 1013904223 >>> 0;
  return _seed / 0x100000000;
}

/**
 * Random integer in [lo, hi] inclusive.
 */
function randInt(lo, hi) {
  return lo + Math.floor(rand() * (hi - lo + 1));
}

// ─── Capacity helpers ─────────────────────────────────────────────────────────

/** @param {object} srv @param {object} task */
function canFit(srv, task) {
  return (
    srv.usedCPU + task.requiredCPU <= srv.totalCPU &&
    srv.usedRAM + task.requiredRAM <= srv.totalRAM
  );
}

// Build a fresh working map from a chromosome for evaluation
function buildWorkingFromChromosome(chromosome, tasks, servers) {
  const working = buildServerWorkingCopy(servers);
  for (let i = 0; i < tasks.length; i++) {
    const sid = chromosome[i];
    if (sid === null) continue;
    const s = working[sid];
    s.usedCPU     += tasks[i].requiredCPU;
    s.usedRAM     += tasks[i].requiredRAM;
    s.newTaskCount += 1;
  }
  return working;
}

// ─── Fitness function ─────────────────────────────────────────────────────────

const W_PLACEMENT    = 0.50;   // weight: tasks placed
const W_HOTSPOT      = 0.30;   // weight: maximum utilisation (inverted)
const W_CONSOLIDATION = 0.20;  // weight: servers used (inverted)

/**
 * Higher is better.
 * @param {(string|null)[]} chromosome
 * @param {import('./shared').TaskInput[]} tasks
 * @param {import('./shared').ServerSnapshot[]} servers
 * @returns {number}  0–1 (approximately)
 */
function fitness(chromosome, tasks, servers) {
  const working = buildWorkingFromChromosome(chromosome, tasks, servers);

  const tasksPlaced = chromosome.filter(sid => sid !== null).length;
  const placementScore = tasksPlaced / tasks.length;

  // Maximum utilisation across all servers (0–1 fraction)
  const serverList = Object.values(working);
  const maxUtil = serverList.reduce((max, s) => {
    const util = Math.max(s.usedCPU / s.totalCPU, s.usedRAM / s.totalRAM);
    return Math.max(max, util);
  }, 0);
  const hotspotScore = 1 - maxUtil; // invert: lower max util = higher score

  // Consolidation: fewer active servers
  const activeServers = serverList.filter(s => s.newTaskCount > 0).length;
  const consolidationScore = activeServers === 0
    ? 1
    : 1 - activeServers / servers.length;

  return (
    W_PLACEMENT    * placementScore +
    W_HOTSPOT      * hotspotScore   +
    W_CONSOLIDATION * consolidationScore
  );
}

// ─── Population initialisation ────────────────────────────────────────────────

/**
 * Generate one random valid chromosome.
 * Tries random server assignments; marks task null if no server can fit it
 * after multiple attempts.
 */
function randomChromosome(tasks, servers) {
  const working = buildServerWorkingCopy(servers);
  const chromosome = new Array(tasks.length).fill(null);
  const serverIds = servers.map(s => s.id);

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    // Collect valid servers at this moment
    const validIds = serverIds.filter(sid => working[sid].status !== 'offline' && canFit(working[sid], task));
    if (validIds.length === 0) {
      chromosome[i] = null;
      continue;
    }
    const chosen = validIds[randInt(0, validIds.length - 1)];
    chromosome[i] = chosen;
    working[chosen].usedCPU += task.requiredCPU;
    working[chosen].usedRAM += task.requiredRAM;
  }
  return chromosome;
}

/**
 * Generate the initial population.
 * Always seeds with one greedy-like chromosome for faster convergence.
 */
function initialPopulation(tasks, servers) {
  const pop = [];
  for (let i = 0; i < POPULATION_SIZE; i++) {
    pop.push(randomChromosome(tasks, servers));
  }
  return pop;
}

// ─── Selection ────────────────────────────────────────────────────────────────

/**
 * Return the top `Math.floor(pop.length * ELITISM_RATIO)` chromosomes by fitness.
 */
function selectParents(population, tasks, servers) {
  const scored = population.map(c => ({ c, f: fitness(c, tasks, servers) }));
  scored.sort((a, b) => b.f - a.f);
  const keep = Math.max(2, Math.floor(population.length * ELITISM_RATIO));
  return scored.slice(0, keep).map(x => x.c);
}

// ─── Crossover ────────────────────────────────────────────────────────────────

/**
 * Single-point crossover — swap the suffix of two parents at a random index.
 * Returns two offspring.
 */
function crossover(parentA, parentB) {
  const len = parentA.length;
  if (len < 2) return [[...parentA], [...parentB]];
  const point = randInt(1, len - 1);
  const childA = [...parentA.slice(0, point), ...parentB.slice(point)];
  const childB = [...parentB.slice(0, point), ...parentA.slice(point)];
  return [childA, childB];
}

// ─── Mutation ─────────────────────────────────────────────────────────────────

/**
 * Randomly reassign up to MAX_MUTATIONS task positions with MUTATION_RATE probability.
 * Does NOT validate capacity — repair() handles that afterward.
 */
function mutate(chromosome, tasks, servers) {
  const result = [...chromosome];
  const serverIds = servers.map(s => s.id);
  let mutations = 0;

  for (let i = 0; i < result.length && mutations < MAX_MUTATIONS; i++) {
    if (rand() < MUTATION_RATE) {
      const task = tasks[i];
      // Pick any server (may violate capacity — repair will fix)
      const newSid = serverIds[randInt(0, serverIds.length - 1)];
      result[i] = newSid;
      mutations++;
    }
  }
  return result;
}

// ─── Repair ───────────────────────────────────────────────────────────────────

/**
 * Scan for capacity violations and reassign offending tasks to the
 * least-loaded server that can fit them.
 * If nothing can fit, mark the task as null (unassignable).
 *
 * @param {(string|null)[]} chromosome
 * @param {import('./shared').TaskInput[]} tasks
 * @param {import('./shared').ServerSnapshot[]} servers
 * @returns {(string|null)[]}
 */
function repair(chromosome, tasks, servers) {
  // Rebuild working from scratch, processing positions in order.
  // When a task would overflow its assigned server, it gets reassigned.
  const working = buildServerWorkingCopy(servers);
  const repaired = new Array(tasks.length).fill(null);

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    const sid = chromosome[i];

    if (sid !== null && canFit(working[sid], task)) {
      // Valid placement
      repaired[i] = sid;
      working[sid].usedCPU += task.requiredCPU;
      working[sid].usedRAM += task.requiredRAM;
    } else {
      // Constraint violated or null — find least-loaded alternative
      let bestSid = null;
      let bestUtil = Infinity;

      for (const [altId, altSrv] of Object.entries(working)) {
        if (altSrv.status === 'offline') continue;
        if (!canFit(altSrv, task)) continue;
        const util = (altSrv.usedCPU / altSrv.totalCPU) + (altSrv.usedRAM / altSrv.totalRAM);
        if (util < bestUtil) {
          bestUtil = util;
          bestSid  = altId;
        }
      }

      repaired[i] = bestSid; // null if truly unplaceable
      if (bestSid !== null) {
        working[bestSid].usedCPU += task.requiredCPU;
        working[bestSid].usedRAM += task.requiredRAM;
      }
    }
  }

  return repaired;
}

// ─── Main export ──────────────────────────────────────────────────────────────

/**
 * Run the Genetic Algorithm.
 *
 * @param {import('./shared').TaskInput[]} tasks
 * @param {import('./shared').ServerSnapshot[]} servers
 * @param {{ seed?: number }} [options]
 * @returns {import('./shared').AlgorithmResult & { generationsRun: number, finalFitness: number }}
 */
function runGenetic(tasks, servers, options = {}) {
  if (options.seed !== undefined) setSeed(options.seed);

  let population = initialPopulation(tasks, servers);
  let bestChromosome = population[0];
  let bestFitness = -Infinity;

  for (let gen = 0; gen < GENERATIONS; gen++) {
    // Evaluate & track global best
    for (const chromo of population) {
      const f = fitness(chromo, tasks, servers);
      if (f > bestFitness) {
        bestFitness = f;
        bestChromosome = [...chromo];
      }
    }

    // Select parents
    const parents = selectParents(population, tasks, servers);

    // Produce offspring via crossover + mutation + repair
    const offspring = [];
    for (let p = 0; p < parents.length - 1; p += 2) {
      const [c1, c2] = crossover(parents[p], parents[p + 1]);
      offspring.push(repair(mutate(c1, tasks, servers), tasks, servers));
      offspring.push(repair(mutate(c2, tasks, servers), tasks, servers));
    }

    // Elitism: carry parents forward and add offspring
    population = [...parents, ...offspring].slice(0, POPULATION_SIZE);
  }

  // Final evaluation of best chromosome
  const working = buildWorkingFromChromosome(bestChromosome, tasks, servers);

  const assignments = {};
  const unassignable = [];

  for (let i = 0; i < tasks.length; i++) {
    const sid = bestChromosome[i];
    assignments[tasks[i].id] = sid;
    if (sid === null) unassignable.push(tasks[i].id);
  }

  return {
    algorithm: ALGORITHM_NAMES.GENETIC,
    assignments,
    unassignable,
    serverReports: buildServerReports(working),
    serversUsed: countServersUsed(working),
    serversAvailable: servers.length,
    tasksPlaced: tasks.length - unassignable.length,
    tasksTotal: tasks.length,
    generationsRun: GENERATIONS,
    finalFitness: +bestFitness.toFixed(6),
  };
}

module.exports = {
  runGenetic,
  setSeed,
  fitness,
  repair,
  POPULATION_SIZE,
  GENERATIONS,
  MUTATION_RATE,
};
