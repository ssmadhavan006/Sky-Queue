/**
 * scripts/renderer.js
 * The orchestration layer passing websocket events to appropriate rendering components.
 */

window.App = window.App || {};

App.Renderer = {
  handleEvent(type, payload) {
    switch (type) {
      case 'SERVER_UPDATE':
        if (window.App.ServerCard) {
          window.App.ServerCard.renderAll(payload);
        }
        break;

      case 'TASK_ASSIGNED':
        if (window.App.TaskQueue && payload.queueSnapshot) {
          window.App.TaskQueue.render(payload.queueSnapshot);
        }
        if (window.App.ServerCard && payload.assignment && payload.assignment.serverId) {
          window.App.ServerCard.pulse(payload.assignment.serverId);
        }
        break;

      case 'ALLOCATION_COMPLETE':
        if (window.App.AlgoPanel) {
          // Pass metrics snapshot from global state along with comparison data
          window.App.AlgoPanel.render(payload, window.App.State.metrics);
        }
        if (window.App.Charts) {
          window.App.Charts.addBatch(payload);
        }
        if (payload.aiAnalysis) {
          this.renderAdvisor(payload.aiAnalysis);
        }
        // Refresh recent task activity
        window.App.State.fetchRecentTasks();
        break;

      case 'METRICS_UPDATE':
        window.App.State.metrics = payload;
        if (window.App.MetricsBar) {
          window.App.MetricsBar.render(payload);
        }
        if (window.App.AlgoPanel && window.App.AlgoPanel.panelsInitialized) {
          window.App.AlgoPanel.render(null, payload);
        }
        break;

      default:
        console.warn('Unknown event type', type, payload);
    }
  },

  renderAdvisor(aiAnalysis) {
    const box = document.querySelector('.advisor-box');
    const recText = document.getElementById('advisor-recommendation');
    const confFill = document.getElementById('advisor-confidence-fill');
    const statusInd = document.getElementById('advisor-status');
    const reasoningText = document.getElementById('advisor-reasoning');
    const flagsBox = document.getElementById('advisor-flags');

    if (!box || !recText) return;

    // Detect offline fallback by looking for 0 confidence or "offline" in reasoning
    const isOffline = (aiAnalysis.confidence === 0 && (aiAnalysis.reasoning || '').includes('offline'));

    if (isOffline) {
      box.classList.add('offline');
      statusInd.className = 'status-indicator offline';
      statusInd.textContent = 'OFFLINE';
      confFill.style.width = '0%';
    } else {
      box.classList.remove('offline');
      statusInd.className = 'status-indicator ok';
      statusInd.textContent = 'OLLAMA ACTIVE';
      confFill.style.width = Math.min(100, Math.max(0, aiAnalysis.confidence * 100)) + '%';
    }

    recText.textContent = aiAnalysis.recommendation || 'No Recommendation';
    reasoningText.textContent = aiAnalysis.reasoning || '';
    
    // Render flags
    const flagsArray = Array.isArray(aiAnalysis.flags) ? aiAnalysis.flags : [];
    if (flagsArray.length === 0) {
        flagsBox.innerHTML = '';
    } else {
        flagsBox.innerHTML = flagsArray.map(flag => `<span class="flag-chip">${flag}</span>`).join('');
    }
  }
};
