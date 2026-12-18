/* =====================================================================
   PERPUSTAKAAN DIGITAL - member.js (dashboard anggota)
   ===================================================================== */

const Member = { profile: null, loans: [], historyPage: 1 };

function avatarHtml(profile) {
  return profile.avatar_url
    ? `<img src="${UI.escape(profile.avatar_url)}" alt="Avatar" style="width:100%;height:100%;object-fit:cover">`
    : UI.escape(UI.initials(profile.full_name));
}

function thumb(book) {
  return book?.cover_url
    ? `<img src="${UI.escape(book.cover_url)}" alt="" loading="lazy">`
    : '<div class="thumb-fb">📖</div>';
}

function renderHeader() {
  const p = Member.profile;
  document.getElementById('welcomeName').textContent = `Selamat datang, ${p.full_name}!`;
  document.getElementById('welcomeEmail').textContent = p.email || '';
  document.getElementById('welcomeAvatar').innerHTML = avatarHtml(p);
  document.getElementById('profileAvatar').innerHTML = avatarHtml(p);
  document.getElementById('profileName').value = p.full_name;
  document.getElementById('profileEmail').value = p.email || '';
}

function loanCard(loan, { cancellable = false, readable = false } = {}) {
  const b = loan.books;
  const late = UI.daysLate(loan);
  return `
    <div class="loan-card">
      ${thumb(b)}
      <div class="info">
        <h4>${UI.escape(b?.title || 'Buku dihapus')}</h4>
        <span>${UI.escape(b?.author || '')}</span>
        <span>${UI.loanStatusBadge(loan)}</span>
        <span>Diajukan: ${UI.formatDate(loan.created_at)}</span>
        ${loan.loan_date ? `<span>Dipinjam: ${UI.formatDate(loan.loan_date)}</span>` : ''}
        ${loan.due_date ? `<span>Batas kembali: <b>${UI.formatDate(loan.due_date)}</b></span>` : ''}
        ${late ? `<span style="color:var(--danger)">Terlambat ${late} hari</span>` : ''}
        <div class="row-actions">
          ${readable && b?.pdf_path ? `<a class="btn btn-sm" href="detail-buku.html?id=${b.id}#baca">📖 Baca</a>` : ''}
          ${b ? `<a class="btn btn-sm btn-outline" href="detail-buku.html?id=${b.id}">Detail</a>` : ''}
          ${cancellable ? `<button class="btn btn-sm btn-danger" data-cancel="${loan.id}" type="button">Batalkan</button>` : ''}
        </div>
      </div>
    </div>`;
}

function renderLoans() {
  const loans = Member.loans;
  const borrowed = loans.filter(l => l.status === 'approved');
  const pending = loans.filter(l => l.status === 'pending');
  const rejected = loans.filter(l => l.status === 'rejected');
  const history = loans.filter(l => l.status === 'returned' || l.status === 'approved');

  document.getElementById('sBorrowed').textContent = borrowed.length;
  document.getElementById('sPending').textContent = pending.length;
  document.getElementById('sHistory').textContent = loans.filter(l => l.status !== 'pending' && l.status !== 'rejected').length;
  document.getElementById('sLate').textContent = borrowed.filter(l => UI.daysLate(l) > 0).length;

  const borrowedEl = document.getElementById('borrowedList');
  borrowedEl.innerHTML = borrowed.length
    ? borrowed.map(l => loanCard(l, { readable: true })).join('')
    : UI.emptyState('📚', 'Belum ada buku yang dipinjam', 'Jelajahi katalog dan ajukan peminjaman buku pertama Anda.');

  const requestEl = document.getElementById('requestList');
  const reqs = [...pending, ...rejected];
  requestEl.innerHTML = reqs.length
    ? reqs.map(l => loanCard(l, { cancellable: l.status === 'pending' })).join('')
    : UI.emptyState('📭', 'Tidak ada pengajuan', 'Pengajuan peminjaman Anda akan tampil di sini.');

  renderHistory(history);

  document.querySelectorAll('[data-cancel]').forEach(btn =>
    btn.addEventListener('click', () => cancelLoan(btn)));
}

function renderHistory(history) {
  const body = document.getElementById('historyBody');
  const total = history.length;
  const start = (Member.historyPage - 1) * PAGE_SIZE_TABLE;
  const rows = history.slice(start, start + PAGE_SIZE_TABLE);

  body.innerHTML = rows.length
    ? rows.map(l => `
      <tr>
        <td data-label="Buku"><div class="cell-book">${thumb(l.books)}<div><b>${UI.escape(l.books?.title || 'Buku dihapus')}</b><br><small class="muted">${UI.escape(l.books?.author || '')}</small></div></div></td>
        <td data-label="Tgl Pinjam">${UI.formatDate(l.loan_date)}</td>
        <td data-label="Jatuh Tempo">${UI.formatDate(l.due_date)}</td>
        <td data-label="Tgl Kembali">${UI.formatDate(l.return_date)}</td>
        <td data-label="Status">${UI.loanStatusBadge(l)}</td>
      </tr>`).join('')
    : `<tr><td colspan="5">${UI.emptyState('🗂️', 'Belum ada riwayat', 'Riwayat peminjaman akan tampil di sini.')}</td></tr>`;

  UI.renderPagination(document.getElementById('historyPager'), {
    page: Member.historyPage, total, pageSize: PAGE_SIZE_TABLE,
    onChange: p => { Member.historyPage = p; renderHistory(history); }
  });
}

async function loadLoans() {
  const { data, error } = await db
    .from('loans')
    .select('*, books(id, title, author, cover_url, pdf_path)')
    .eq('user_id', Member.profile.id)
    .order('created_at', { ascending: false });
  if (error) {
    UI.toast(UI.errorMessage(error), 'error');
    return;
  }
  Member.loans = data || [];
  renderLoans();
}

async function cancelLoan(btn) {
  const ok = await UI.confirm({
    title: 'Batalkan pengajuan?',
    message: 'Pengajuan peminjaman ini akan dihapus.',
    confirmText: 'Ya, batalkan',
    danger: true
  });
  if (!ok) return;
  await UI.withLoading(btn, async () => {
    const { error } = await db.rpc('cancel_loan', { p_loan_id: btn.dataset.cancel });
    if (error) return UI.toast(UI.errorMessage(error), 'error');
    UI.toast('Pengajuan dibatalkan.', 'success');
    await loadLoans();
  });
}

function initTabs() {
  const tabs = document.querySelectorAll('#tabs .tab-btn');
  tabs.forEach(btn => btn.addEventListener('click', () => {
    tabs.forEach(b => b.classList.toggle('active', b === btn));
    ['borrowed', 'requests', 'history', 'profile'].forEach(name =>
      document.getElementById('tab-' + name).classList.toggle('hidden', name !== btn.dataset.tab));
  }));
}

function initProfileForm() {
  const form = document.getElementById('profileForm');
  const fileInput = document.getElementById('avatarInput');

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const name = document.getElementById('profileName').value.trim();
    if (name.length < 3) return UI.toast('Nama minimal 3 karakter.', 'warning');

    await UI.withLoading(form.querySelector('button[type=submit]'), async () => {
      const updates = { full_name: name };
      const file = fileInput.files[0];

      if (file) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return UI.toast('Format foto harus JPG, PNG, atau WebP.', 'warning');
        if (file.size > 2 * 1024 * 1024) return UI.toast('Ukuran foto maksimal 2 MB.', 'warning');

        const path = `${Member.profile.id}/${UI.safeFileName(file.name)}`;
        const { error: upErr } = await db.storage.from(BUCKET_AVATARS).upload(path, file, { contentType: file.type });
        if (upErr) return UI.toast('Gagal mengunggah foto: ' + UI.errorMessage(upErr), 'error');

        const { data } = db.storage.from(BUCKET_AVATARS).getPublicUrl(path);
        updates.avatar_url = data.publicUrl;

        // Hapus foto lama (jika ada)
        const oldPath = UI.storagePathFromUrl(Member.profile.avatar_url, BUCKET_AVATARS);
        if (oldPath) db.storage.from(BUCKET_AVATARS).remove([oldPath]);
      }

      const { error } = await db.from('profiles').update(updates).eq('id', Member.profile.id);
      if (error) return UI.toast(UI.errorMessage(error), 'error');

      UI.toast('Profil berhasil diperbarui.', 'success');
      fileInput.value = '';
      Member.profile = await Auth.getProfile(true);
      renderHeader();
      Auth.initNav();
    });
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  if (!db) return;
  const profile = await Auth.requireRole('member');
  if (!profile) return;
  Member.profile = profile;

  renderHeader();
  initTabs();
  initProfileForm();
  await loadLoans();
  UI.hideLoader();
});
