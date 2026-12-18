/* =====================================================================
   PERPUSTAKAAN DIGITAL - admin.js (dashboard admin)
   Semua hak akses divalidasi ulang di database (RLS + fungsi RPC).
   ===================================================================== */

const Admin = {
  profile: null,
  section: 'dashboard',
  categories: [],
  booksCache: new Map(),
  pages: { books: 1, members: 1, loans: 1, returns: 1 },
  reportRows: []
};

const SECTION_TITLES = {
  'dashboard': 'Dashboard',
  'books': 'Kelola Buku',
  'book-form': 'Tambah Buku',
  'categories': 'Kategori',
  'members': 'Data Anggota',
  'loans': 'Peminjaman',
  'returns': 'Pengembalian',
  'reports': 'Laporan',
  'settings': 'Pengaturan'
};

const $ = id => document.getElementById(id);
const cleanSearch = v => v.replace(/[,()*%\\:"]/g, ' ').replace(/\s+/g, ' ').trim();

function thumbCell(book) {
  return book?.cover_url
    ? `<img src="${UI.escape(book.cover_url)}" alt="" loading="lazy">`
    : '<div class="thumb-fb">📖</div>';
}

/* =====================================================================
   Navigasi section
   ===================================================================== */
function showSection(name, { keepForm = false } = {}) {
  Admin.section = name;
  Object.keys(SECTION_TITLES).forEach(s => $('sec-' + s).classList.toggle('hidden', s !== name));
  document.querySelectorAll('.side-link[data-section]').forEach(b =>
    b.classList.toggle('active', b.dataset.section === name ||
      (name === 'book-form' && b.dataset.section === 'book-form')));
  $('sectionTitle').textContent = name === 'book-form' && $('bookId').value ? 'Edit Buku' : SECTION_TITLES[name];
  $('sidebar').classList.remove('open');
  $('sideBackdrop').classList.remove('show');
  window.scrollTo({ top: 0 });

  const loaders = {
    'dashboard': loadDashboard,
    'books': loadBooks,
    'book-form': () => { if (!keepForm) resetBookForm(); },
    'categories': loadCategories,
    'members': loadMembers,
    'loans': loadLoans,
    'returns': loadReturns,
    'reports': () => runReport(),
    'settings': () => {}
  };
  loaders[name]?.();
}

async function refreshPendingCount() {
  const { count } = await db.from('loans').select('id', { count: 'exact', head: true }).eq('status', 'pending');
  const el = $('pendingCount');
  el.textContent = count || 0;
  el.classList.toggle('hidden', !count);
}

async function loadCategoryOptions() {
  const { data, error } = await db.from('categories').select('id, name, description').order('name');
  if (error) return UI.toast(UI.errorMessage(error), 'error');
  Admin.categories = data || [];
  const sel = $('bCategory');
  const current = sel.value;
  sel.innerHTML = '<option value="">— Tanpa kategori —</option>' +
    Admin.categories.map(c => `<option value="${c.id}">${UI.escape(c.name)}</option>`).join('');
  sel.value = current;
}

/* =====================================================================
   DASHBOARD
   ===================================================================== */
async function loadDashboard() {
  const [stats, logs] = await Promise.all([
    db.rpc('get_admin_stats'),
    db.from('activity_logs').select('id, activity, created_at').order('created_at', { ascending: false }).limit(12)
  ]);

  if (stats.error) {
    UI.toast(UI.errorMessage(stats.error), 'error');
  } else {
    const s = stats.data;
    $('dBooks').textContent = s.total_books;
    $('dMembers').textContent = s.total_members;
    $('dLoans').textContent = s.total_loans;
    $('dAvailable').textContent = s.available_books;
    $('dBorrowed').textContent = s.borrowed_now;
    $('dPending').textContent = s.pending_requests;

    const max = Math.max(1, ...s.monthly.map(m => m.total));
    $('chartBars').innerHTML = s.monthly.map(m => `
      <div class="bar-col">
        <span class="bar-val">${m.total}</span>
        <div class="bar" style="height:${Math.round((m.total / max) * 85)}%" title="${UI.escape(m.label)}: ${m.total} peminjaman"></div>
      </div>`).join('');
    $('chartLabels').innerHTML = s.monthly.map(m => `<span>${UI.escape(m.label)}</span>`).join('');
  }

  const list = $('activityList');
  if (logs.error) {
    list.innerHTML = `<li>${UI.escape(UI.errorMessage(logs.error))}</li>`;
  } else if (!logs.data.length) {
    list.innerHTML = '<li>Belum ada aktivitas.</li>';
  } else {
    list.innerHTML = logs.data.map(l =>
      `<li>${UI.escape(l.activity)}<small>${UI.formatDateTime(l.created_at)}</small></li>`).join('');
  }
  refreshPendingCount();
}

/* =====================================================================
   KELOLA BUKU
   ===================================================================== */
async function loadBooks() {
  const body = $('booksBody');
  body.innerHTML = '<tr><td colspan="6"><div class="skeleton skeleton-line" style="height:40px"></div></td></tr>';
  const page = Admin.pages.books;
  const from = (page - 1) * PAGE_SIZE_TABLE;

  let q = db.from('books').select('*, categories(name)', { count: 'exact' }).order('created_at', { ascending: false });
  const term = cleanSearch($('bookSearch').value);
  if (term) q = q.or(`title.ilike.%${term}%,author.ilike.%${term}%`);

  const { data, count, error } = await q.range(from, from + PAGE_SIZE_TABLE - 1);
  if (error) {
    body.innerHTML = `<tr><td colspan="6">${UI.emptyState('⚠️', 'Gagal memuat', UI.errorMessage(error))}</td></tr>`;
    return;
  }

  Admin.booksCache.clear();
  data.forEach(b => Admin.booksCache.set(b.id, b));

  body.innerHTML = data.length ? data.map(b => `
    <tr>
      <td data-label="Buku"><div class="cell-book">${thumbCell(b)}<div><b>${UI.escape(b.title)}</b><br><small class="muted">${UI.escape(b.author)}</small></div></div></td>
      <td data-label="Kategori">${UI.escape(b.categories?.name || '-')}</td>
      <td data-label="Stok">${b.stock}</td>
      <td data-label="Status"><span class="badge ${b.is_active ? 'success' : 'gray'}">${b.is_active ? 'Aktif' : 'Nonaktif'}</span></td>
      <td data-label="File">${b.pdf_path ? '<span class="badge info">PDF</span>' : '<span class="muted">-</span>'}</td>
      <td data-label="Aksi" class="nolabel"><div class="row-actions">
        <button class="btn btn-sm btn-soft" data-act="edit" data-id="${b.id}" type="button">Edit</button>
        <button class="btn btn-sm btn-outline" data-act="toggle" data-id="${b.id}" type="button">${b.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button>
        <button class="btn btn-sm btn-danger" data-act="delete" data-id="${b.id}" type="button">Hapus</button>
      </div></td>
    </tr>`).join('')
    : `<tr><td colspan="6">${UI.emptyState('📭', term ? 'Buku tidak ditemukan' : 'Belum ada buku', term ? 'Coba kata kunci lain.' : 'Klik "Tambah Buku" untuk mulai mengisi koleksi.')}</td></tr>`;

  UI.renderPagination($('booksPager'), {
    page, total: count || 0, pageSize: PAGE_SIZE_TABLE,
    onChange: p => { Admin.pages.books = p; loadBooks(); }
  });
}

async function toggleBook(id) {
  const book = Admin.booksCache.get(id);
  if (!book) return;
  const { error } = await db.from('books').update({ is_active: !book.is_active }).eq('id', id);
  if (error) return UI.toast(UI.errorMessage(error), 'error');
  UI.toast(`Buku ${book.is_active ? 'dinonaktifkan' : 'diaktifkan'}.`, 'success');
  loadBooks();
}

async function deleteBook(id) {
  const book = Admin.booksCache.get(id);
  if (!book) return;

  const { count } = await db.from('loans').select('id', { count: 'exact', head: true })
    .eq('book_id', id).in('status', ['pending', 'approved']);
  if (count > 0) {
    return UI.toast('Buku masih memiliki pengajuan/peminjaman aktif. Selesaikan dulu atau nonaktifkan buku.', 'warning', 5500);
  }

  const ok = await UI.confirm({
    title: 'Hapus buku?',
    message: `"${book.title}" beserta riwayat peminjamannya akan dihapus permanen. Gunakan "Nonaktifkan" jika hanya ingin menyembunyikan.`,
    confirmText: 'Ya, hapus', danger: true
  });
  if (!ok) return;

  const { error } = await db.from('books').delete().eq('id', id);
  if (error) return UI.toast(UI.errorMessage(error), 'error');

  const coverPath = UI.storagePathFromUrl(book.cover_url, BUCKET_COVERS);
  if (coverPath) await db.storage.from(BUCKET_COVERS).remove([coverPath]);
  if (book.pdf_path) await db.storage.from(BUCKET_FILES).remove([book.pdf_path]);

  UI.toast('Buku dihapus.', 'success');
  loadBooks();
}

/* ---------- Form tambah / edit buku ---------- */
function resetBookForm() {
  $('bookForm').reset();
  $('bookId').value = '';
  $('bookFormTitle').textContent = 'Tambah Buku';
  $('sectionTitle').textContent = 'Tambah Buku';
  $('bStock').value = 1;
  $('bActive').value = 'true';
  $('coverPreview').classList.add('hidden');
  $('pdfHint').textContent = 'PDF, maks. 50 MB. Disimpan privat.';
  $('bookSubmit').textContent = 'Simpan Buku';
}

function editBook(id) {
  const b = Admin.booksCache.get(id);
  if (!b) return;
  showSection('book-form', { keepForm: true });
  $('bookForm').reset();
  $('bookId').value = b.id;
  $('bookFormTitle').textContent = 'Edit Buku';
  $('sectionTitle').textContent = 'Edit Buku';
  $('bookSubmit').textContent = 'Simpan Perubahan';
  $('bTitle').value = b.title;
  $('bAuthor').value = b.author;
  $('bPublisher').value = b.publisher || '';
  $('bYear').value = b.publication_year || '';
  $('bIsbn').value = b.isbn || '';
  $('bCategory').value = b.category_id || '';
  $('bStock').value = b.stock;
  $('bActive').value = String(b.is_active);
  $('bDesc').value = b.description || '';
  const prev = $('coverPreview');
  if (b.cover_url) { prev.src = b.cover_url; prev.classList.remove('hidden'); } else prev.classList.add('hidden');
  $('pdfHint').textContent = b.pdf_path
    ? 'File PDF sudah ada. Pilih file baru untuk menggantinya.'
    : 'PDF, maks. 50 MB. Disimpan privat.';
}

async function submitBookForm(e) {
  e.preventDefault();
  const id = $('bookId').value;
  const title = $('bTitle').value.trim();
  const author = $('bAuthor').value.trim();
  const year = $('bYear').value ? parseInt($('bYear').value, 10) : null;
  const stock = parseInt($('bStock').value, 10);
  const coverFile = $('bCover').files[0];
  const pdfFile = $('bPdf').files[0];

  if (!title) return UI.toast('Judul wajib diisi.', 'warning');
  if (!author) return UI.toast('Penulis wajib diisi.', 'warning');
  if (year !== null && (year < 1000 || year > 2100)) return UI.toast('Tahun terbit tidak valid.', 'warning');
  if (!Number.isInteger(stock) || stock < 0) return UI.toast('Stok harus berupa angka 0 atau lebih.', 'warning');
  if (coverFile) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(coverFile.type)) return UI.toast('Cover harus JPG, PNG, atau WebP.', 'warning');
    if (coverFile.size > 5 * 1024 * 1024) return UI.toast('Ukuran cover maksimal 5 MB.', 'warning');
  }
  if (pdfFile) {
    if (pdfFile.type !== 'application/pdf') return UI.toast('File buku harus berformat PDF.', 'warning');
    if (pdfFile.size > 50 * 1024 * 1024) return UI.toast('Ukuran PDF maksimal 50 MB.', 'warning');
  }

  await UI.withLoading($('bookSubmit'), async () => {
    const old = id ? Admin.booksCache.get(id) : null;
    const uploaded = { cover: null, pdf: null };

    try {
      const payload = {
        title, author,
        publisher: $('bPublisher').value.trim() || null,
        publication_year: year,
        isbn: $('bIsbn').value.trim() || null,
        description: $('bDesc').value.trim() || null,
        category_id: $('bCategory').value || null,
        stock,
        is_active: $('bActive').value === 'true'
      };

      if (coverFile) {
        const path = UI.safeFileName(coverFile.name);
        const { error } = await db.storage.from(BUCKET_COVERS).upload(path, coverFile, { contentType: coverFile.type });
        if (error) throw error;
        uploaded.cover = path;
        payload.cover_url = db.storage.from(BUCKET_COVERS).getPublicUrl(path).data.publicUrl;
      }
      if (pdfFile) {
        const path = UI.safeFileName(pdfFile.name);
        const { error } = await db.storage.from(BUCKET_FILES).upload(path, pdfFile, { contentType: 'application/pdf' });
        if (error) throw error;
        uploaded.pdf = path;
        payload.pdf_path = path;
      }

      const { error: dbErr } = id
        ? await db.from('books').update(payload).eq('id', id)
        : await db.from('books').insert(payload);
      if (dbErr) throw dbErr;

      // Hapus file lama yang sudah diganti
      if (old) {
        if (uploaded.cover) {
          const oldCover = UI.storagePathFromUrl(old.cover_url, BUCKET_COVERS);
          if (oldCover) db.storage.from(BUCKET_COVERS).remove([oldCover]);
        }
        if (uploaded.pdf && old.pdf_path) db.storage.from(BUCKET_FILES).remove([old.pdf_path]);
      }

      UI.toast(id ? 'Buku berhasil diperbarui.' : 'Buku berhasil ditambahkan.', 'success');
      resetBookForm();
      showSection('books');
    } catch (err) {
      // Bersihkan file yang terlanjur terunggah jika penyimpanan gagal
      if (uploaded.cover) db.storage.from(BUCKET_COVERS).remove([uploaded.cover]);
      if (uploaded.pdf) db.storage.from(BUCKET_FILES).remove([uploaded.pdf]);
      UI.toast('Gagal menyimpan buku: ' + UI.errorMessage(err), 'error', 5500);
    }
  });
}

/* =====================================================================
   KATEGORI
   ===================================================================== */
async function loadCategories() {
  const body = $('categoriesBody');
  const { data, error } = await db.from('categories').select('id, name, description, books(count)').order('name');
  if (error) {
    body.innerHTML = `<tr><td colspan="4">${UI.emptyState('⚠️', 'Gagal memuat', UI.errorMessage(error))}</td></tr>`;
    return;
  }
  Admin.categories = data;
  body.innerHTML = data.length ? data.map(c => `
    <tr>
      <td data-label="Nama"><b>${UI.escape(c.name)}</b></td>
      <td data-label="Deskripsi">${UI.escape(c.description || '-')}</td>
      <td data-label="Jumlah Buku">${c.books?.[0]?.count ?? 0}</td>
      <td data-label="Aksi" class="nolabel"><div class="row-actions">
        <button class="btn btn-sm btn-soft" data-act="edit" data-id="${c.id}" type="button">Edit</button>
        <button class="btn btn-sm btn-danger" data-act="delete" data-id="${c.id}" type="button">Hapus</button>
      </div></td>
    </tr>`).join('')
    : `<tr><td colspan="4">${UI.emptyState('🏷️', 'Belum ada kategori', 'Klik "Tambah Kategori" untuk membuat kategori pertama.')}</td></tr>`;
  loadCategoryOptions();
}

function categoryModal(cat) {
  UI.modal(`
    <h3>${cat ? 'Edit Kategori' : 'Tambah Kategori'}</h3>
    <form id="catForm" novalidate>
      <div class="field"><label for="catName">Nama *</label><input class="input" id="catName" maxlength="80" value="${UI.escape(cat?.name || '')}" required></div>
      <div class="field"><label for="catDesc">Deskripsi</label><textarea class="input" id="catDesc" rows="3" maxlength="300">${UI.escape(cat?.description || '')}</textarea></div>
      <div class="modal-actions">
        <button class="btn btn-outline" type="button" data-close>Batal</button>
        <button class="btn" type="submit">Simpan</button>
      </div>
    </form>`, {
    onMount: (overlay, close) => {
      overlay.querySelector('#catName').focus();
      overlay.querySelector('#catForm').addEventListener('submit', async e => {
        e.preventDefault();
        const name = overlay.querySelector('#catName').value.trim();
        const description = overlay.querySelector('#catDesc').value.trim() || null;
        if (!name) return UI.toast('Nama kategori wajib diisi.', 'warning');
        await UI.withLoading(e.target.querySelector('button[type=submit]'), async () => {
          const { error } = cat
            ? await db.from('categories').update({ name, description }).eq('id', cat.id)
            : await db.from('categories').insert({ name, description });
          if (error) return UI.toast(UI.errorMessage(error), 'error');
          UI.toast('Kategori disimpan.', 'success');
          close();
          loadCategories();
        });
      });
    }
  });
}

async function deleteCategory(id) {
  const cat = Admin.categories.find(c => c.id === id);
  if (!cat) return;
  const used = cat.books?.[0]?.count ?? 0;
  const ok = await UI.confirm({
    title: 'Hapus kategori?',
    message: used
      ? `Kategori "${cat.name}" dipakai ${used} buku. Buku tersebut tidak akan dihapus, hanya menjadi tanpa kategori.`
      : `Kategori "${cat.name}" akan dihapus.`,
    confirmText: 'Ya, hapus', danger: true
  });
  if (!ok) return;
  const { error } = await db.from('categories').delete().eq('id', id);
  if (error) return UI.toast(UI.errorMessage(error), 'error');
  UI.toast('Kategori dihapus.', 'success');
  loadCategories();
}

/* =====================================================================
   ANGGOTA
   ===================================================================== */
async function loadMembers() {
  const body = $('membersBody');
  const page = Admin.pages.members;
  const from = (page - 1) * PAGE_SIZE_TABLE;

  let q = db.from('profiles').select('*', { count: 'exact' }).eq('role', 'member').order('created_at', { ascending: false });
  const term = cleanSearch($('memberSearch').value);
  if (term) q = q.or(`full_name.ilike.%${term}%,email.ilike.%${term}%`);

  const { data, count, error } = await q.range(from, from + PAGE_SIZE_TABLE - 1);
  if (error) {
    body.innerHTML = `<tr><td colspan="5">${UI.emptyState('⚠️', 'Gagal memuat', UI.errorMessage(error))}</td></tr>`;
    return;
  }

  body.innerHTML = data.length ? data.map(m => `
    <tr>
      <td data-label="Anggota"><div class="cell-book">
        <span class="avatar" style="width:40px;height:40px">${m.avatar_url ? `<img src="${UI.escape(m.avatar_url)}" alt="" style="width:100%;height:100%;object-fit:cover">` : UI.escape(UI.initials(m.full_name))}</span>
        <b>${UI.escape(m.full_name)}</b></div></td>
      <td data-label="Email">${UI.escape(m.email || '-')}</td>
      <td data-label="Terdaftar">${UI.formatDate(m.created_at)}</td>
      <td data-label="Status"><span class="badge ${m.is_active ? 'success' : 'danger'}">${m.is_active ? 'Aktif' : 'Nonaktif'}</span></td>
      <td data-label="Aksi" class="nolabel"><div class="row-actions">
        <button class="btn btn-sm btn-soft" data-act="detail" data-id="${m.id}" type="button">Detail</button>
        <button class="btn btn-sm ${m.is_active ? 'btn-danger' : 'btn-success'}" data-act="active" data-id="${m.id}" data-active="${m.is_active}" data-name="${UI.escape(m.full_name)}" type="button">${m.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button>
      </div></td>
    </tr>`).join('')
    : `<tr><td colspan="5">${UI.emptyState('👥', 'Belum ada anggota', 'Anggota akan tampil di sini setelah mendaftar.')}</td></tr>`;

  UI.renderPagination($('membersPager'), {
    page, total: count || 0, pageSize: PAGE_SIZE_TABLE,
    onChange: p => { Admin.pages.members = p; loadMembers(); }
  });
}

async function memberDetail(id) {
  const [{ data: m, error }, { data: loans }] = await Promise.all([
    db.from('profiles').select('*').eq('id', id).single(),
    db.from('loans').select('*, books(title)').eq('user_id', id).order('created_at', { ascending: false }).limit(50)
  ]);
  if (error) return UI.toast(UI.errorMessage(error), 'error');

  UI.modal(`
    <div class="member-head">
      <span class="avatar">${m.avatar_url ? `<img src="${UI.escape(m.avatar_url)}" alt="" style="width:100%;height:100%;object-fit:cover">` : UI.escape(UI.initials(m.full_name))}</span>
      <div><h3 style="margin:0">${UI.escape(m.full_name)}</h3><span class="muted">${UI.escape(m.email || '')}</span><br>
      <small class="muted">Terdaftar ${UI.formatDate(m.created_at)} • ${m.is_active ? 'Aktif' : 'Nonaktif'}</small></div>
    </div>
    <h4 style="color:var(--pink-700);margin-bottom:8px">Riwayat Peminjaman</h4>
    <div class="table-wrap">
      <table class="data stack"><thead><tr><th>Buku</th><th>Pinjam</th><th>Jatuh Tempo</th><th>Kembali</th><th>Status</th></tr></thead>
      <tbody>${(loans || []).length ? loans.map(l => `
        <tr><td data-label="Buku">${UI.escape(l.books?.title || 'Buku dihapus')}</td>
        <td data-label="Pinjam">${UI.formatDate(l.loan_date)}</td><td data-label="Jatuh Tempo">${UI.formatDate(l.due_date)}</td>
        <td data-label="Kembali">${UI.formatDate(l.return_date)}</td><td data-label="Status">${UI.loanStatusBadge(l)}</td></tr>`).join('')
        : '<tr><td colspan="5" class="muted">Belum ada riwayat.</td></tr>'}</tbody></table>
    </div>
    <div class="modal-actions"><button class="btn" data-close type="button">Tutup</button></div>`, { large: true });
}

async function setMemberActive(btn) {
  const makeActive = btn.dataset.active !== 'true';
  const ok = await UI.confirm({
    title: makeActive ? 'Aktifkan akun?' : 'Nonaktifkan akun?',
    message: makeActive
      ? `Akun ${btn.dataset.name} akan dapat login dan meminjam buku kembali.`
      : `Akun ${btn.dataset.name} tidak akan dapat login atau mengajukan peminjaman.`,
    confirmText: makeActive ? 'Ya, aktifkan' : 'Ya, nonaktifkan', danger: !makeActive
  });
  if (!ok) return;
  const { error } = await db.rpc('set_member_active', { p_user_id: btn.dataset.id, p_active: makeActive });
  if (error) return UI.toast(UI.errorMessage(error), 'error');
  UI.toast('Status akun diperbarui.', 'success');
  loadMembers();
}

/* =====================================================================
   PEMINJAMAN
   ===================================================================== */
const LOAN_SELECT = '*, books(id, title, cover_url), profiles(full_name, email)';

function loanRowCommon(l) {
  return {
    book: `<div class="cell-book">${thumbCell(l.books)}<b>${UI.escape(l.books?.title || 'Buku dihapus')}</b></div>`,
    member: `${UI.escape(l.profiles?.full_name || '-')}<br><small class="muted">${UI.escape(l.profiles?.email || '')}</small>`
  };
}

async function loadLoans() {
  const body = $('loansBody');
  const page = Admin.pages.loans;
  const from = (page - 1) * PAGE_SIZE_TABLE;
  const status = $('loanStatusFilter').value;

  let q = db.from('loans').select(LOAN_SELECT, { count: 'exact' }).order('created_at', { ascending: false });
  if (status) q = q.eq('status', status);

  const { data, count, error } = await q.range(from, from + PAGE_SIZE_TABLE - 1);
  if (error) {
    body.innerHTML = `<tr><td colspan="7">${UI.emptyState('⚠️', 'Gagal memuat', UI.errorMessage(error))}</td></tr>`;
    return;
  }

  body.innerHTML = data.length ? data.map(l => {
    const c = loanRowCommon(l);
    let actions = '<span class="muted">-</span>';
    if (l.status === 'pending') {
      actions = `<button class="btn btn-sm btn-success" data-act="approve" data-id="${l.id}" type="button">Setujui</button>
                 <button class="btn btn-sm btn-danger" data-act="reject" data-id="${l.id}" type="button">Tolak</button>`;
    } else if (l.status === 'approved') {
      actions = `<button class="btn btn-sm btn-soft" data-act="dates" data-id="${l.id}" data-loan="${l.loan_date}" data-due="${l.due_date}" type="button">Atur tanggal</button>
                 <button class="btn btn-sm" data-act="return" data-id="${l.id}" type="button">Kembalikan</button>`;
    }
    return `<tr>
      <td data-label="Buku">${c.book}</td><td data-label="Anggota">${c.member}</td>
      <td data-label="Diajukan">${UI.formatDate(l.created_at)}</td>
      <td data-label="Pinjam">${UI.formatDate(l.loan_date)}</td>
      <td data-label="Jatuh Tempo">${UI.formatDate(l.due_date)}</td>
      <td data-label="Status">${UI.loanStatusBadge(l)}</td>
      <td data-label="Aksi" class="nolabel"><div class="row-actions">${actions}</div></td></tr>`;
  }).join('')
    : `<tr><td colspan="7">${UI.emptyState('📭', 'Tidak ada data', 'Belum ada data peminjaman untuk filter ini.')}</td></tr>`;

  UI.renderPagination($('loansPager'), {
    page, total: count || 0, pageSize: PAGE_SIZE_TABLE,
    onChange: p => { Admin.pages.loans = p; loadLoans(); }
  });
  refreshPendingCount();
}

function approveModal(id) {
  UI.modal(`
    <h3>Setujui Peminjaman</h3>
    <p class="muted" style="margin-bottom:12px">Stok buku akan berkurang 1 secara otomatis.</p>
    <form id="approveForm">
      <div class="form-grid">
        <div class="field"><label for="apLoan">Tanggal peminjaman</label><input class="input" type="date" id="apLoan" value="${UI.todayISO()}" required></div>
        <div class="field"><label for="apDue">Jatuh tempo</label><input class="input" type="date" id="apDue" value="${UI.todayISO(7)}" required></div>
      </div>
      <div class="modal-actions">
        <button class="btn btn-outline" type="button" data-close>Batal</button>
        <button class="btn btn-success" type="submit">Setujui</button>
      </div>
    </form>`, {
    onMount: (overlay, close) => {
      overlay.querySelector('#approveForm').addEventListener('submit', async e => {
        e.preventDefault();
        const loanDate = overlay.querySelector('#apLoan').value;
        const dueDate = overlay.querySelector('#apDue').value;
        if (!loanDate || !dueDate) return UI.toast('Tanggal wajib diisi.', 'warning');
        if (dueDate < loanDate) return UI.toast('Jatuh tempo tidak boleh sebelum tanggal peminjaman.', 'warning');
        await UI.withLoading(e.target.querySelector('button[type=submit]'), async () => {
          const { error } = await db.rpc('approve_loan', { p_loan_id: id, p_loan_date: loanDate, p_due_date: dueDate });
          if (error) return UI.toast(UI.errorMessage(error), 'error', 5500);
          UI.toast('Peminjaman disetujui.', 'success');
          close();
          reloadLoanViews();
        });
      });
    }
  });
}

function datesModal(id, loanDate, dueDate) {
  UI.modal(`
    <h3>Atur Tanggal Peminjaman</h3>
    <form id="datesForm">
      <div class="form-grid">
        <div class="field"><label for="dtLoan">Tanggal peminjaman</label><input class="input" type="date" id="dtLoan" value="${UI.escape(loanDate)}" required></div>
        <div class="field"><label for="dtDue">Jatuh tempo</label><input class="input" type="date" id="dtDue" value="${UI.escape(dueDate)}" required></div>
      </div>
      <div class="modal-actions">
        <button class="btn btn-outline" type="button" data-close>Batal</button>
        <button class="btn" type="submit">Simpan</button>
      </div>
    </form>`, {
    onMount: (overlay, close) => {
      overlay.querySelector('#datesForm').addEventListener('submit', async e => {
        e.preventDefault();
        const l = overlay.querySelector('#dtLoan').value;
        const d = overlay.querySelector('#dtDue').value;
        if (!l || !d) return UI.toast('Tanggal wajib diisi.', 'warning');
        if (d < l) return UI.toast('Jatuh tempo tidak boleh sebelum tanggal peminjaman.', 'warning');
        await UI.withLoading(e.target.querySelector('button[type=submit]'), async () => {
          const { error } = await db.rpc('update_loan_dates', { p_loan_id: id, p_loan_date: l, p_due_date: d });
          if (error) return UI.toast(UI.errorMessage(error), 'error');
          UI.toast('Tanggal diperbarui.', 'success');
          close();
          reloadLoanViews();
        });
      });
    }
  });
}

async function rejectLoan(id) {
  const ok = await UI.confirm({ title: 'Tolak pengajuan?', message: 'Pengajuan peminjaman ini akan ditolak.', confirmText: 'Ya, tolak', danger: true });
  if (!ok) return;
  const { error } = await db.rpc('reject_loan', { p_loan_id: id });
  if (error) return UI.toast(UI.errorMessage(error), 'error');
  UI.toast('Pengajuan ditolak.', 'success');
  reloadLoanViews();
}

async function returnLoan(id) {
  const ok = await UI.confirm({ title: 'Proses pengembalian?', message: 'Buku akan ditandai dikembalikan dan stok bertambah 1.', confirmText: 'Ya, proses' });
  if (!ok) return;
  const { error } = await db.rpc('return_loan', { p_loan_id: id });
  if (error) return UI.toast(UI.errorMessage(error), 'error');
  UI.toast('Pengembalian diproses.', 'success');
  reloadLoanViews();
}

function reloadLoanViews() {
  if (Admin.section === 'loans') loadLoans();
  if (Admin.section === 'returns') loadReturns();
  refreshPendingCount();
}

/* =====================================================================
   PENGEMBALIAN
   ===================================================================== */
async function loadReturns() {
  const body = $('returnsBody');
  const page = Admin.pages.returns;
  const from = (page - 1) * PAGE_SIZE_TABLE;

  let q = db.from('loans').select(LOAN_SELECT, { count: 'exact' }).eq('status', 'approved').order('due_date', { ascending: true });
  if ($('onlyOverdue').checked) q = q.lt('due_date', UI.todayISO());

  const { data, count, error } = await q.range(from, from + PAGE_SIZE_TABLE - 1);
  if (error) {
    body.innerHTML = `<tr><td colspan="6">${UI.emptyState('⚠️', 'Gagal memuat', UI.errorMessage(error))}</td></tr>`;
    return;
  }

  body.innerHTML = data.length ? data.map(l => {
    const c = loanRowCommon(l);
    const late = UI.daysLate(l);
    const remain = Math.ceil((new Date(l.due_date + 'T00:00:00') - new Date(UI.todayISO() + 'T00:00:00')) / 86400000);
    const note = late ? `<span class="badge danger">Terlambat ${late} hari</span>`
      : `<span class="badge success">${remain === 0 ? 'Jatuh tempo hari ini' : `Sisa ${remain} hari`}</span>`;
    return `<tr>
      <td data-label="Buku">${c.book}</td><td data-label="Anggota">${c.member}</td>
      <td data-label="Pinjam">${UI.formatDate(l.loan_date)}</td><td data-label="Jatuh Tempo">${UI.formatDate(l.due_date)}</td>
      <td data-label="Keterangan">${note}</td>
      <td data-label="Aksi" class="nolabel"><div class="row-actions"><button class="btn btn-sm" data-act="return" data-id="${l.id}" type="button">Proses Pengembalian</button></div></td></tr>`;
  }).join('')
    : `<tr><td colspan="6">${UI.emptyState('✅', 'Tidak ada buku yang sedang dipinjam', 'Semua buku sudah dikembalikan.')}</td></tr>`;

  UI.renderPagination($('returnsPager'), {
    page, total: count || 0, pageSize: PAGE_SIZE_TABLE,
    onChange: p => { Admin.pages.returns = p; loadReturns(); }
  });
}

/* =====================================================================
   LAPORAN
   ===================================================================== */
async function runReport() {
  const body = $('reportBody');
  body.innerHTML = '<tr><td colspan="7"><div class="skeleton skeleton-line" style="height:40px"></div></td></tr>';

  let q = db.from('loans').select(LOAN_SELECT).order('created_at', { ascending: false }).limit(1000);
  const from = $('repFrom').value;
  const to = $('repTo').value;
  const status = $('repStatus').value;
  if (from) q = q.gte('created_at', new Date(from + 'T00:00:00').toISOString());
  if (to) q = q.lte('created_at', new Date(to + 'T23:59:59').toISOString());
  if (status) q = q.eq('status', status);

  const { data, error } = await q;
  if (error) {
    body.innerHTML = `<tr><td colspan="7">${UI.emptyState('⚠️', 'Gagal memuat', UI.errorMessage(error))}</td></tr>`;
    return;
  }
  Admin.reportRows = data;

  const count = s => data.filter(l => l.status === s).length;
  const overdue = data.filter(l => UI.daysLate(l) > 0).length;
  $('repSummary').innerHTML = [
    ['🧾', data.length, 'Total data'], ['⏳', count('pending'), 'Menunggu'],
    ['📖', count('approved'), 'Dipinjam'], ['✅', count('returned'), 'Dikembalikan'],
    ['❌', count('rejected'), 'Ditolak'], ['⚠️', overdue, 'Terlambat']
  ].map(([i, n, l]) => `<div class="stat-card"><div class="stat-icon">${i}</div><div><div class="num">${n}</div><div class="lbl">${l}</div></div></div>`).join('');

  body.innerHTML = data.length ? data.map(l => `
    <tr><td data-label="Tgl Ajuan">${UI.formatDate(l.created_at)}</td>
    <td data-label="Buku">${UI.escape(l.books?.title || 'Buku dihapus')}</td>
    <td data-label="Anggota">${UI.escape(l.profiles?.full_name || '-')}</td>
    <td data-label="Pinjam">${UI.formatDate(l.loan_date)}</td><td data-label="Jatuh Tempo">${UI.formatDate(l.due_date)}</td>
    <td data-label="Kembali">${UI.formatDate(l.return_date)}</td><td data-label="Status">${UI.loanStatusBadge(l)}</td></tr>`).join('')
    : `<tr><td colspan="7">${UI.emptyState('📭', 'Tidak ada data', 'Tidak ada peminjaman pada rentang yang dipilih.')}</td></tr>`;
}

function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;   // cegah formula injection di Excel
  return '"' + s.replace(/"/g, '""') + '"';
}

function exportCsv() {
  if (!Admin.reportRows.length) return UI.toast('Tidak ada data untuk diekspor.', 'warning');
  const labels = { pending: 'Menunggu', approved: 'Dipinjam', rejected: 'Ditolak', returned: 'Dikembalikan' };
  const head = ['Tanggal Ajuan', 'Judul Buku', 'Anggota', 'Email', 'Tanggal Pinjam', 'Jatuh Tempo', 'Tanggal Kembali', 'Status'];
  const rows = Admin.reportRows.map(l => [
    l.created_at?.slice(0, 10), l.books?.title, l.profiles?.full_name, l.profiles?.email,
    l.loan_date, l.due_date, l.return_date, labels[l.status] || l.status
  ]);
  const csv = '\uFEFF' + [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `laporan-peminjaman-${UI.todayISO()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* =====================================================================
   PENGATURAN
   ===================================================================== */
function renderAdminHeader() {
  const p = Admin.profile;
  $('adminName').textContent = p.full_name;
  $('adminAvatar').innerHTML = p.avatar_url
    ? `<img src="${UI.escape(p.avatar_url)}" alt="" style="width:100%;height:100%;object-fit:cover">`
    : UI.escape(UI.initials(p.full_name));
  $('setName').value = p.full_name;
  $('setEmail').value = p.email || '';
}

function initSettings() {
  $('adminProfileForm').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('setName').value.trim();
    if (name.length < 3) return UI.toast('Nama minimal 3 karakter.', 'warning');
    await UI.withLoading(e.target.querySelector('button[type=submit]'), async () => {
      const updates = { full_name: name };
      const file = $('setAvatar').files[0];
      if (file) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return UI.toast('Format foto harus JPG, PNG, atau WebP.', 'warning');
        if (file.size > 2 * 1024 * 1024) return UI.toast('Ukuran foto maksimal 2 MB.', 'warning');
        const path = `${Admin.profile.id}/${UI.safeFileName(file.name)}`;
        const { error: upErr } = await db.storage.from(BUCKET_AVATARS).upload(path, file, { contentType: file.type });
        if (upErr) return UI.toast('Gagal mengunggah foto: ' + UI.errorMessage(upErr), 'error');
        updates.avatar_url = db.storage.from(BUCKET_AVATARS).getPublicUrl(path).data.publicUrl;
        const old = UI.storagePathFromUrl(Admin.profile.avatar_url, BUCKET_AVATARS);
        if (old) db.storage.from(BUCKET_AVATARS).remove([old]);
      }
      const { error } = await db.from('profiles').update(updates).eq('id', Admin.profile.id);
      if (error) return UI.toast(UI.errorMessage(error), 'error');
      UI.toast('Profil diperbarui.', 'success');
      $('setAvatar').value = '';
      Admin.profile = await Auth.getProfile(true);
      renderAdminHeader();
    });
  });

  $('passwordForm').addEventListener('submit', async e => {
    e.preventDefault();
    const pw = $('setPw').value;
    if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return UI.toast('Password minimal 8 karakter, mengandung huruf dan angka.', 'warning');
    if (pw !== $('setPw2').value) return UI.toast('Konfirmasi password tidak cocok.', 'warning');
    await UI.withLoading(e.target.querySelector('button[type=submit]'), async () => {
      const { error } = await db.auth.updateUser({ password: pw });
      if (error) return UI.toast(UI.errorMessage(error), 'error');
      UI.toast('Password berhasil diubah.', 'success');
      e.target.reset();
    });
  });
}

/* =====================================================================
   Inisialisasi & event
   ===================================================================== */
function bindEvents() {
  document.querySelectorAll('.side-link[data-section]').forEach(btn =>
    btn.addEventListener('click', () => showSection(btn.dataset.section)));

  $('menuBtn').addEventListener('click', () => {
    $('sidebar').classList.add('open');
    $('sideBackdrop').classList.add('show');
  });
  $('sideBackdrop').addEventListener('click', () => {
    $('sidebar').classList.remove('open');
    $('sideBackdrop').classList.remove('show');
  });

  $('logoutBtn').addEventListener('click', async () => {
    if (await UI.confirm({ title: 'Keluar?', message: 'Anda akan keluar dari dashboard admin.', confirmText: 'Ya, keluar' })) Auth.logout();
  });

  // Buku
  $('addBookShortcut').addEventListener('click', () => { resetBookForm(); showSection('book-form', { keepForm: true }); });
  $('bookSearch').addEventListener('input', UI.debounce(() => { Admin.pages.books = 1; loadBooks(); }));
  $('bookForm').addEventListener('submit', submitBookForm);
  $('bookCancel').addEventListener('click', () => { resetBookForm(); showSection('books'); });
  $('bCover').addEventListener('change', () => {
    const f = $('bCover').files[0];
    const prev = $('coverPreview');
    if (f) { prev.src = URL.createObjectURL(f); prev.classList.remove('hidden'); }
  });
  $('booksBody').addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'edit') editBook(b.dataset.id);
    if (b.dataset.act === 'toggle') toggleBook(b.dataset.id);
    if (b.dataset.act === 'delete') deleteBook(b.dataset.id);
  });

  // Kategori
  $('addCategoryBtn').addEventListener('click', () => categoryModal(null));
  $('categoriesBody').addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'edit') categoryModal(Admin.categories.find(c => c.id === b.dataset.id));
    if (b.dataset.act === 'delete') deleteCategory(b.dataset.id);
  });

  // Anggota
  $('memberSearch').addEventListener('input', UI.debounce(() => { Admin.pages.members = 1; loadMembers(); }));
  $('membersBody').addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'detail') memberDetail(b.dataset.id);
    if (b.dataset.act === 'active') setMemberActive(b);
  });

  // Peminjaman & pengembalian
  $('loanStatusFilter').addEventListener('change', () => { Admin.pages.loans = 1; loadLoans(); });
  $('onlyOverdue').addEventListener('change', () => { Admin.pages.returns = 1; loadReturns(); });
  const loanActions = e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'approve') approveModal(b.dataset.id);
    if (b.dataset.act === 'reject') rejectLoan(b.dataset.id);
    if (b.dataset.act === 'dates') datesModal(b.dataset.id, b.dataset.loan, b.dataset.due);
    if (b.dataset.act === 'return') returnLoan(b.dataset.id);
  };
  $('loansBody').addEventListener('click', loanActions);
  $('returnsBody').addEventListener('click', loanActions);

  // Laporan
  $('repRun').addEventListener('click', runReport);
  $('exportCsv').addEventListener('click', exportCsv);
}

document.addEventListener('DOMContentLoaded', async () => {
  if (!db) return;
  const profile = await Auth.requireRole('admin');
  if (!profile) return;
  Admin.profile = profile;

  bindEvents();
  initSettings();
  renderAdminHeader();
  await loadCategoryOptions();
  await loadDashboard();
  UI.hideLoader();
});
