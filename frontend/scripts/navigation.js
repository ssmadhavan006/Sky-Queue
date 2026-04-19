/**
 * scripts/navigation.js
 * Handles SPA tab switching logically acting as multiple pages.
 */

window.App = window.App || {};

document.addEventListener('DOMContentLoaded', () => {
  const tabs = document.querySelectorAll('.nav-tab');
  const sections = document.querySelectorAll('.tab-content');

  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      // Remove active class from all tabs
      tabs.forEach(t => t.classList.remove('active'));
      // Remove active class from all sections
      sections.forEach(s => s.classList.remove('active'));

      // Add active to clicked tab
      tab.classList.add('active');

      // Show the target section
      const targetId = tab.getAttribute('data-target');
      const targetSection = document.getElementById(targetId);
      if (targetSection) {
        targetSection.classList.add('active');
        
        // Let the charts library know it needs to refresh its canvas 
        // dimension if it was hidden initially
        if (targetId === 'tab-analytics' && App.Charts) {
          // Add a tiny timeout to ensure display: flex has applied
          setTimeout(() => {
             App.Charts.draw();
          }, 0);
        }
      }
    });
  });
});
