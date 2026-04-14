/**
 * scripts/main.js
 * Application entry point.
 */

window.App = window.App || {};

document.addEventListener('DOMContentLoaded', async () => {
  // Initialize Submitter bindings
  if (App.TaskSubmitter) {
    App.TaskSubmitter.init();
  }

  // Initial dummy render for Charts
  if (App.Charts) {
    App.Charts.draw();
  }

  // Fetch initial pool state to populate DOM before websocket stream
  try {
    const res = await fetch(`${App.State.apiUrl}/servers`);
    const body = await res.json();
    if (body.success && body.data && App.ServerCard) {
      // REST response shape: { count, servers: [] }
      const serverList = body.data.servers ?? body.data;
      App.ServerCard.renderAll(serverList);
    }
  } catch (e) {
    console.warn('Failed to fetch initial servers.', e);
  }

  // Fetch initial metrics
  try {
    const res = await fetch(`${App.State.apiUrl}/metrics`);
    const body = await res.json();
    if (body.success && body.data) {
      App.State.metrics = body.data;
      if (App.MetricsBar) App.MetricsBar.render(body.data);
      if (App.AlgoPanel) App.AlgoPanel.render(null, body.data);
    }
  } catch (e) {
    console.warn('Failed to fetch initial metrics.', e);
  }

  // Finally, connect WebSocket
  if (App.State) {
    App.State.init();
  }
});
