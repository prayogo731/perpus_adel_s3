/* =====================================================================
   PERPUSTAKAAN DIGITAL - supabase.js
   Konfigurasi koneksi Supabase.

   PENTING:
   - Isi SUPABASE_URL dan SUPABASE_ANON_KEY (anon / publishable key).
   - JANGAN PERNAH menaruh service_role key di file ini atau di frontend.
   ===================================================================== */

const SUPABASE_URL = 'https://bwqxytqpvlgtmngqubfg.supabase.co';          // contoh: https://abcdefgh.supabase.co
const SUPABASE_ANON_KEY = 'sb_publishable_zzfAphG5i00695DtH_yp1A_9oFYenZG'; // anon / publishable key

const SUPABASE_CONFIGURED =
  /^https:\/\/.+\.supabase\.(co|in)/.test(SUPABASE_URL) &&
  SUPABASE_ANON_KEY && !SUPABASE_ANON_KEY.startsWith('ISI_DENGAN');

let db = null;

if (SUPABASE_CONFIGURED && window.supabase) {
  db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,        // sesi login disimpan di browser
      autoRefreshToken: true,
      detectSessionInUrl: true     // dibutuhkan untuk tautan reset password
    }
  });
} else {
  document.addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('div');
    bar.className = 'config-banner';
    bar.innerHTML = '⚠️ Supabase belum dikonfigurasi. Buka <code>js/supabase.js</code> lalu isi <b>SUPABASE_URL</b> dan <b>SUPABASE_ANON_KEY</b>.';
    document.body.prepend(bar);
    const loader = document.getElementById('pageLoader');
    if (loader) loader.classList.add('done');
  });
}

/* Nama bucket Storage */
const BUCKET_COVERS = 'book-covers';
const BUCKET_FILES = 'book-files';
const BUCKET_AVATARS = 'avatars';

/* Jumlah item per halaman */
const PAGE_SIZE_CATALOG = 12;
const PAGE_SIZE_TABLE = 10;
