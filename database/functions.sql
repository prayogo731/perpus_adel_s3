-- =====================================================================
-- PERPUSTAKAAN DIGITAL - functions.sql
-- Jalankan KEDUA (setelah schema.sql).
-- Semua operasi stok & peminjaman dilakukan di dalam database
-- (atomik + row lock) sehingga stok tidak pernah negatif.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Helper: cek role
-- ---------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_active = true
  );
$$;

create or replace function public.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_active = true
  );
$$;

grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.is_active_member() to anon, authenticated;

-- Pasang trigger proteksi kolom profil (fungsi dibuat di schema.sql)
drop trigger if exists protect_profile_columns_trg on public.profiles;
create trigger protect_profile_columns_trg
  before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- ---------------------------------------------------------------------
-- Helper: catat aktivitas
-- ---------------------------------------------------------------------

create or replace function public.log_activity(p_user uuid, p_activity text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.activity_logs (user_id, activity) values (p_user, p_activity);
$$;

revoke all on function public.log_activity(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- MEMBER: ajukan peminjaman
-- ---------------------------------------------------------------------

create or replace function public.request_loan(p_book_id uuid)
returns public.loans
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_book  public.books;
  v_loan  public.loans;
  v_name  text;
begin
  if v_uid is null then
    raise exception 'Silakan login terlebih dahulu.';
  end if;

  select full_name into v_name from public.profiles where id = v_uid and is_active = true;
  if not found then
    raise exception 'Akun Anda tidak aktif.';
  end if;

  select * into v_book from public.books where id = p_book_id and is_active = true;
  if not found then
    raise exception 'Buku tidak ditemukan atau tidak tersedia.';
  end if;

  if v_book.stock <= 0 then
    raise exception 'Stok buku sedang habis.';
  end if;

  if exists (
    select 1 from public.loans
    where user_id = v_uid and book_id = p_book_id and status in ('pending', 'approved')
  ) then
    raise exception 'Anda sudah mengajukan atau sedang meminjam buku ini.';
  end if;

  if (select count(*) from public.loans
      where user_id = v_uid and status in ('pending', 'approved')) >= 5 then
    raise exception 'Batas maksimal 5 pengajuan/peminjaman aktif tercapai.';
  end if;

  insert into public.loans (user_id, book_id, status)
  values (v_uid, p_book_id, 'pending')
  returning * into v_loan;

  perform public.log_activity(v_uid, v_name || ' mengajukan peminjaman "' || v_book.title || '"');
  return v_loan;
end;
$$;

-- ---------------------------------------------------------------------
-- MEMBER: batalkan pengajuan (hanya yang masih pending)
-- ---------------------------------------------------------------------

create or replace function public.cancel_loan(p_loan_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_loan public.loans;
begin
  select * into v_loan from public.loans
  where id = p_loan_id and user_id = auth.uid() for update;

  if not found then
    raise exception 'Pengajuan tidak ditemukan.';
  end if;
  if v_loan.status <> 'pending' then
    raise exception 'Hanya pengajuan berstatus menunggu yang dapat dibatalkan.';
  end if;

  delete from public.loans where id = p_loan_id;
  perform public.log_activity(auth.uid(), 'Membatalkan pengajuan peminjaman');
end;
$$;

-- ---------------------------------------------------------------------
-- ADMIN: setujui peminjaman (stok -1, atomik)
-- ---------------------------------------------------------------------

create or replace function public.approve_loan(
  p_loan_id   uuid,
  p_loan_date date default current_date,
  p_due_date  date default (current_date + 7)
)
returns public.loans
language plpgsql
security definer
set search_path = public
as $$
declare
  v_loan public.loans;
  v_book public.books;
begin
  if not public.is_admin() then
    raise exception 'Akses ditolak: hanya admin.';
  end if;

  if p_due_date < p_loan_date then
    raise exception 'Tanggal jatuh tempo tidak boleh sebelum tanggal peminjaman.';
  end if;

  select * into v_loan from public.loans where id = p_loan_id for update;
  if not found then
    raise exception 'Data peminjaman tidak ditemukan.';
  end if;
  if v_loan.status <> 'pending' then
    raise exception 'Hanya pengajuan berstatus menunggu yang dapat disetujui.';
  end if;

  -- kunci baris buku agar tidak terjadi race condition pada stok
  select * into v_book from public.books where id = v_loan.book_id for update;
  if v_book.stock <= 0 then
    raise exception 'Stok buku habis, pengajuan tidak dapat disetujui.';
  end if;

  update public.books
     set stock = stock - 1, loan_count = loan_count + 1
   where id = v_book.id;

  update public.loans
     set status = 'approved', loan_date = p_loan_date, due_date = p_due_date
   where id = p_loan_id
   returning * into v_loan;

  perform public.log_activity(auth.uid(), 'Menyetujui peminjaman "' || v_book.title || '"');
  return v_loan;
end;
$$;

-- ---------------------------------------------------------------------
-- ADMIN: tolak peminjaman
-- ---------------------------------------------------------------------

create or replace function public.reject_loan(p_loan_id uuid)
returns public.loans
language plpgsql
security definer
set search_path = public
as $$
declare
  v_loan public.loans;
  v_title text;
begin
  if not public.is_admin() then
    raise exception 'Akses ditolak: hanya admin.';
  end if;

  select * into v_loan from public.loans where id = p_loan_id for update;
  if not found then
    raise exception 'Data peminjaman tidak ditemukan.';
  end if;
  if v_loan.status <> 'pending' then
    raise exception 'Hanya pengajuan berstatus menunggu yang dapat ditolak.';
  end if;

  update public.loans set status = 'rejected' where id = p_loan_id returning * into v_loan;
  select title into v_title from public.books where id = v_loan.book_id;

  perform public.log_activity(auth.uid(), 'Menolak peminjaman "' || coalesce(v_title, '-') || '"');
  return v_loan;
end;
$$;

-- ---------------------------------------------------------------------
-- ADMIN: proses pengembalian (stok +1, atomik)
-- ---------------------------------------------------------------------

create or replace function public.return_loan(p_loan_id uuid)
returns public.loans
language plpgsql
security definer
set search_path = public
as $$
declare
  v_loan public.loans;
  v_title text;
begin
  if not public.is_admin() then
    raise exception 'Akses ditolak: hanya admin.';
  end if;

  select * into v_loan from public.loans where id = p_loan_id for update;
  if not found then
    raise exception 'Data peminjaman tidak ditemukan.';
  end if;
  if v_loan.status <> 'approved' then
    raise exception 'Hanya peminjaman yang sedang berjalan yang dapat dikembalikan.';
  end if;

  update public.books set stock = stock + 1 where id = v_loan.book_id
  returning title into v_title;

  update public.loans
     set status = 'returned', return_date = current_date
   where id = p_loan_id
   returning * into v_loan;

  perform public.log_activity(auth.uid(), 'Memproses pengembalian "' || coalesce(v_title, '-') || '"');
  return v_loan;
end;
$$;

-- ---------------------------------------------------------------------
-- ADMIN: ubah jadwal peminjaman yang sedang berjalan
-- ---------------------------------------------------------------------

create or replace function public.update_loan_dates(
  p_loan_id   uuid,
  p_loan_date date,
  p_due_date  date
)
returns public.loans
language plpgsql
security definer
set search_path = public
as $$
declare
  v_loan public.loans;
begin
  if not public.is_admin() then
    raise exception 'Akses ditolak: hanya admin.';
  end if;
  if p_due_date < p_loan_date then
    raise exception 'Tanggal jatuh tempo tidak boleh sebelum tanggal peminjaman.';
  end if;

  update public.loans
     set loan_date = p_loan_date, due_date = p_due_date
   where id = p_loan_id and status = 'approved'
   returning * into v_loan;

  if not found then
    raise exception 'Hanya peminjaman berjalan yang dapat diubah jadwalnya.';
  end if;

  perform public.log_activity(auth.uid(), 'Mengubah jadwal peminjaman');
  return v_loan;
end;
$$;

-- ---------------------------------------------------------------------
-- ADMIN: aktif/nonaktifkan akun anggota
-- ---------------------------------------------------------------------

create or replace function public.set_member_active(p_user_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  if not public.is_admin() then
    raise exception 'Akses ditolak: hanya admin.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Anda tidak dapat menonaktifkan akun sendiri.';
  end if;

  update public.profiles set is_active = p_active
   where id = p_user_id and role = 'member'
   returning full_name into v_name;

  if not found then
    raise exception 'Anggota tidak ditemukan.';
  end if;

  perform public.log_activity(
    auth.uid(),
    case when p_active then 'Mengaktifkan akun ' else 'Menonaktifkan akun ' end || coalesce(v_name, '-')
  );
end;
$$;

-- ---------------------------------------------------------------------
-- PUBLIK: statistik beranda
-- ---------------------------------------------------------------------

create or replace function public.get_public_stats()
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'books',      (select count(*) from public.books where is_active),
    'members',    (select count(*) from public.profiles where role = 'member'),
    'categories', (select count(*) from public.categories)
  );
$$;

grant execute on function public.get_public_stats() to anon, authenticated;

-- ---------------------------------------------------------------------
-- ADMIN: statistik dashboard
-- ---------------------------------------------------------------------

create or replace function public.get_admin_stats()
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result json;
begin
  if not public.is_admin() then
    raise exception 'Akses ditolak: hanya admin.';
  end if;

  select json_build_object(
    'total_books',      (select count(*) from public.books),
    'total_members',    (select count(*) from public.profiles where role = 'member'),
    'total_loans',      (select count(*) from public.loans where status in ('approved', 'returned')),
    'available_books',  (select coalesce(sum(stock), 0) from public.books where is_active),
    'borrowed_now',     (select count(*) from public.loans where status = 'approved'),
    'pending_requests', (select count(*) from public.loans where status = 'pending'),
    'overdue',          (select count(*) from public.loans where status = 'approved' and due_date < current_date),
    'monthly', (
      select coalesce(json_agg(m order by m.month_start), '[]'::json)
      from (
        select
          to_char(gs.month_start, 'Mon YY') as label,
          gs.month_start,
          (select count(*) from public.loans l
            where l.status in ('approved', 'returned')
              and date_trunc('month', l.loan_date) = gs.month_start) as total
        from generate_series(
          date_trunc('month', current_date) - interval '5 months',
          date_trunc('month', current_date),
          interval '1 month'
        ) as gs(month_start)
      ) m
    )
  ) into v_result;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- Hak eksekusi RPC
-- ---------------------------------------------------------------------

revoke all on function public.request_loan(uuid)                    from public, anon;
revoke all on function public.cancel_loan(uuid)                     from public, anon;
revoke all on function public.approve_loan(uuid, date, date)        from public, anon;
revoke all on function public.reject_loan(uuid)                     from public, anon;
revoke all on function public.return_loan(uuid)                     from public, anon;
revoke all on function public.update_loan_dates(uuid, date, date)   from public, anon;
revoke all on function public.set_member_active(uuid, boolean)      from public, anon;
revoke all on function public.get_admin_stats()                     from public, anon;

grant execute on function public.request_loan(uuid)                    to authenticated;
grant execute on function public.cancel_loan(uuid)                     to authenticated;
grant execute on function public.approve_loan(uuid, date, date)        to authenticated;
grant execute on function public.reject_loan(uuid)                     to authenticated;
grant execute on function public.return_loan(uuid)                     to authenticated;
grant execute on function public.update_loan_dates(uuid, date, date)   to authenticated;
grant execute on function public.set_member_active(uuid, boolean)      to authenticated;
grant execute on function public.get_admin_stats()                     to authenticated;
