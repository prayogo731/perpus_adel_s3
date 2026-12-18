-- =====================================================================
-- PERPUSTAKAAN DIGITAL - schema.sql
-- Jalankan PERTAMA di Supabase SQL Editor.
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- 1. TABEL
-- ---------------------------------------------------------------------

create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '',
  email       text,
  avatar_url  text,
  role        text not null default 'member' check (role in ('admin', 'member')),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  description text,
  created_at  timestamptz not null default now()
);

create table if not exists public.books (
  id               uuid primary key default gen_random_uuid(),
  title            text not null,
  author           text not null,
  publisher        text,
  publication_year integer check (publication_year is null or publication_year between 1000 and 2100),
  isbn             text,
  description      text,
  category_id      uuid references public.categories(id) on delete set null,
  cover_url        text,
  pdf_path         text,
  stock            integer not null default 0 check (stock >= 0),
  is_active        boolean not null default true,
  loan_count       integer not null default 0,
  created_at       timestamptz not null default now()
);

create table if not exists public.loans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  book_id     uuid not null references public.books(id) on delete cascade,
  loan_date   date,
  due_date    date,
  return_date date,
  status      text not null default 'pending'
              check (status in ('pending', 'approved', 'rejected', 'returned')),
  created_at  timestamptz not null default now()
);

create table if not exists public.activity_logs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references public.profiles(id) on delete set null,
  activity   text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. INDEX
-- ---------------------------------------------------------------------

create index if not exists idx_books_category   on public.books(category_id);
create index if not exists idx_books_created    on public.books(created_at desc);
create index if not exists idx_books_title      on public.books(lower(title));
create index if not exists idx_books_author     on public.books(lower(author));
create index if not exists idx_loans_user       on public.loans(user_id);
create index if not exists idx_loans_book       on public.loans(book_id);
create index if not exists idx_loans_status     on public.loans(status);
create index if not exists idx_logs_created     on public.activity_logs(created_at desc);

-- Mencegah peminjaman ganda: satu user hanya boleh punya satu pengajuan
-- aktif (pending / approved) untuk buku yang sama.
create unique index if not exists uq_loans_active_per_user_book
  on public.loans(user_id, book_id)
  where status in ('pending', 'approved');

-- ---------------------------------------------------------------------
-- 3. TRIGGER: buat profil otomatis saat registrasi
-- Role SELALU 'member'. Data role dari form registrasi diabaikan.
-- ---------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, role)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)),
    new.email,
    'member'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Sinkronkan email jika berubah di auth.users
create or replace function public.handle_user_email_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
  after update of email on auth.users
  for each row execute function public.handle_user_email_update();

-- ---------------------------------------------------------------------
-- 4. TRIGGER: member tidak boleh mengubah role / status aktif sendiri
-- ---------------------------------------------------------------------

create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() null = dijalankan dari SQL Editor / service role (diizinkan)
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'Anda tidak diizinkan mengubah role.';
    end if;
    if new.is_active is distinct from old.is_active then
      raise exception 'Anda tidak diizinkan mengubah status akun.';
    end if;
    -- (email & id sudah dilindungi hak akses kolom di policies.sql;
    --  sinkronisasi email dari auth.users tetap berjalan normal)
  end if;
  return new;
end;
$$;

-- (trigger dipasang di functions.sql setelah is_admin() dibuat)
