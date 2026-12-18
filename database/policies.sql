-- =====================================================================
-- PERPUSTAKAAN DIGITAL - policies.sql
-- Jalankan KETIGA (setelah schema.sql dan functions.sql).
-- Berisi: Row Level Security, hak akses tabel, bucket & policy Storage.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. AKTIFKAN RLS
-- ---------------------------------------------------------------------

alter table public.profiles      enable row level security;
alter table public.categories    enable row level security;
alter table public.books         enable row level security;
alter table public.loans         enable row level security;
alter table public.activity_logs enable row level security;

-- ---------------------------------------------------------------------
-- 2. HAK AKSES TABEL (defense in depth)
-- Peminjaman & log hanya boleh ditulis lewat fungsi RPC (security definer).
-- Profil: user hanya boleh mengubah full_name dan avatar_url.
-- ---------------------------------------------------------------------

revoke insert, update, delete on public.loans         from anon, authenticated;
revoke insert, update, delete on public.activity_logs from anon, authenticated;
revoke insert, delete         on public.profiles      from anon, authenticated;
revoke update                 on public.profiles      from anon, authenticated;
grant  update (full_name, avatar_url) on public.profiles to authenticated;

revoke insert, update, delete on public.books      from anon;
revoke insert, update, delete on public.categories from anon;

-- ---------------------------------------------------------------------
-- 3. POLICY: profiles
-- ---------------------------------------------------------------------

drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- ---------------------------------------------------------------------
-- 4. POLICY: categories (publik baca, admin kelola)
-- ---------------------------------------------------------------------

drop policy if exists "categories_select_all" on public.categories;
create policy "categories_select_all"
  on public.categories for select
  to anon, authenticated
  using (true);

drop policy if exists "categories_admin_insert" on public.categories;
create policy "categories_admin_insert"
  on public.categories for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "categories_admin_update" on public.categories;
create policy "categories_admin_update"
  on public.categories for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "categories_admin_delete" on public.categories;
create policy "categories_admin_delete"
  on public.categories for delete
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------
-- 5. POLICY: books (publik baca buku aktif, admin kelola)
-- ---------------------------------------------------------------------

drop policy if exists "books_select_public" on public.books;
create policy "books_select_public"
  on public.books for select
  to anon, authenticated
  using (is_active = true or public.is_admin());

drop policy if exists "books_admin_insert" on public.books;
create policy "books_admin_insert"
  on public.books for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "books_admin_update" on public.books;
create policy "books_admin_update"
  on public.books for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "books_admin_delete" on public.books;
create policy "books_admin_delete"
  on public.books for delete
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------
-- 4b. POLICY: loans (baca saja; tulis lewat RPC)
-- ---------------------------------------------------------------------

drop policy if exists "loans_select_own_or_admin" on public.loans;
create policy "loans_select_own_or_admin"
  on public.loans for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- ---------------------------------------------------------------------
-- 5b. POLICY: activity_logs (hanya admin yang boleh membaca)
-- ---------------------------------------------------------------------

drop policy if exists "logs_select_admin" on public.activity_logs;
create policy "logs_select_admin"
  on public.activity_logs for select
  to authenticated
  using (public.is_admin());

-- =====================================================================
-- STORAGE
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('book-covers', 'book-covers', true,  5242880,   array['image/jpeg','image/png','image/webp']),
  ('avatars',     'avatars',     true,  2097152,   array['image/jpeg','image/png','image/webp']),
  ('book-files',  'book-files',  false, 52428800,  array['application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---- book-covers: publik baca, admin kelola ----

drop policy if exists "covers_public_read" on storage.objects;
create policy "covers_public_read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'book-covers');

drop policy if exists "covers_admin_insert" on storage.objects;
create policy "covers_admin_insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'book-covers' and public.is_admin());

drop policy if exists "covers_admin_update" on storage.objects;
create policy "covers_admin_update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'book-covers' and public.is_admin());

drop policy if exists "covers_admin_delete" on storage.objects;
create policy "covers_admin_delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'book-covers' and public.is_admin());

-- ---- avatars: publik baca; user hanya mengelola folder miliknya ({uid}/...) ----

drop policy if exists "avatars_public_read" on storage.objects;
create policy "avatars_public_read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'avatars');

drop policy if exists "avatars_owner_insert" on storage.objects;
create policy "avatars_owner_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_owner_update" on storage.objects;
create policy "avatars_owner_update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_owner_delete" on storage.objects;
create policy "avatars_owner_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ---- book-files (PRIVAT): hanya pengguna login yang aktif boleh membaca
--      (dipakai untuk membuat signed URL). Admin mengelola file. ----

drop policy if exists "bookfiles_member_read" on storage.objects;
create policy "bookfiles_member_read"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'book-files' and public.is_active_member());

drop policy if exists "bookfiles_admin_insert" on storage.objects;
create policy "bookfiles_admin_insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'book-files' and public.is_admin());

drop policy if exists "bookfiles_admin_update" on storage.objects;
create policy "bookfiles_admin_update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'book-files' and public.is_admin());

drop policy if exists "bookfiles_admin_delete" on storage.objects;
create policy "bookfiles_admin_delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'book-files' and public.is_admin());

-- ---------------------------------------------------------------------
-- OPSIONAL - kebijakan baca PDF yang lebih ketat:
-- hanya admin atau anggota yang peminjamannya SEDANG disetujui.
-- Untuk memakainya, jalankan blok di bawah (menggantikan bookfiles_member_read):
--
-- drop policy if exists "bookfiles_member_read" on storage.objects;
-- create policy "bookfiles_borrower_read"
--   on storage.objects for select
--   to authenticated
--   using (
--     bucket_id = 'book-files'
--     and (
--       public.is_admin()
--       or exists (
--         select 1
--         from public.loans l
--         join public.books b on b.id = l.book_id
--         where l.user_id = auth.uid()
--           and l.status = 'approved'
--           and b.pdf_path = storage.objects.name
--       )
--     )
--   );
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- MENJADIKAN SESEORANG ADMIN (jalankan manual di SQL Editor setelah
-- akun tersebut mendaftar). Tidak bisa dilakukan lewat aplikasi.
--
-- update public.profiles set role = 'admin' where email = 'emailanda@contoh.com';
-- ---------------------------------------------------------------------
