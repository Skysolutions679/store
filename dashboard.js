/* js/dashboard.js */
'use strict';

function renderDashboard() {
  const items = dbGetAll();

  // KPIs
  const totalPurchase = items.reduce((s, i) => s + (i.purchaseCost * (i.quantity || 1)), 0);
  const totalPresent  = items.reduce((s, i) => s + (i.presentValue * (i.quantity || 1)), 0);
  const diff = totalPresent - totalPurchase;
  const cats = new Set(items.map(i => i.category)).size;

  document.getElementById('kpi-total').textContent    = items.length;
  document.getElementById('kpi-purchase').textContent = fmtCurrency(totalPurchase);
  document.getElementById('kpi-present').textContent  = fmtCurrency(totalPresent);
  document.getElementById('kpi-cats').textContent     = cats;

  const changeEl = document.getElementById('kpi-val-change');
  changeEl.classList.remove('up', 'down');
  if (diff > 0) {
    changeEl.textContent = `↑ +${fmtCurrency(diff)}`;
    changeEl.classList.add('up');
  } else if (diff < 0) {
    changeEl.textContent = `↓ ${fmtCurrency(diff)}`;
    changeEl.classList.add('down');
  } else {
    changeEl.textContent = 'No change';
  }

  // VALUE OVER TIME CHART
  const sorted = [...items].sort((a, b) => new Date(a.purchaseDate) - new Date(b.purchaseDate));
  const labels = sorted.map(i => i.name.length > 16 ? i.name.slice(0, 14) + '…' : i.name);
  const costData = sorted.map(i => i.purchaseCost * (i.quantity || 1));
  const valueData = sorted.map(i => i.presentValue * (i.quantity || 1));

  new Chart(document.getElementById('valueChart'), {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Purchase Cost',
          data: costData,
          borderColor: '#60c8f0',
          backgroundColor: 'rgba(96,200,240,.1)',
          fill: true,
          tension: .4,
          pointRadius: 3,
          pointBackgroundColor: '#60c8f0'
        },
        {
          label: 'Present Value',
          data: valueData,
          borderColor: '#c8f060',
          backgroundColor: 'rgba(200,240,96,.08)',
          fill: true,
          tension: .4,
          pointRadius: 3,
          pointBackgroundColor: '#c8f060'
        }
      ]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { position: 'top', labels: { boxWidth: 10, usePointStyle: true } },
        tooltip: {
          callbacks: {
            label: ctx => ' ' + fmtCurrency(ctx.parsed.y)
          }
        }
      },
      scales: {
        x: { grid: { color: '#1c1e22' }, ticks: { maxRotation: 30 } },
        y: {
          grid: { color: '#1c1e22' },
          ticks: { callback: v => 'KSh ' + (v / 1000).toFixed(0) + 'k' }
        }
      }
    }
  });

  // CATEGORY DOUGHNUT
  const catMap = {};
  items.forEach(i => {
    const c = i.category || 'Other';
    catMap[c] = (catMap[c] || 0) + (i.presentValue * (i.quantity || 1));
  });
  const catLabels = Object.keys(catMap);
  const catVals = Object.values(catMap);

  new Chart(document.getElementById('categoryChart'), {
    type: 'doughnut',
    data: {
      labels: catLabels,
      datasets: [{
        data: catVals,
        backgroundColor: CHART_COLORS.slice(0, catLabels.length),
        borderColor: '#141618',
        borderWidth: 3
      }]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 10, usePointStyle: true } },
        tooltip: { callbacks: { label: ctx => ' ' + fmtCurrency(ctx.parsed) } }
      }
    }
  });

  // RECENT ITEMS (last 6)
  const recent = [...items].slice(0, 6);
  const grid = document.getElementById('recent-items-grid');
  grid.innerHTML = '';

  if (recent.length === 0) {
    grid.innerHTML = `<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg><h3>No items yet</h3><p>Add your first item to get started.</p></div>`;
  } else {
    recent.forEach((item, i) => {
      const card = buildItemCard(item, () => { window.location.href = 'inventory.html'; });
      card.style.animationDelay = `${i * 60}ms`;
      grid.appendChild(card);
    });
  }
}

renderDashboard();
window.addEventListener('otarafiles:data-ready', renderDashboard);
