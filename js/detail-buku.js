/* =====================================================================
   PERPUSTAKAAN DIGITAL - detail-buku.js (detail & pembaca PDF)
   ===================================================================== */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let currentBook = null;
let currentProfile = null;

function renderNotFound(root, text) {
  root.innerHTML = `<div class="detail-layout" style="display:block">${UI.emptyState('🔍', 'Buku tidak ditemukan', text)}
    <p style="text-align:center"><a class="btn" href="katalog.html">← Kembali ke katalog</a></p></div>`;
}

async function getActiveLoan(bookId) {
  if (!currentProfile) return null;
  const { data } = await db
    .from('loans')
    .select('id, status, due_date')
    .eq('book_id', bookId)
    .eq('user_id', currentProfile.id)
    .in('status', ['pending', 'approved'])
    .maybeSingle();
  return data;
}

function renderBook(root, book, activeLoan) {
  const available = book.stock > 0;
  const cover = book.cover_url
    ? `<img src="${UI.escape(book.cover_url)}" alt="Cover ${UI.escape(book.title)}">`
    : '<div class="cover-fallback" style="font-size:5rem">📖</div>';

  let borrowBtn;
  if (currentProfile?.role === 'admin') {
    borrowBtn = '<span class="badge gray">Admin tidak meminjam buku</span>';
  } else if (activeLoan) {
    borrowBtn = `<button class="btn" disabled>${activeLoan.status === 'pending' ? '⏳ Menunggu persetujuan' : '✅ Sedang Anda pinjam'}</button>`;
  } else if (!available) {
    borrowBtn = '<button class="btn" disabled>Stok habis</button>';
  } else {
    borrowBtn = '<button class="btn" id="borrowBtn" type="button">📥 Pinjam Buku</button>';
  }

  root.innerHTML = `
    <nav class="muted" style="padding-top:22px;font-size:.85rem"><a href="katalog.html">Koleksi Buku</a> / ${UI.escape(book.title)}</nav>
    <div class="detail-layout" style="padding-top:20px">
      <div class="detail-cover">${cover}</div>
      <div class="detail-info">
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
          ${book.categories?.name ? `<span class="badge">${UI.escape(book.categories.name)}</span>` : ''}
          <span class="badge ${available ? 'success' : 'danger'}">${available ? `Tersedia (${book.stock})` : 'Stok habis'}</span>
          ${book.pdf_path ? '<span class="badge info">Tersedia versi digital</span>' : ''}
        </div>
        <h1>${UI.escape(book.title)}</h1>
        <p class="author">oleh ${UI.escape(book.author)}</p>

        <dl class="meta-table">
          <dt>Penulis</dt><dd>${UI.escape(book.author)}</dd>
          <dt>Penerbit</dt><dd>${UI.escape(book.publisher || '-')}</dd>
          <dt>Tahun terbit</dt><dd>${book.publication_year || '-'}</dd>
          <dt>ISBN</dt><dd>${UI.escape(book.isbn || '-')}</dd>
          <dt>Kategori</dt><dd>${UI.escape(book.categories?.name || '-')}</dd>
          <dt>Stok</dt><dd>${book.stock} eksemplar</dd>
        </dl>

        <h3 style="color:var(--pink-700);margin-bottom:6px">Deskripsi</h3>
        <p style="white-space:pre-line;color:var(--text-soft)">${UI.escape(book.description || 'Belum ada deskripsi untuk buku ini.')}</p>

        <div class="detail-actions" id="baca">
          ${borrowBtn}
          ${book.pdf_path ? '<button class="btn btn-outline" id="readBtn" type="button">📖 Baca Buku</button>' : ''}
          <a class="btn btn-soft" href="katalog.html">← Katalog</a>
        </div>
        <div id="readerSlot"></div>
      </div>
    </div>`;

  document.title = `${book.title} - PERPUSTAKAAN DIGITAL`;

  const borrowEl = document.getElementById('borrowBtn');
  if (borrowEl) borrowEl.addEventListener('click', () => borrowBook(borrowEl));
  const readEl = document.getElementById('readBtn');
  if (readEl) readEl.addEventListener('click', () => openReader(readEl));
}

async function borrowBook(btn) {
  if (!currentProfile) {
    UI.toast('Silakan login untuk meminjam buku.', 'warning');
    setTimeout(() => location.href = 'login.html?redirect=' + encodeURIComponent('detail-buku.html' + location.search), 900);
    return;
  }
  const ok = await UI.confirm({
    title: 'Ajukan peminjaman?',
    message: `Pengajuan peminjaman "${currentBook.title}" akan dikirim ke admin untuk disetujui.`,
    confirmText: 'Ya, ajukan'
  });
  if (!ok) return;

  await UI.withLoading(btn, async () => {
    const { error } = await db.rpc('request_loan', { p_book_id: currentBook.id });
    if (error) return UI.toast(UI.errorMessage(error), 'error');
    UI.toast('Pengajuan terkirim! Pantau statusnya di dashboard.', 'success');
    await loadDetail();
  });
}

async function openReader(btn) {
  if (!currentProfile) {
    UI.toast('Silakan login untuk membaca buku digital.', 'warning');
    setTimeout(() => location.href = 'login.html?redirect=' + encodeURIComponent('detail-buku.html' + location.search + '#baca'), 900);
    return;
  }
  const slot = document.getElementById('readerSlot');
  await UI.withLoading(btn, async () => {
    // Signed URL berlaku 1 jam; akses diatur oleh policy Storage di database
    const { data, error } = await db.storage.from(BUCKET_FILES).createSignedUrl(currentBook.pdf_path, 3600);
    if (error || !data?.signedUrl) {
      return UI.toast('Anda tidak memiliki izin membaca file ini, atau file tidak ditemukan.', 'error');
    }
    slot.innerHTML = `
      <div class="reader">
        <div class="reader-bar">
          <span>📖 ${UI.escape(currentBook.title)}</span>
          <span style="display:flex;gap:8px">
            <a class="btn btn-sm btn-outline" href="${UI.escape(data.signedUrl)}" target="_blank" rel="noopener">Buka di tab baru</a>
            <button class="btn btn-sm btn-soft" id="closeReader" type="button">Tutup</button>
          </span>
        </div>
        <iframe src="${UI.escape(data.signedUrl)}" title="Pembaca PDF ${UI.escape(currentBook.title)}"></iframe>
      </div>`;
    document.getElementById('closeReader').addEventListener('click', () => { slot.innerHTML = ''; });
    slot.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

async function loadDetail() {
  const root = document.getElementById('detailRoot');
  const id = new URLSearchParams(location.search).get('id');
  if (!id || !UUID_RE.test(id)) return renderNotFound(root, 'Tautan buku tidak valid.');

  const { data: book, error } = await db
    .from('books')
    .select('*, categories(id, name)')
    .eq('id', id)
    .maybeSingle();

  if (error) {
    root.innerHTML = UI.emptyState('⚠️', 'Gagal memuat buku', UI.errorMessage(error));
    return;
  }
  if (!book) return renderNotFound(root, 'Buku tidak ada atau sudah tidak tersedia.');

  currentBook = book;
  const activeLoan = await getActiveLoan(book.id);
  renderBook(root, book, activeLoan);
}

document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('year').textContent = new Date().getFullYear();
  if (!db) return;

  currentProfile = await Auth.getProfile();
  await loadDetail();
  UI.hideLoader();

  // Buka pembaca otomatis jika datang dari tombol "Baca"
  if (location.hash === '#baca' && currentProfile && currentBook?.pdf_path) {
    const btn = document.getElementById('readBtn');
    if (btn) openReader(btn);
  }
});
