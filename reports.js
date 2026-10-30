/* js/reports.js */
'use strict';

function populateReportCategories() {
  const sel = document.getElementById('report-cat');
  const selected = sel.value;
  while (sel.options.length > 1) sel.remove(1);
  dbCategories().forEach(c => {
    const o = document.createElement('option');
    o.value = c; o.textContent = c;
    o.selected = c === selected;
    sel.appendChild(o);
  });
}

(function() {
  populateReportCategories();
  document.getElementById('report-date').textContent = new Date().toLocaleDateString('en-GB', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });
  generateReport();
})();
window.addEventListener('otarafiles:data-ready', () => {
  populateReportCategories();
  generateReport();
});

function generateReport() {
  const type   = document.getElementById('report-type').value;
  const cat    = document.getElementById('report-cat').value;
  const sort   = document.getElementById('report-sort').value;

  let items = dbGetAll();
  if (cat) items = items.filter(i => i.category === cat);

  // Sort
  switch(sort) {
    case 'value-desc': items.sort((a,b) => (b.presentValue*(b.quantity||1)) - (a.presentValue*(a.quantity||1))); break;
    case 'value-asc':  items.sort((a,b) => (a.presentValue*(a.quantity||1)) - (b.presentValue*(b.quantity||1))); break;
    case 'date':       items.sort((a,b) => new Date(a.purchaseDate) - new Date(b.purchaseDate)); break;
    default:           items.sort((a,b) => a.name.localeCompare(b.name));
  }

  // Filter by type
  if (type === 'depreciation') items = items.filter(i => i.presentValue < i.purchaseCost);
  if (type === 'top') items = items.slice(0, 10);

  // Summary
  const totalCost  = items.reduce((s,i) => s + i.purchaseCost * (i.quantity||1), 0);
  const totalValue = items.reduce((s,i) => s + i.presentValue * (i.quantity||1), 0);
  const netChange  = totalValue - totalCost;

  const sumEl = document.getElementById('report-summary');
  sumEl.innerHTML = `
    <div class="report-summary-card"><div class="report-summary-label">Items</div><div class="report-summary-val">${items.length}</div></div>
    <div class="report-summary-card"><div class="report-summary-label">Total Cost</div><div class="report-summary-val">${fmtCurrency(totalCost)}</div></div>
    <div class="report-summary-card"><div class="report-summary-label">Total Value</div><div class="report-summary-val">${fmtCurrency(totalValue)}</div></div>
    <div class="report-summary-card"><div class="report-summary-label">Net Change</div><div class="report-summary-val" style="color:${netChange>=0?'var(--accent)':'var(--accent-pink)'}">${netChange>=0?'+':''}${fmtCurrency(netChange)}</div></div>
  `;

  const labels = {
    full: 'Full Inventory Listing',
    category: `Category: ${cat || 'All'}`,
    depreciation: 'Depreciated Items Only',
    top: 'Top 10 Items by Value'
  };
  document.getElementById('report-section-label').textContent = labels[type] || '';

  // Table body
  const tbody = document.getElementById('report-tbody');
  tbody.innerHTML = '';
  items.forEach((item, idx) => {
    const ch = calcChange(item.purchaseCost, item.presentValue);
    const dirIcon  = ch.dir === 'up' ? '↑' : ch.dir === 'down' ? '↓' : '→';
    const dirColor = ch.dir === 'up' ? 'var(--accent)' : ch.dir === 'down' ? 'var(--accent-pink)' : 'var(--text3)';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="mono" style="color:var(--text3)">${idx + 1}</td>
      <td style="font-weight:600">${escapeHtml(item.name)}</td>
      <td>${escapeHtml(item.category || '—')}</td>
      <td>${escapeHtml(item.condition || '—')}</td>
      <td class="mono">${escapeHtml(fmtDate(item.purchaseDate))}</td>
      <td class="mono">${fmtCurrency(item.purchaseCost * (item.quantity||1))}</td>
      <td class="mono">${fmtCurrency(item.presentValue * (item.quantity||1))}</td>
      <td class="mono" style="color:${dirColor}">${dirIcon} ${ch.pct}%</td>
    `;
    tbody.appendChild(tr);
  });

  // Footer totals
  const tfoot = document.getElementById('report-tfoot');
  tfoot.innerHTML = `<tr>
    <td colspan="5" style="text-align:right;font-family:var(--font-mono);font-size:11px;color:var(--text3)">TOTALS</td>
    <td class="mono">${fmtCurrency(totalCost)}</td>
    <td class="mono">${fmtCurrency(totalValue)}</td>
    <td class="mono" style="color:${netChange>=0?'var(--accent)':'var(--accent-pink)'}">${netChange>=0?'+':''}${(((netChange/totalCost)*100)||0).toFixed(1)}%</td>
  </tr>`;
}

function printReport() {
  window.print();
}
