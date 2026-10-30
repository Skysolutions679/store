/* js/inventory.js */
'use strict';

let currentView = 'grid';
let currentModalId = null;

function populateInventoryCategories() {
  const sel = document.getElementById('inv-category');
  while (sel.options.length > 1) sel.remove(1);
  dbCategories().forEach(c => {
    const o = document.createElement('option');
    o.value = c; o.textContent = c;
    sel.appendChild(o);
  });
}

function filterInventory() {
  const search = document.getElementById('inv-search').value.toLowerCase();
  const cat    = document.getElementById('inv-category').value;
  const sort   = document.getElementById('inv-sort').value;

  let items = dbGetAll().filter(item => {
    const matchSearch = !search ||
      item.name.toLowerCase().includes(search) ||
      (item.description || '').toLowerCase().includes(search) ||
      (item.category || '').toLowerCase().includes(search) ||
      (item.tags || []).some(t => t.toLowerCase().includes(search));
    const matchCat = !cat || item.category === cat;
    return matchSearch && matchCat;
  });

  items.sort((a, b) => {
    switch(sort) {
      case 'date-asc':  return new Date(a.purchaseDate) - new Date(b.purchaseDate);
      case 'date-desc': return new Date(b.purchaseDate) - new Date(a.purchaseDate);
      case 'value-desc':return (b.presentValue * (b.quantity||1)) - (a.presentValue * (a.quantity||1));
      case 'value-asc': return (a.presentValue * (a.quantity||1)) - (b.presentValue * (b.quantity||1));
      case 'name-asc':  return a.name.localeCompare(b.name);
      default: return 0;
    }
  });

  document.getElementById('inv-count').textContent = `${items.length} item${items.length !== 1 ? 's' : ''}`;
  renderGrid(items);
  renderList(items);
}

function renderGrid(items) {
  const grid = document.getElementById('inv-grid');
  grid.innerHTML = '';

  if (items.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <h3>No items found</h3>
      <p>Try adjusting your search or filters.</p>
    </div>`;
    return;
  }

  items.forEach((item, i) => {
    const card = buildItemCard(item, () => openModal(item.id));
    card.style.animationDelay = `${i * 40}ms`;
    grid.appendChild(card);
  });
}

function renderList(items) {
  const tbody = document.getElementById('inv-table-body');
  tbody.innerHTML = '';

  items.forEach(item => {
    const ch = calcChange(item.purchaseCost, item.presentValue);
    const dirClass = ch.dir === 'up' ? 'badge-up' : ch.dir === 'down' ? 'badge-down' : 'badge-flat';
    const dirIcon = ch.dir === 'up' ? '↑' : ch.dir === 'down' ? '↓' : '→';

    const tr = document.createElement('tr');
    const imageSource = safeImageSource(item.image);
    tr.innerHTML = `
      <td>
        <div class="tbl-item-wrap">
          <div class="tbl-thumb">${imageSource
            ? `<img src="${escapeHtml(imageSource)}" alt=""/>`
            : iconSvg('box')}
          </div>
          <div>
            <div class="tbl-name">${escapeHtml(item.name)}</div>
            <div class="tbl-desc">${escapeHtml(item.location || '—')}</div>
          </div>
        </div>
      </td>
      <td><span class="badge badge-cat">${escapeHtml(item.category || '—')}</span></td>
      <td class="mono">${escapeHtml(fmtDate(item.purchaseDate))}</td>
      <td class="mono">${fmtCurrency(item.purchaseCost)}</td>
      <td class="mono">${fmtCurrency(item.presentValue)}</td>
      <td><span class="badge ${dirClass}">${dirIcon} ${ch.pct}%</span></td>
    `;
    const actions = document.createElement('td');
    [
      ['View', () => openModal(item.id)],
      ['Edit', () => editItem(item.id)],
      ['Archive', () => deleteItem(item.id)],
    ].forEach(([label, action]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tbl-action-btn';
      button.textContent = label;
      button.addEventListener('click', action);
      actions.appendChild(button);
    });
    tr.appendChild(actions);
    tbody.appendChild(tr);
  });
}

function setView(v) {
  currentView = v;
  const grid = document.getElementById('inv-grid');
  const list = document.getElementById('inv-list-view');
  const btnG = document.getElementById('view-grid');
  const btnL = document.getElementById('view-list');

  if (v === 'grid') {
    grid.classList.remove('hidden');
    list.classList.add('hidden');
    btnG.classList.add('active');
    btnL.classList.remove('active');
  } else {
    grid.classList.add('hidden');
    list.classList.remove('hidden');
    btnL.classList.add('active');
    btnG.classList.remove('active');
  }
}

function openModal(id) {
  const item = dbGet(id);
  if (!item) return;
  currentModalId = id;

  const ch = calcChange(item.purchaseCost, item.presentValue);
  const dirColor = ch.dir === 'up' ? 'var(--accent)' : ch.dir === 'down' ? 'var(--accent-pink)' : 'var(--text3)';
  const dirIcon  = ch.dir === 'up' ? '↑' : ch.dir === 'down' ? '↓' : '→';

  const imgWrap = document.querySelector('.modal-img-wrap');
  const modalImg = document.getElementById('modal-img');
  const imageSource = safeImageSource(item.image);
  if (imageSource) {
    modalImg.src = imageSource;
    modalImg.style.display = 'block';
    imgWrap.innerHTML = '';
    imgWrap.appendChild(modalImg);
  } else {
    imgWrap.innerHTML = iconSvg('box');
  }

  document.getElementById('modal-cat').textContent  = item.category || 'Uncategorized';
  document.getElementById('modal-name').textContent = item.name;
  document.getElementById('modal-desc').textContent = item.description || 'No description provided.';
  document.getElementById('modal-date').textContent = fmtDate(item.purchaseDate);
  document.getElementById('modal-cost').textContent = fmtCurrency(item.purchaseCost);
  document.getElementById('modal-value').textContent = fmtCurrency(item.presentValue);

  const changeEl = document.getElementById('modal-change');
  changeEl.innerHTML = `<span style="color:${dirColor}">${dirIcon} ${Math.abs(ch.diff).toLocaleString()} (${ch.pct}%)</span>`;

  document.getElementById('modal-overlay').classList.add('open');
}

function closeModal() {
  document.getElementById('modal-overlay').classList.remove('open');
  currentModalId = null;
}

function editItem(id) {
  window.location.href = `add-item.html?edit=${id}`;
}

async function deleteItem(id) {
  if (!confirm('Archive this item? It will be hidden from active inventory.')) return;
  const archived = await dbDelete(id);
  if (!archived) {
    showToast('The item could not be archived. Check local storage and retry.', 'error');
    return;
  }
  closeModal();
  showToast('Item archived.');
  filterInventory();
}

// Init
populateInventoryCategories();
filterInventory();
window.addEventListener('otarafiles:data-ready', () => {
  populateInventoryCategories();
  filterInventory();
});
