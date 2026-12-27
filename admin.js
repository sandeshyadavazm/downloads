(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const DRAFT = 'admin-draft';
  const copy = (o) => JSON.parse(JSON.stringify(o));
  let data = copy(window.SITE_DATA);
  try { data = JSON.parse(localStorage.getItem(DRAFT)) || data; } catch (e) {}
  let editing = -1;
  const form = $('fileForm');
  const fields = ['id', 'title', 'description', 'category', 'format', 'size', 'thumbnail', 'url', 'key'];
  const save = () => { try { localStorage.setItem(DRAFT, JSON.stringify(data)); } catch (e) {} };
  const say = (id, text, type) => { $(id).textContent = text; $(id).className = 'status ' + (type || ''); };

  const channelInputs = { cName: 'name', cDesc: 'description', cUrl: 'url', cLogo: 'logo' };

  function fillSettings() {
    Object.entries(channelInputs).forEach(([id, k]) => { $(id).value = data.channel[k]; });
    $('cNews').value = data.announcement;
    $('cCats').value = data.categories.join(', ');
  }
  function renderCategories() {
    const current = form.elements.category.value;
    form.elements.category.replaceChildren(...data.categories.map((c) => new Option(c, c)));
    if (data.categories.includes(current)) form.elements.category.value = current;
  }
  function button(label, action) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.textContent = label;
    b.addEventListener('click', action);
    return b;
  }
  function renderList() {
    $('fileList').replaceChildren(...data.files.map((f, i) => {
      const row = document.createElement('div');
      row.className = 'row';
      const name = document.createElement('span');
      name.textContent = `${f.title} (${f.category})`;
      row.append(name,
        button('Edit', () => {
          editing = i;
          fields.forEach((k) => { form.elements[k].value = f[k] || ''; });
          $('formTitle').textContent = 'Edit file';
          form.scrollIntoView({ behavior: 'smooth' });
        }),
        button('Remove', () => {
          if (!confirm('Remove "' + f.title + '" from the list?')) return;
          data.files.splice(i, 1); editing = -1; form.reset();
          $('formTitle').textContent = 'Add a file';
          save(); renderList();
        }));
      return row;
    }));
  }

  Object.entries(channelInputs).forEach(([id, k]) =>
    $(id).addEventListener('input', () => { data.channel[k] = $(id).value; save(); }));
  $('cNews').addEventListener('input', () => { data.announcement = $('cNews').value; save(); });
  $('cCats').addEventListener('change', () => {
    data.categories = [...new Set($('cCats').value.split(',').map((s) => s.trim()).filter(Boolean))];
    save(); renderCategories();
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const item = {};
    fields.forEach((k) => { const v = form.elements[k].value.trim(); if (v) item[k] = v; });
    if (!item.url === !item.key) return say('msg', 'Fill in exactly one of Public URL or private key.', 'error');
    if (data.files.some((f, i) => f.id === item.id && i !== editing)) return say('msg', 'That ID is already used.', 'error');
    if (editing >= 0) data.files[editing] = item; else data.files.push(item);
    editing = -1; form.reset(); $('formTitle').textContent = 'Add a file';
    save(); renderList(); say('msg', 'Saved to draft. Export data.js to publish.', 'ok');
  });

  $('export').addEventListener('click', () => {
    const orphan = data.files.find((f) => !data.categories.includes(f.category));
    if (orphan) return say('msg', `"${orphan.title}" uses a removed category. Edit it first.`, 'error');
    const blob = new Blob(['window.SITE_DATA = ' + JSON.stringify(data, null, 2) + ';\n'], { type: 'text/javascript' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'data.js';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say('msg', 'data.js downloaded. Upload it into the js folder on GitHub.', 'ok');
  });
  $('reset').addEventListener('click', () => {
    if (!confirm('Discard all unpublished changes?')) return;
    try { localStorage.removeItem(DRAFT); } catch (e) {}
    data = copy(window.SITE_DATA); editing = -1; form.reset();
    fillSettings(); renderCategories(); renderList();
  });

  async function storage(method) {
    const base = window.SITE_CONFIG.apiBase;
    const key = $('upKey').value.trim();
    const file = $('upFile').files[0];
    if (!base) return say('upMsg', 'Set apiBase in js/config.js first.', 'error');
    if (!$('adminKey').value || !key) return say('upMsg', 'Enter the admin key and storage key.', 'error');
    if (method === 'PUT' && (!file || file.size > 25 * 1024 * 1024)) return say('upMsg', 'Choose a file of 25 MB or less.', 'error');
    if (method === 'DELETE' && !confirm('Permanently delete ' + key + '?')) return;
    say('upMsg', 'Working…');
    try {
      const res = await fetch(base + '/admin/file?key=' + encodeURIComponent(key), {
        method, headers: { Authorization: 'Bearer ' + $('adminKey').value },
        body: method === 'PUT' ? file : undefined
      });
      const body = await res.json();
      say('upMsg', body.message, res.ok ? 'ok' : 'error');
    } catch (e) { say('upMsg', 'Could not reach the Worker. Check apiBase and ALLOWED_ORIGIN.', 'error'); }
  }
  $('upload').addEventListener('click', () => storage('PUT'));
  $('remove').addEventListener('click', () => storage('DELETE'));
  $('upFile').addEventListener('change', () => {
    const f = $('upFile').files[0];
    if (f) $('upKey').value = f.name.replace(/[^A-Za-z0-9._-]/g, '-');
  });

  fillSettings(); renderCategories(); renderList();
})();
