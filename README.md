# 📚 PERPUSTAKAAN DIGITAL

Website perpustakaan digital bertema **pink + putih** dengan **HTML + CSS + JavaScript murni** dan **Supabase** (Auth, PostgreSQL, Storage). Tanpa framework, tanpa build step — cukup upload ke GitHub Pages atau Netlify.

## Fitur

- **Publik:** beranda (hero, pencarian, buku terbaru/populer, kategori, statistik), katalog (cari judul/penulis/kategori, filter, urut, pagination), detail buku, pembaca PDF.
- **Autentikasi:** registrasi, login, logout, lupa & reset password via email, sesi tersimpan, role Admin / Member.
- **Member:** profil + foto, ajukan/batalkan peminjaman, status pengajuan, buku sedang dipinjam, riwayat, baca PDF.
- **Admin:** dashboard + grafik, CRUD buku (upload cover & PDF), kategori, data anggota (aktif/nonaktif, riwayat), persetujuan/penolakan peminjaman, pengembalian, pengaturan tanggal, laporan + ekspor CSV.
- **Keamanan:** RLS di semua tabel, operasi stok lewat fungsi PostgreSQL atomik (`FOR UPDATE`), PDF privat dengan signed URL, role tidak bisa diubah dari frontend.

## Struktur Project

```
perpustakaan-digital/
├── index.html  login.html  register.html  katalog.html
├── detail-buku.html  dashboard-member.html  dashboard-admin.html
├── css/   style.css  auth.css  dashboard.css
├── js/    supabase.js  ui.js  auth.js  home.js  katalog.js
│          detail-buku.js  member.js  admin.js
├── assets/ logo.png  images/
├── database/ schema.sql  functions.sql  policies.sql
└── README.md
```

## Cara Setup

### 1. Buat project Supabase
Buat project di <https://supabase.com>.

### 2. Jalankan SQL (urutan penting)
Buka **SQL Editor**, lalu jalankan isi file berikut **secara berurutan**:

1. `database/schema.sql` — tabel, index, trigger profil otomatis
2. `database/functions.sql` — fungsi peminjaman/pengembalian + helper role
3. `database/policies.sql` — RLS, bucket Storage (`book-covers`, `book-files`, `avatars`) dan policy-nya

### 3. Isi URL dan anon key
Di Supabase: **Project Settings → API**. Salin **Project URL** dan **anon / publishable key**, lalu isi di `js/supabase.js`:

```js
const SUPABASE_URL = 'https://xxxxxxxx.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOi...';   // anon / publishable key
```

> ⚠️ **Jangan pernah** memasukkan `service_role` key ke file frontend manapun. Anon key aman dipublikasikan karena data dilindungi RLS.

### 4. Atur Authentication
**Authentication → URL Configuration:**
- **Site URL:** alamat website Anda (mis. `https://username.github.io/perpustakaan-digital/`).
- **Redirect URLs:** tambahkan `https://.../login.html` (dan `http://localhost:5500/login.html` untuk uji lokal).

Tautan reset password & konfirmasi email mengarah ke `login.html`, jadi alamat tersebut harus terdaftar.

Opsional: matikan **Confirm email** (Authentication → Providers → Email) saat uji coba agar bisa langsung login setelah daftar.

### 5. Buat akun Admin pertama
Role admin **tidak bisa** dipilih lewat formulir. Daftar dulu lewat `register.html`, lalu jalankan di SQL Editor:

```sql
update public.profiles set role = 'admin' where email = 'emailanda@contoh.com';
```

Logout lalu login ulang — Anda akan diarahkan ke dashboard admin. Admin tambahan dibuat dengan cara yang sama.

### 6. Jalankan
- **Lokal:** buka dengan ekstensi Live Server, atau `python3 -m http.server 5500` lalu buka `http://localhost:5500`.
- **GitHub Pages:** push ke GitHub → Settings → Pages → pilih branch `main`, folder `/ (root)`.
- **Netlify:** drag & drop folder project ke <https://app.netlify.com/drop>.

## Alur Peminjaman

1. Member menekan **Pinjam** → fungsi `request_loan` membuat pengajuan `pending` (menolak jika stok 0, akun nonaktif, atau sudah ada pengajuan aktif untuk buku yang sama; maks. 5 aktif).
2. Admin membuka **Peminjaman** → **Setujui** (`approve_loan`: kunci baris buku, stok −1, set tanggal pinjam & jatuh tempo) atau **Tolak** (`reject_loan`).
3. Admin memproses **Pengembalian** (`return_loan`: stok +1, status `returned`).
4. Semua aksi tercatat di `activity_logs` dan tampil di dashboard admin.

Klien tidak punya hak menulis langsung ke tabel `loans`; semua perubahan melalui fungsi RPC.

## Kebijakan Akses PDF

Bucket `book-files` bersifat **privat**. Secara default, **pengguna yang login dan akunnya aktif** boleh membaca PDF (melalui signed URL 1 jam). Jika ingin PDF hanya bisa dibaca anggota yang peminjamannya sedang disetujui, gunakan blok SQL opsional di bagian bawah `database/policies.sql`.

## Catatan

- Batas ukuran upload: cover 5 MB, avatar 2 MB, PDF 50 MB (batas bucket, ubah di `policies.sql`). Batas global Supabase paket gratis bisa lebih rendah (default 50 MB per file).
- Grafik dashboard dibuat dengan CSS murni (tanpa library).
- Menonaktifkan anggota menghalangi login di aplikasi, peminjaman baru, dan pembacaan PDF. Sesi login yang sudah berjalan tetap valid sampai token kedaluwarsa, tetapi semua aksi data yang butuh akun aktif akan ditolak database.
- Menghapus buku ikut menghapus riwayat peminjamannya; gunakan **Nonaktifkan** jika hanya ingin menyembunyikan buku. Buku dengan pengajuan/peminjaman aktif tidak dapat dihapus.

## Pemecahan Masalah

| Masalah | Solusi |
|---|---|
| Banner kuning "Supabase belum dikonfigurasi" | Isi `SUPABASE_URL` dan `SUPABASE_ANON_KEY` di `js/supabase.js` |
| Login berhasil tapi profil tidak ditemukan | Pastikan `schema.sql` dijalankan; untuk user lama buat profil manual atau daftar ulang |
| "new row violates row-level security" | Pastikan `policies.sql` sudah dijalankan dan akun Anda memang admin |
| Tautan reset password tidak berfungsi | Tambahkan URL `login.html` di Authentication → URL Configuration |
| PDF tidak tampil | Pastikan bucket `book-files` ada (policies.sql) dan Anda sudah login |
