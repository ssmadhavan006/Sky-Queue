/**
 * scripts/taskSubmitter.js
 * Handles form interaction, API POSTs, and keyboard shortcuts.
 */

window.App = window.App || {};

App.TaskSubmitter = {
  init() {
    this.bindForm();
    this.bindShortcuts();
    this.bindTypeSelector();
  },

  bindTypeSelector() {
    const parent = document.getElementById('task-type');
    if (!parent) return;
    
    parent.addEventListener('click', (e) => {
      if (e.target.classList.contains('segment')) {
        Array.from(parent.querySelectorAll('.segment')).forEach(btn => btn.classList.remove('active'));
        e.target.classList.add('active');
      }
    });

    const slider = document.getElementById('task-priority');
    const prival = document.getElementById('priority-val');
    if (slider && prival) {
      slider.addEventListener('input', (e) => prival.textContent = e.target.value);
    }
  },

  async submitTaskForm(e) {
    if (e) e.preventDefault();
    
    const nameInput = document.getElementById('task-name');
    const activeType = document.querySelector('.segment.active');
    
    const payload = {
      name: nameInput.value || 'Custom Task',
      requiredCPU: parseFloat(document.getElementById('task-cpu').value),
      requiredRAM: parseFloat(document.getElementById('task-ram').value),
      priority: parseInt(document.getElementById('task-priority').value, 10),
      type: activeType ? activeType.getAttribute('data-val') : 'web'
    };

    try {
      const res = await fetch(`${App.State.apiUrl}/tasks/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        nameInput.value = ''; // clear form
      }
    } catch (err) {
      console.error('Submit Failed', err);
    }
  },

  async triggerReplay(btn) {
    if (btn) btn.disabled = true;
    try {
      const res = await fetch(`${App.State.apiUrl}/metrics/history`);
      const body = await res.json();
      if (!body.success || !body.data || body.data.length === 0) {
        if(btn) btn.disabled = false;
        return;
      }
      
      const history = body.data.slice(-10); // Replay last 10
      let i = 0;
      const interval = setInterval(() => {
        if (i >= history.length) {
          clearInterval(interval);
          if (btn) btn.disabled = false;
          // Re-sync live UI
          window.App.State.fetchQueue();
          return;
        }
        
        const comparison = history[i];
        if (comparison && comparison.algorithms) {
           const winnerMeta = comparison.algorithms.find(a => a.algorithm === comparison.winner);
           if (winnerMeta && window.App.ServerCard) {
              window.App.ServerCard.renderAll(Object.values(winnerMeta.serverReports));
           }
        }
        i++;
      }, 500); // 500ms between frames
      
    } catch (err) {
      console.error('Replay Failed', err);
      if (btn) btn.disabled = false;
    }
  },

  async triggerStressTest() {
    const randomTemplateId = `tmpl-${String(Math.floor(Math.random() * 10) + 1).padStart(3, '0')}`;
    try {
      await fetch(`${App.State.apiUrl}/tasks/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ templateId: randomTemplateId, count: 10 })
      });
    } catch (err) {
      console.error('Stress Reset Failed', err);
    }
  },

  async triggerReset() {
    if (confirm("Reset the entire server pool?")) {
      try {
        await fetch(`${App.State.apiUrl}/servers/reset`, { method: 'POST' });
        // After reset, we must re-render the queue natively
        window.App.State.fetchQueue();
      } catch (err) {
        console.error('Reset Failed', err);
      }
    }
  },

  bindForm() {
    const form = document.getElementById('task-form');
    if (form) {
      form.addEventListener('submit', (e) => this.submitTaskForm(e));
    }

    const btnStress = document.getElementById('btn-stress');
    if (btnStress) {
      btnStress.addEventListener('click', () => this.triggerStressTest());
    }

    const btnReset = document.getElementById('btn-reset');
    if (btnReset) {
      btnReset.addEventListener('click', () => this.triggerReset());
    }

    const btnReplay = document.getElementById('btn-replay');
    if (btnReplay) {
      btnReplay.addEventListener('click', () => this.triggerReplay(btnReplay));
    }
  },

  bindShortcuts() {
    document.addEventListener('keydown', (e) => {
      // Don't intercept shortcuts if typing in an input EXCEPT for Enter
      const inInput = e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT';

      if (e.key.toLowerCase() === 's' && !inInput) {
        e.preventDefault();
        const input = document.getElementById('task-name');
        if (input) input.focus();
      }

      if (e.key === 'Enter' && inInput) {
        e.preventDefault();
        this.submitTaskForm();
      }

      if (e.key === ' ' && !inInput) {
        e.preventDefault();
        this.triggerStressTest();
      }

      if (e.key.toLowerCase() === 'r' && !inInput) {
        e.preventDefault();
        this.triggerReset();
      }
    });
  }
};
