/* js/add-item.js */
'use strict';

let selectedCondition = 'Excellent';
let imageDataUrl = null;
let editingId = null;

// Check for edit mode
(function() {
  const params = new URLSearchParams(window.location.search);
  const editId = params.get('edit');
  if (!editId) return;

  const item = dbGet(editId);
  if (!item) return;

  editingId = editId;
  document.getElementById('form-page-title').textContent = 'Edit Item';
  document.getElementById('page-breadcrumb-label').textContent = 'Edit Item';

  // Populate fields
  document.getElementById('f-name').value     = item.name || '';
  document.getElementById('f-desc').value     = item.description || '';
  document.getElementById('f-date').value     = item.purchaseDate || '';
  document.getElementById('f-cost').value     = item.purchaseCost || '';
  document.getElementById('f-value').value    = item.presentValue || '';
  document.getElementById('f-qty').value      = item.quantity || 1;
  document.getElementById('f-location').value = item.location || '';
  document.getElementById('f-tags').value     = (item.tags || []).join(', ');

  // Category
  const catSel = document.getElementById('f-category');
  let found = false;
  for (const opt of catSel.options) {
    if (opt.value === item.category) { opt.selected = true; found = true; break; }
  }
  if (!found) document.getElementById('f-category-custom').value = item.category || '';

  // Condition
  setCondition(item.condition || 'Good');

  // Image
  if (item.image) {
    imageDataUrl = item.image;
    document.getElementById('img-preview').src = item.image;
    document.getElementById('img-preview').classList.remove('hidden');
    document.getElementById('img-placeholder').classList.add('hidden');
    document.getElementById('clear-img-btn').style.display = 'block';
  }

  updateValuePreview();
})();

function setCondition(c) {
  selectedCondition = c;
  document.querySelectorAll('.cond-btn').forEach(btn => {
    btn.classList.toggle('active', btn.textContent === c);
  });
}

function handleImageUpload(evt) {
  const file = evt.target.files[0];
  if (!file) return;
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    showToast('Choose a JPEG, PNG, WebP, or GIF image.', 'error');
    evt.target.value = '';
    return;
  }
  if (file.size > 5 * 1024 * 1024) { showToast('Image must be under 5MB.', 'error'); return; }
  const reader = new FileReader();
  reader.onload = e => {
    imageDataUrl = e.target.result;
    document.getElementById('img-preview').src = imageDataUrl;
    document.getElementById('img-preview').classList.remove('hidden');
    document.getElementById('img-placeholder').classList.add('hidden');
    document.getElementById('clear-img-btn').style.display = 'block';
  };
  reader.readAsDataURL(file);
}

function clearImage() {
  imageDataUrl = null;
  document.getElementById('img-preview').src = '';
  document.getElementById('img-preview').classList.add('hidden');
  document.getElementById('img-placeholder').classList.remove('hidden');
  document.getElementById('clear-img-btn').style.display = 'none';
  document.getElementById('img-input').value = '';
}

function updateValuePreview() {
  const cost  = parseFloat(document.getElementById('f-cost').value) || 0;
  const value = parseFloat(document.getElementById('f-value').value) || 0;
  const ch = calcChange(cost, value);
  const dirColor = ch.dir === 'up' ? 'var(--accent)' : ch.dir === 'down' ? 'var(--accent-pink)' : 'var(--text3)';
  const dirIcon  = ch.dir === 'up' ? '↑' : ch.dir === 'down' ? '↓' : '→';

  document.getElementById('prev-cost').textContent  = cost  ? fmtCurrency(cost)  : 'KSh —';
  document.getElementById('prev-value').textContent = value ? fmtCurrency(value) : 'KSh —';
  document.getElementById('prev-change').innerHTML  = cost && value
    ? `<span style="color:${dirColor}">${dirIcon} ${ch.pct}%</span>` : '—';
}

async function saveItem() {
  const name = document.getElementById('f-name').value.trim();
  const cost  = parseFloat(document.getElementById('f-cost').value);
  const value = parseFloat(document.getElementById('f-value').value);
  const date  = document.getElementById('f-date').value;
  const quantity = Number(document.getElementById('f-qty').value);

  if (!name) { showToast('Item name is required.', 'error'); return; }
  if (name.length > 200) { showToast('Item name must be 200 characters or fewer.', 'error'); return; }
  if (!date) { showToast('Purchase date is required.', 'error'); return; }
  if (!Number.isFinite(cost) || cost < 0) { showToast('Enter a non-negative purchase cost.', 'error'); return; }
  if (!Number.isFinite(value) || value < 0) { showToast('Enter a non-negative present value.', 'error'); return; }
  if (!Number.isInteger(quantity) || quantity < 0) { showToast('Quantity must be a whole number of zero or more.', 'error'); return; }

  const catSel    = document.getElementById('f-category').value;
  const catCustom = document.getElementById('f-category-custom').value.trim();
  const category  = catCustom || catSel || 'Other';

  const item = {
    id: editingId || generateId(),
    name,
    category,
    description: document.getElementById('f-desc').value.trim(),
    purchaseDate: date,
    purchaseCost: cost,
    presentValue: value,
    quantity,
    condition: selectedCondition,
    location: document.getElementById('f-location').value.trim(),
    tags: document.getElementById('f-tags').value.split(',').map(t => t.trim()).filter(Boolean),
    image: imageDataUrl,
    createdAt: editingId ? dbGet(editingId)?.createdAt : new Date().toISOString().split('T')[0]
  };

  let saved;
  if (editingId) {
    saved = await dbUpdate(editingId, item);
  } else {
    saved = await dbAdd(item);
  }
  if (!saved) {
    showToast('The item was not saved. Check local storage and retry.', 'error');
    return;
  }

  if (editingId) {
    showToast('Item updated successfully!');
  } else {
    showToast('Item added to inventory!');
  }

  setTimeout(() => { window.location.href = 'inventory.html'; }, 1000);
}
