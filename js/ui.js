/* =====================================================================
   PERPUSTAKAAN DIGITAL - ui.js
   Helper UI bersama: toast, modal, format, pagination, kartu buku.
   ===================================================================== */

const UI = {
  escape(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  },

  formatDate(value) {
    if (!value) return '-';
    const d = new Date(value.length === 10 ? value + 'T00:00:00' : value);
    if (isNaN(d)) return '-';
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  },

  formatDateTime(value) {
    if (!value) return '-';
    const d = new Date(value);
    return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  },

  todayISO(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  },

  initials(name) {
    return (name || '?').trim().split(/\s+/).slice(0, 2).map(s => s[0]).join('').toUpperCase();
  },

  debounce(fn, ms = 350) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  },

  /* Pesan error yang ramah */
  errorMessage(err) {
    if (!err) return 'Terjadi kesalahan.';
    const msg = err.message || String(err);
    if (/Failed to fetch|NetworkError/i.test(msg)) return 'Gagal terhubung ke server. Periksa koneksi internet Anda.';
    if (/Invalid login credentials/i.test(msg)) return 'Email atau password salah.';
    if (/Email not confirmed/i.test(msg)) return 'Email belum dikonfirmasi. Cek kotak masuk email Anda.';
    if (/User already registered/i.test(msg)) return 'Email sudah terdaftar.';
    if (/row-level security|permission denied/i.test(msg)) return 'Anda tidak memiliki izin untuk melakukan tindakan ini.';
    if (/duplicate key/i.test(msg)) return 'Data sudah ada (duplikat).';
    if (/violates foreign key/i.test(msg)) return 'Data masih terhubung dengan data lain sehingga tidak dapat diubah/dihapus.';
    return msg;
  },

  /* ---------- Toast ---------- */
  toast(message, type = 'info', duration = 3800) {
    let wrap = document.getElementById('toastWrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'toastWrap';
      wrap.className = 'toast-wrap';
      document.body.appendChild(wrap);
    }
    const icons = { success: '✅', error: '⚠️', warning: '🔔', info: '💬' };
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `<span>${icons[type] || icons.info}</span><span>${UI.escape(message)}</span>`;
    wrap.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 320);
    }, duration);
  },

  /* ---------- Modal ---------- */
  modal(html, { large = false, onMount } = {}) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `<div class="modal ${large ? 'lg' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(); });
    const onKey = e => { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } };
    document.addEventListener('keydown', onKey);
    overlay.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
    if (onMount) onMount(overlay, close);
    return { overlay, close };
  },

  confirm({ title = 'Konfirmasi', message = 'Apakah Anda yakin?', confirmText = 'Ya, lanjutkan', danger = false } = {}) {
    return new Promise(resolve => {
      const { close } = UI.modal(`
        <h3>${UI.escape(title)}</h3>
        <p class="muted">${UI.escape(message)}</p>
        <div class="modal-actions">
          <button class="btn btn-outline" data-close type="button">Batal</button>
          <button class="btn ${danger ? 'btn-danger' : ''}" id="confirmOk" type="button">${UI.escape(confirmText)}</button>
        </div>`, {
        onMount: (overlay, closeFn) => {
          overlay.querySelector('#confirmOk').addEventListener('click', () => { closeFn(); resolve(true); });
          overlay.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => resolve(false)));
          overlay.addEventListener('mousedown', e => { if (e.target === overlay) resolve(false); });
        }
      });
    });
  },

  /* Tombol dalam keadaan loading */
  async withLoading(btn, fn) {
    if (!btn) return fn();
    const original = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner sm"></span> Memproses...';
    try { return await fn(); }
    finally { btn.disabled = false; btn.innerHTML = original; }
  },

  hideLoader() {
    const l = document.getElementById('pageLoader');
    if (l) { l.classList.add('done'); setTimeout(() => l.remove(), 500); }
  },

  /* ---------- Pagination ---------- */
  renderPagination(container, { page, total, pageSize, onChange }) {
    const pages = Math.max(1, Math.ceil(total / pageSize));
    if (pages <= 1) { container.innerHTML = ''; return; }
    const items = [];
    const add = (label, p, { active = false, disabled = false } = {}) =>
      items.push(`<button type="button" data-p="${p}" class="${active ? 'active' : ''}" ${disabled ? 'disabled' : ''}>${label}</button>`);
    add('‹', page - 1, { disabled: page === 1 });
    const start = Math.max(1, page - 2);
    const end = Math.min(pages, page + 2);
    if (start > 1) { add('1', 1); if (start > 2) items.push('<button disabled>…</button>'); }
    for (let i = start; i <= end; i++) add(String(i), i, { active: i === page });
    if (end < pages) { if (end < pages - 1) items.push('<button disabled>…</button>'); add(String(pages), pages); }
    add('›', page + 1, { disabled: page === pages });
    container.innerHTML = items.join('');
    container.querySelectorAll('button[data-p]').forEach(b =>
      b.addEventListener('click', () => onChange(Number(b.dataset.p))));
  },

  skeletonCards(n = 8) {
    return Array.from({ length: n }, () => '<div class="skeleton skeleton-card"></div>').join('');
  },

  emptyState(icon, title, text) {
    return `<div class="empty-state"><span class="big">${icon}</span><h3>${UI.escape(title)}</h3><p>${UI.escape(text)}</p></div>`;
  },

  /* ---------- Status ---------- */
  loanStatusBadge(loan) {
    const overdue = loan.status === 'approved' && loan.due_date && loan.due_date < UI.todayISO();
    if (overdue) return '<span class="badge danger">Terlambat</span>';
    const map = {
      pending:  ['warning', 'Menunggu'],
      approved: ['info', 'Dipinjam'],
      rejected: ['danger', 'Ditolak'],
      returned: ['success', 'Dikembalikan']
    };
    const [cls, label] = map[loan.status] || ['gray', loan.status];
    return `<span class="badge ${cls}">${label}</span>`;
  },

  daysLate(loan) {
    if (loan.status !== 'approved' || !loan.due_date) return 0;
    const diff = Math.floor((new Date(UI.todayISO() + 'T00:00:00') - new Date(loan.due_date + 'T00:00:00')) / 86400000);
    return diff > 0 ? diff : 0;
  },

  /* ---------- Kartu buku (dipakai beranda & katalog) ---------- */
  bookCard(book) {
    const cat = book.categories?.name;
    const available = book.stock > 0;
    const cover = book.cover_url
      ? `<img src="${UI.escape(book.cover_url)}" alt="Cover ${UI.escape(book.title)}" loading="lazy">`
      : '<div class="cover-fallback">📖</div>';
    return `
      <article class="book-card">
        <a class="book-cover" href="detail-buku.html?id=${book.id}" aria-label="Detail ${UI.escape(book.title)}">
          ${cover}
          <span class="badge ${available ? 'success' : 'danger'}">${available ? `Tersedia (${book.stock})` : 'Habis'}</span>
          ${book.pdf_path ? '<span class="badge info right">PDF</span>' : ''}
        </a>
        <div class="book-body">
          <h3>${UI.escape(book.title)}</h3>
          <span class="author">${UI.escape(book.author)}</span>
          <div class="meta">
            ${cat ? `<span class="badge">${UI.escape(cat)}</span>` : ''}
            ${book.publication_year ? `<span>${book.publication_year}</span>` : ''}
          </div>
          ${book.description ? `<p class="desc">${UI.escape(book.description)}</p>` : ''}
          <div class="book-actions">
            <a class="btn btn-sm" href="detail-buku.html?id=${book.id}">Detail</a>
            ${book.pdf_path ? `<a class="btn btn-sm btn-outline" href="detail-buku.html?id=${book.id}#baca">📖 Baca</a>` : ''}
          </div>
        </div>
      </article>`;
  },

  /* Ambil path storage dari public URL */
  storagePathFromUrl(url, bucket) {
    if (!url) return null;
    const marker = `/${bucket}/`;
    const i = url.indexOf(marker);
    return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length).split('?')[0]);
  },

  safeFileName(name) {
    const dot = name.lastIndexOf('.');
    const ext = dot > -1 ? name.slice(dot).toLowerCase().replace(/[^a-z0-9.]/g, '') : '';
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
  }
};

/* Menu mobile navbar publik */
document.addEventListener('DOMContentLoaded', () => {
  const toggle = document.getElementById('navToggle');
  const links = document.getElementById('navLinks');
  if (toggle && links) {
    toggle.addEventListener('click', () => links.classList.toggle('open'));
    links.querySelectorAll('a').forEach(a => a.addEventListener('click', () => links.classList.remove('open')));
  }
});
