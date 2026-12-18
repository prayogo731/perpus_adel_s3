/* =====================================================================
   PERPUSTAKAAN DIGITAL - home.js (halaman beranda)
   ===================================================================== */

document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('year').textContent = new Date().getFullYear();

  // Pencarian hero -> katalog
  document.getElementById('heroSearch').addEventListener('submit', e => {
    e.preventDefault();
    const q = document.getElementById('heroQuery').value.trim();
    location.href = 'katalog.html' + (q ? `?q=${encodeURIComponent(q)}` : '');
  });

   // Hilangkan loading agar halaman bisa terlihat
  UI.hideLoader();

  if (!db) return;

  const latestEl = document.getElementById('latestBooks');
  const popularEl = document.getElementById('popularBooks');
  latestEl.innerHTML = UI.skeletonCards(4);
  popularEl.innerHTML = UI.skeletonCards(4);

  const selectBooks = '*, categories(id, name)';

  const [stats, latest, popular, cats] = await Promise.all([
    db.rpc('get_public_stats'),
    db.from('books').select(selectBooks).eq('is_active', true).order('created_at', { ascending: false }).limit(8),
    db.from('books').select(selectBooks).eq('is_active', true).gt('loan_count', 0).order('loan_count', { ascending: false }).limit(8),
    db.from('categories').select('id, name, description, books(count)').order('name')
  ]);

  // Statistik
  if (stats.error) {
    console.error(stats.error);
  } else {
    document.getElementById('statBooks').textContent = stats.data.books;
    document.getElementById('statMembers').textContent = stats.data.members;
    document.getElementById('statCategories').textContent = stats.data.categories;
  }

  // Buku terbaru
  if (latest.error) {
    latestEl.innerHTML = UI.emptyState('⚠️', 'Gagal memuat buku', UI.errorMessage(latest.error));
  } else if (!latest.data.length) {
    latestEl.innerHTML = UI.emptyState('📭', 'Belum ada buku', 'Koleksi buku akan tampil di sini setelah admin menambahkannya.');
  } else {
    latestEl.innerHTML = latest.data.map(UI.bookCard).join('');
  }

  // Buku populer
  if (popular.error) {
    popularEl.innerHTML = UI.emptyState('⚠️', 'Gagal memuat buku', UI.errorMessage(popular.error));
  } else if (!popular.data.length) {
    popularEl.innerHTML = UI.emptyState('🌸', 'Belum ada buku populer', 'Buku populer muncul setelah ada peminjaman yang disetujui.');
  } else {
    popularEl.innerHTML = popular.data.map(UI.bookCard).join('');
  }

  // Kategori
  const catEl = document.getElementById('categoryGrid');
  if (cats.error) {
    catEl.innerHTML = UI.emptyState('⚠️', 'Gagal memuat kategori', UI.errorMessage(cats.error));
  } else if (!cats.data.length) {
    catEl.innerHTML = UI.emptyState('🏷️', 'Belum ada kategori', 'Kategori akan tampil di sini setelah dibuat oleh admin.');
  } else {
    const icons = ['📘', '📗', '📙', '📕', '📓', '📔', '📒', '📖'];
    catEl.innerHTML = cats.data.map((c, i) => `
      <a class="category-card" href="katalog.html?category=${c.id}">
        <span class="ico">${icons[i % icons.length]}</span>
        <strong>${UI.escape(c.name)}</strong>
        <small>${c.books?.[0]?.count ?? 0} buku</small>
      </a>`).join('');
  }
});
