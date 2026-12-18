/* =====================================================================
   PERPUSTAKAAN DIGITAL - katalog.js (halaman koleksi buku)
   ===================================================================== */

const KatalogState = { q: '', category: '', sort: 'newest', page: 1 };

/* Bersihkan input agar aman dipakai pada filter PostgREST .or() */
function sanitizeSearch(value) {
  return value.replace(/[,()*%\\:"]/g, ' ').replace(/\s+/g, ' ').trim();
}

async function loadBooks() {
  const grid = document.getElementById('bookGrid');
  const info = document.getElementById('resultInfo');
  grid.innerHTML = UI.skeletonCards(8);

  const from = (KatalogState.page - 1) * PAGE_SIZE_CATALOG;
  const to = from + PAGE_SIZE_CATALOG - 1;

  let query = db
    .from('books')
    .select('*, categories(id, name)', { count: 'exact' })
    .eq('is_active', true);

  if (KatalogState.category) query = query.eq('category_id', KatalogState.category);

  const q = sanitizeSearch(KatalogState.q);
  if (q) {
    // Cari juga berdasarkan nama kategori
    const { data: cats } = await db.from('categories').select('id').ilike('name', `%${q}%`);
    const ids = (cats || []).map(c => c.id);
    let filter = `title.ilike.%${q}%,author.ilike.%${q}%`;
    if (ids.length) filter += `,category_id.in.(${ids.join(',')})`;
    query = query.or(filter);
  }

  query = KatalogState.sort === 'title'
    ? query.order('title', { ascending: true })
    : query.order('created_at', { ascending: false });

  const { data, count, error } = await query.range(from, to);

  if (error) {
    grid.innerHTML = UI.emptyState('⚠️', 'Gagal memuat buku', UI.errorMessage(error));
    document.getElementById('pagination').innerHTML = '';
    return;
  }

  info.textContent = `${count ?? 0} buku ditemukan` + (q ? ` untuk "${q}"` : '');

  if (!data.length) {
    grid.innerHTML = (q || KatalogState.category)
      ? UI.emptyState('🔍', 'Buku tidak ditemukan', 'Coba kata kunci atau kategori yang berbeda.')
      : UI.emptyState('📭', 'Belum ada buku', 'Koleksi buku akan tampil di sini setelah admin menambahkannya.');
    document.getElementById('pagination').innerHTML = '';
    return;
  }

  grid.innerHTML = data.map(UI.bookCard).join('');
  UI.renderPagination(document.getElementById('pagination'), {
    page: KatalogState.page,
    total: count,
    pageSize: PAGE_SIZE_CATALOG,
    onChange: p => {
      KatalogState.page = p;
      syncUrl();
      loadBooks();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

function syncUrl() {
  const p = new URLSearchParams();
  if (KatalogState.q) p.set('q', KatalogState.q);
  if (KatalogState.category) p.set('category', KatalogState.category);
  if (KatalogState.sort !== 'newest') p.set('sort', KatalogState.sort);
  if (KatalogState.page > 1) p.set('page', KatalogState.page);
  const qs = p.toString();
  history.replaceState(null, '', 'katalog.html' + (qs ? '?' + qs : ''));
}

document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('year').textContent = new Date().getFullYear();
  if (!db) return;

  const params = new URLSearchParams(location.search);
  KatalogState.q = params.get('q') || '';
  KatalogState.category = params.get('category') || '';
  KatalogState.sort = params.get('sort') === 'title' ? 'title' : 'newest';
  KatalogState.page = Math.max(1, parseInt(params.get('page'), 10) || 1);

  const qInput = document.getElementById('qInput');
  const catSelect = document.getElementById('categorySelect');
  const sortSelect = document.getElementById('sortSelect');
  qInput.value = KatalogState.q;
  sortSelect.value = KatalogState.sort;

  // Muat kategori untuk filter
  const { data: cats, error } = await db.from('categories').select('id, name').order('name');
  if (!error && cats) {
    cats.forEach(c => catSelect.insertAdjacentHTML('beforeend', `<option value="${c.id}">${UI.escape(c.name)}</option>`));
    catSelect.value = KatalogState.category;
  }

  const apply = () => {
    KatalogState.q = qInput.value.trim();
    KatalogState.category = catSelect.value;
    KatalogState.sort = sortSelect.value;
    KatalogState.page = 1;
    syncUrl();
    loadBooks();
  };

  document.getElementById('filterForm').addEventListener('submit', e => { e.preventDefault(); apply(); });
  catSelect.addEventListener('change', apply);
  sortSelect.addEventListener('change', apply);
  qInput.addEventListener('input', UI.debounce(apply, 450));

  await loadBooks();
  UI.hideLoader();
});
