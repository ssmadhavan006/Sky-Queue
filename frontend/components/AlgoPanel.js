/**
 * components/AlgoPanel.js
 * Renders the 3 Algorithm panels dynamically and orchestrates the glowing pulse for winners.
 */

window.App = window.App || {};

App.AlgoPanel = {
  containerId: 'algo-cards',
  orderedKeys: ['greedy', 'binPacking', 'genetic'],
  displayNames: {
    greedy: 'Greedy LB',
    binPacking: 'Bin Packing',
    genetic: 'Genetic GA'
  },
  panelsInitialized: false,

  render(comparisonData, summaryMetrics) {
    const container = document.getElementById(this.containerId);
    
    // Build DOM once
    if (!this.panelsInitialized) {
      container.innerHTML = this.orderedKeys.map(key => `
        <div class="algo-card" id="algo-card-${key}">
          <div class="algo-card-title">${this.displayNames[key]}</div>
          <div class="algo-card-val highlight-green" id="algo-win-${key}">0 Wins</div>
          <div class="algo-card-sub">Eff: <span id="algo-eff-${key}">--</span> | Last: <span id="algo-ms-${key}">--</span></div>
        </div>
      `).join('');
      this.panelsInitialized = true;
    }

    // Update variables
    if (comparisonData && comparisonData.algorithms) {
      comparisonData.algorithms.forEach(meta => {
        const idMap = meta.algorithm;
        const effText = document.getElementById(`algo-eff-${idMap}`);
        const msText = document.getElementById(`algo-ms-${idMap}`);
        
        const algoEff = summaryMetrics && summaryMetrics.averageEfficiency 
                          ? summaryMetrics.averageEfficiency[idMap] 
                          : meta.efficiencyScore;
        
        if (effText) effText.textContent = (algoEff * 100).toFixed(1) + '%';
        if (msText) msText.textContent = meta.executionTimeMs.toFixed(1) + 'ms';
      });

      // Show winner pulse effect
      if (comparisonData.winner) {
        this.orderedKeys.forEach(k => {
          const c = document.getElementById(`algo-card-${k}`);
          if (c) {
            c.classList.remove('active');
            if (k === comparisonData.winner) {
              c.classList.add('active');
            }
          }
        });
      }
    }

    // Update Win Counts globally
    if (summaryMetrics && summaryMetrics.algorithmWins) {
      this.orderedKeys.forEach(key => {
        const winDisplay = document.getElementById(`algo-win-${key}`);
        if (winDisplay) {
          winDisplay.textContent = `${summaryMetrics.algorithmWins[key] || 0} Wins`;
        }
      });
    }
  }
};
