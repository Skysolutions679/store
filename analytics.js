/* js/analytics.js */
'use strict';

function renderAnalytics() {
  const items = dbGetAll();

  let appreciated = 0, depreciated = 0, netChange = 0;
  items.forEach(i => {
    const diff = (i.presentValue - i.purchaseCost) * (i.quantity || 1);
    netChange += diff;
    if (diff > 0) appreciated++;
    else if (diff < 0) depreciated++;
  });

  document.getElementById('a-total').textContent  = items.length;
  document.getElementById('a-up').textContent     = appreciated;
  document.getElementById('a-down').textContent   = depreciated;
  const netEl = document.getElementById('a-net');
  netEl.textContent = fmtCurrency(Math.abs(netChange));
  netEl.style.color = netChange >= 0 ? 'var(--accent)' : 'var(--accent-pink)';

  // CATEGORY BAR CHART
  const catMap = {};
  items.forEach(i => {
    const c = i.category || 'Other';
    if (!catMap[c]) catMap[c] = { cost: 0, value: 0 };
    catMap[c].cost  += i.purchaseCost * (i.quantity || 1);
    catMap[c].value += i.presentValue * (i.quantity || 1);
  });
  const catKeys = Object.keys(catMap);

  new Chart(document.getElementById('catBarChart'), {
    type: 'bar',
    data: {
      labels: catKeys,
      datasets: [
        { label: 'Purchase Cost', data: catKeys.map(k => catMap[k].cost),  backgroundColor: 'rgba(96,200,240,.7)', borderRadius: 4 },
        { label: 'Present Value', data: catKeys.map(k => catMap[k].value), backgroundColor: 'rgba(200,240,96,.7)', borderRadius: 4 }
      ]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { position: 'top', labels: { boxWidth: 10, usePointStyle: true } },
        tooltip: { callbacks: { label: ctx => ' ' + fmtCurrency(ctx.parsed.y) } }
      },
      scales: {
        x: { grid: { color: '#1c1e22' } },
        y: { grid: { color: '#1c1e22' }, ticks: { callback: v => 'KSh ' + (v/1000).toFixed(0) + 'k' } }
      }
    }
  });

  // CONDITION DOUGHNUT
  const condMap = {};
  items.forEach(i => {
    const c = i.condition || 'Unknown';
    condMap[c] = (condMap[c] || 0) + 1;
  });
  new Chart(document.getElementById('conditionChart'), {
    type: 'doughnut',
    data: {
      labels: Object.keys(condMap),
      datasets: [{ data: Object.values(condMap), backgroundColor: CHART_COLORS, borderColor: '#141618', borderWidth: 3 }]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 10, usePointStyle: true } }
      }
    }
  });

  // TOP 5 BAR
  const top5 = [...items]
    .sort((a, b) => (b.presentValue * (b.quantity||1)) - (a.presentValue * (a.quantity||1)))
    .slice(0, 5);

  new Chart(document.getElementById('top5Chart'), {
    type: 'bar',
    data: {
      labels: top5.map(i => i.name.length > 18 ? i.name.slice(0,16)+'…' : i.name),
      datasets: [{
        label: 'Present Value',
        data: top5.map(i => i.presentValue * (i.quantity || 1)),
        backgroundColor: CHART_COLORS.slice(0, 5),
        borderRadius: 6
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: ctx => ' ' + fmtCurrency(ctx.parsed.x) } }
      },
      scales: {
        x: { grid: { color: '#1c1e22' }, ticks: { callback: v => 'KSh ' + (v/1000).toFixed(0) + 'k' } },
        y: { grid: { display: false } }
      }
    }
  });

  // DEPRECIATION SCATTER-LIKE BAR
  const deprItems = [...items].sort((a, b) => {
    const da = ((a.presentValue - a.purchaseCost) / a.purchaseCost) * 100;
    const db = ((b.presentValue - b.purchaseCost) / b.purchaseCost) * 100;
    return da - db;
  });

  new Chart(document.getElementById('deprChart'), {
    type: 'bar',
    data: {
      labels: deprItems.map(i => i.name.length > 14 ? i.name.slice(0,12)+'…' : i.name),
      datasets: [{
        label: 'Value Change %',
        data: deprItems.map(i => parseFloat(calcChange(i.purchaseCost, i.presentValue).pct)),
        backgroundColor: deprItems.map(i => {
          const ch = calcChange(i.purchaseCost, i.presentValue);
          return ch.dir === 'up' ? 'rgba(200,240,96,.75)' : ch.dir === 'down' ? 'rgba(240,60,96,.6)' : 'rgba(157,160,168,.4)';
        }),
        borderRadius: 4
      }]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: ctx => ` ${ctx.parsed.y > 0 ? '+' : ''}${ctx.parsed.y}%` } }
      },
      scales: {
        x: { grid: { display: false }, ticks: { maxRotation: 35 } },
        y: { grid: { color: '#1c1e22' }, ticks: { callback: v => v + '%' } }
      }
    }
  });

  // ANALYTICS TABLE
  const tbody = document.getElementById('analytics-table');
  tbody.innerHTML = '';
  const allSorted = [...items].sort((a, b) => (b.presentValue * (b.quantity||1)) - (a.presentValue * (a.quantity||1)));
  allSorted.forEach(item => {
    const ch = calcChange(item.purchaseCost, item.presentValue);
    const dirClass = ch.dir === 'up' ? 'badge-up' : ch.dir === 'down' ? 'badge-down' : 'badge-flat';
    const dirIcon  = ch.dir === 'up' ? '↑' : ch.dir === 'down' ? '↓' : '→';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><div class="tbl-item-wrap"><div class="tbl-thumb">${iconSvg('box')}</div><div class="tbl-name">${escapeHtml(item.name)}</div></div></td>
      <td><span class="badge badge-cat">${escapeHtml(item.category || '—')}</span></td>
      <td class="mono">${fmtCurrency(item.purchaseCost * (item.quantity||1))}</td>
      <td class="mono">${fmtCurrency(item.presentValue * (item.quantity||1))}</td>
      <td><span class="badge ${dirClass}">${dirIcon} ${ch.pct}%</span></td>
      <td><span class="badge badge-flat">${escapeHtml(item.condition || '—')}</span></td>
    `;
    tbody.appendChild(tr);
  });
}

renderAnalytics();
window.addEventListener('otarafiles:data-ready', renderAnalytics);
