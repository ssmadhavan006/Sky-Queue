/**
 * scripts/charts.js
 * Plain Canvas 2D renderer for maintaining a history of efficiency bars.
 */

window.App = window.App || {};

App.Charts = {
  canvasId: 'efficiency-chart',
  maxHistory: 5,
  gapOuter: 10,
  gapInner: 2,
  history: [], // Keep last 5 comparison batches
  
  // Hardcoded visually distinct neon colors
  colors: {
    greedy: '#F59E0B',      // amber
    binPacking: '#34D399',  // emerald
    genetic: '#6366F1'      // indigo
  },

  addBatch(comparison) {
    if (!comparison || !comparison.algorithms) return;
    
    // Sort algorithms safely
    const effs = {
      greedy: 0,
      binPacking: 0,
      genetic: 0
    };
    
    comparison.algorithms.forEach(m => {
      if (effs[m.algorithm] !== undefined) {
        effs[m.algorithm] = m.efficiencyScore;
      }
    });

    this.history.push(effs);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
    
    this.draw();
  },

  draw() {
    const canvas = document.getElementById(this.canvasId);
    if (!canvas) return;
    
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;

    // Clear background
    ctx.clearRect(0, 0, width, height);

    if (this.history.length === 0) {
      ctx.fillStyle = '#64748B'; // text-muted
      ctx.font = '12px JetBrains Mono';
      ctx.textAlign = 'center';
      ctx.fillText('WAITING FOR DATA...', width / 2, height / 2);
      return;
    }

    const PADDING_TOP = 20;
    const PADDING_BTM = 5;
    const DRAW_HEIGHT = height - PADDING_TOP - PADDING_BTM;
    
    // Divide width by maxHistory to get group width
    const groupWidth = (width - this.gapOuter * (this.maxHistory + 1)) / this.maxHistory;
    const barWidth = (groupWidth - (this.gapInner * 2)) / 3; // 3 bars per group

    // Draw
    this.history.forEach((batch, groupIndex) => {
      const startX = this.gapOuter + groupIndex * (groupWidth + this.gapOuter);
      
      const drawBar = (score, idx, color) => {
        const h = Math.max(2, score * DRAW_HEIGHT); // min 2px height
        const x = startX + idx * (barWidth + this.gapInner);
        const y = height - PADDING_BTM - h;

        ctx.fillStyle = color;
        ctx.fillRect(x, y, barWidth, h);

        // optional text label overhead
        if (score > 0) {
          ctx.fillStyle = '#94A3B8';
          ctx.font = '9px JetBrains Mono';
          ctx.textAlign = 'center';
          ctx.fillText((score * 100).toFixed(0), x + barWidth/2, y - 4);
        }
      };

      drawBar(batch.greedy, 0, this.colors.greedy);
      drawBar(batch.binPacking, 1, this.colors.binPacking);
      drawBar(batch.genetic, 2, this.colors.genetic);
    });
  }
};
