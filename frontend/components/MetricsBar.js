/**
 * components/MetricsBar.js
 * Updates the Global Top Bar metrics dynamically
 */

window.App = window.App || {};

App.MetricsBar = {
  render(metrics) {
    if (!metrics) return;

    const elTasks = document.getElementById('metric-tasks-processed');
    const elUtil = document.getElementById('metric-pool-util');
    const elWinner = document.getElementById('metric-winning-algo');

    if (elTasks) {
      const count = metrics.totalTasksProcessed ?? metrics.historyCount ?? 0;
      elTasks.textContent = count.toLocaleString();
    }

    if (elUtil && metrics.globalCpuPercent !== undefined && metrics.globalRamPercent !== undefined) {
      elUtil.textContent = `CPU ${metrics.globalCpuPercent.toFixed(1)}% / RAM ${metrics.globalRamPercent.toFixed(1)}%`;
    }

    // Parse the object containing algorithmWins to find the highest winner overall
    if (elWinner && metrics.algorithmWins) {
      let topAlgo = 'N/A';
      let max = -1;
      for (const [algo, wins] of Object.entries(metrics.algorithmWins)) {
        if (wins > max) {
          max = wins;
          topAlgo = algo === 'binPacking' ? 'BIN PACK' : algo.toUpperCase();
        }
      }
      if (max === 0) topAlgo = 'NONE YET';
      elWinner.textContent = topAlgo;
    }
  }
};
