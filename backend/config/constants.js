'use strict';

module.exports = {
  // Server utilization
  UTILIZATION_THRESHOLDS: {
    OVERLOADED: parseFloat(process.env.UTILIZATION_OVERLOADED ?? '0.85'),
    BUSY: parseFloat(process.env.UTILIZATION_BUSY ?? '0.10'),
  },

  // Genetic Algorithm
  GA: {
    POPULATION_SIZE: parseInt(process.env.GA_POPULATION_SIZE ?? '30', 10),
    GENERATIONS: parseInt(process.env.GA_GENERATIONS ?? '50', 10),
    MUTATION_RATE: parseFloat(process.env.GA_MUTATION_RATE ?? '0.10'),
    MAX_MUTATIONS: parseInt(process.env.GA_MAX_MUTATIONS ?? '2', 10),
    ELITISM_RATIO: parseFloat(process.env.GA_ELITISM_RATIO ?? '0.50'),
  },

  // Task & Metrics
  METRICS_HISTORY_MAX: parseInt(process.env.METRICS_HISTORY_MAX ?? '100', 10),
  TASK_TTL_MIN_MS: parseInt(process.env.TASK_TTL_MIN_MS ?? '5000', 10),
  TASK_TTL_MAX_MS: parseInt(process.env.TASK_TTL_MAX_MS ?? '30000', 10),
  LIFECYCLE_INTERVAL_MS: parseInt(process.env.LIFECYCLE_INTERVAL_MS ?? '1000', 10),
  WS_METRICS_INTERVAL_MS: parseInt(process.env.WS_METRICS_INTERVAL_MS ?? '5000', 10)
};
