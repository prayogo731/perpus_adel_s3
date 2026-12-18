/* =====================================================================
   PERPUSTAKAAN DIGITAL - auth.js
   Autentikasi (Supabase Auth), sesi, role, navbar, halaman login/register.
   ===================================================================== */

const Auth = {
  _profile: null,

  async getSession() {
    if (!db) return null;
    const { data } = await db.auth.getSession();
    return data.session;
  },

  /* Ambil profil user yang sedang login (role dibaca dari database) */
  async getProfile(force = false) {
    if (!db) return null;
    if (this._profile && !force) return this._profile;
    const session = await this.getSession();
    if (!session) return null;
    const { data, error } = await db
      .from('profiles')
      .select('id, full_name, email, avatar_url, role, is_active, created_at')
      .eq('id', session.user.id)
      .single();
    if (error) { console.error('Gagal memuat profil:', error); return null; }
    this._profile = data;
    return data;
  },

  dashboardUrl(profile) {
    return profile?.role === 'admin' ? 'dashboard-admin.html' : 'dashboard-member.html';
  },

  /* Lindungi halaman. role: 'admin' | 'member' | undefined (semua yang login) */
  async requireRole(role) {
    const profile = await this.getProfile();
    if (!profile) {
      location.replace('login.html?redirect=' + encodeURIComponent(location.pathname.split('/').pop() + location.search));
      return null;
    }
    if (!profile.is_active) {
      await this.logout('Akun Anda dinonaktifkan. Hubungi admin perpustakaan.');
      return null;
    }
    if (role && profile.role !== role) {
      UI.toast('Anda tidak memiliki akses ke halaman tersebut.', 'error');
      setTimeout(() => location.replace(this.dashboardUrl(profile)), 700);
      return null;
    }
    return profile;
  },

  async logout(message) {
    try { await db.auth.signOut(); } catch (e) { console.error(e); }
    this._profile = null;
    location.replace('login.html' + (message ? '?msg=' + encodeURIComponent(message) : ''));
  },

  /* Navbar publik: tampilkan login atau nama user */
  async initNav() {
    const slot = document.getElementById('navAuth');
    if (!slot || !db) return;
    const profile = await this.getProfile();
    if (!profile) {
      slot.innerHTML = '<a class="btn btn-sm" href="login.html">Login</a>';
      return;
    }
    const avatar = profile.avatar_url
      ? `<img class="avatar" src="${UI.escape(profile.avatar_url)}" alt="Avatar">`
      : `<span class="avatar">${UI.escape(UI.initials(profile.full_name))}</span>`;
    slot.innerHTML = `
      <div class="nav-user">
        <a href="${this.dashboardUrl(profile)}" style="display:flex;align-items:center;gap:8px">
          ${avatar}<span class="muted" style="font-size:.85rem;color:var(--text)">${UI.escape(profile.full_name.split(' ')[0])}</span>
        </a>
        <button class="btn btn-sm btn-outline" id="navLogout" type="button">Keluar</button>
      </div>`;
    document.getElementById('navLogout').addEventListener('click', () => Auth.logout());
  },

  /* Hanya izinkan redirect ke halaman lokal yang aman */
  safeRedirect(target) {
    return /^[a-z0-9-]+\.html(\?[\w=&%.-]*)?(#[\w-]*)?$/i.test(target || '') ? target : null;
  },

  validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v); }
};

/* =====================================================================
   Halaman Login
   ===================================================================== */
function initLoginPage() {
  const params = new URLSearchParams(location.search);
  const alertBox = document.getElementById('authAlert');
  const loginForm = document.getElementById('loginForm');
  const forgotForm = document.getElementById('forgotForm');
  const resetForm = document.getElementById('resetForm');
  const title = document.getElementById('authTitle');
  const sub = document.getElementById('authSub');

  const showAlert = (msg, type = 'error') => {
    alertBox.className = `alert ${type}`;
    alertBox.textContent = msg;
    alertBox.classList.remove('hidden');
  };
  const clearAlert = () => alertBox.classList.add('hidden');

  const showMode = mode => {
    clearAlert();
    loginForm.classList.toggle('hidden', mode !== 'login');
    forgotForm.classList.toggle('hidden', mode !== 'forgot');
    resetForm.classList.toggle('hidden', mode !== 'reset');
    const texts = {
      login:  ['Masuk', 'Masuk ke akun perpustakaan Anda'],
      forgot: ['Lupa Password', 'Kami akan mengirim tautan reset ke email Anda'],
      reset:  ['Password Baru', 'Masukkan password baru untuk akun Anda']
    };
    title.textContent = texts[mode][0];
    sub.textContent = texts[mode][1];
  };

  if (params.get('msg')) showAlert(params.get('msg'), 'info');

  // Toggle lihat password
  document.querySelectorAll('.pw-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = btn.parentElement.querySelector('input');
      input.type = input.type === 'password' ? 'text' : 'password';
      btn.textContent = input.type === 'password' ? '👁️' : '🙈';
    });
  });

  document.getElementById('showForgot').addEventListener('click', e => { e.preventDefault(); showMode('forgot'); });
  document.getElementById('backToLogin').addEventListener('click', e => { e.preventDefault(); showMode('login'); });

  if (!db) return;

  // Sudah login? langsung arahkan (kecuali sedang reset password)
  const isRecovery = location.hash.includes('type=recovery');
  if (!isRecovery) {
    Auth.getProfile().then(p => { if (p && p.is_active) location.replace(Auth.dashboardUrl(p)); });
  }

  // Tautan reset password dari email
  db.auth.onAuthStateChange(event => { if (event === 'PASSWORD_RECOVERY') showMode('reset'); });
  if (isRecovery) showMode('reset');

  // Login
  loginForm.addEventListener('submit', async e => {
    e.preventDefault();
    clearAlert();
    const email = loginForm.email.value.trim();
    const password = loginForm.password.value;
    if (!Auth.validEmail(email)) return showAlert('Format email tidak valid.');
    if (!password) return showAlert('Password wajib diisi.');

    await UI.withLoading(loginForm.querySelector('button[type=submit]'), async () => {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) return showAlert(UI.errorMessage(error));
      const profile = await Auth.getProfile(true);
      if (!profile) return showAlert('Profil tidak ditemukan. Hubungi admin.');
      if (!profile.is_active) {
        await db.auth.signOut();
        return showAlert('Akun Anda dinonaktifkan. Hubungi admin perpustakaan.');
      }
      UI.toast(`Selamat datang, ${profile.full_name}!`, 'success');
      const redirect = Auth.safeRedirect(params.get('redirect'));
      setTimeout(() => location.replace(
        profile.role === 'admin' ? 'dashboard-admin.html' : (redirect || 'dashboard-member.html')
      ), 600);
    });
  });

  // Lupa password
  forgotForm.addEventListener('submit', async e => {
    e.preventDefault();
    clearAlert();
    const email = forgotForm.email.value.trim();
    if (!Auth.validEmail(email)) return showAlert('Format email tidak valid.');
    await UI.withLoading(forgotForm.querySelector('button[type=submit]'), async () => {
      const { error } = await db.auth.resetPasswordForEmail(email, {
        redirectTo: new URL('login.html', location.href).href
      });
      if (error) return showAlert(UI.errorMessage(error));
      showAlert('Jika email terdaftar, tautan reset password telah dikirim. Cek kotak masuk/spam.', 'success');
    });
  });

  // Password baru
  resetForm.addEventListener('submit', async e => {
    e.preventDefault();
    clearAlert();
    const pw = resetForm.password.value;
    const pw2 = resetForm.confirm.value;
    if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return showAlert('Password minimal 8 karakter dan mengandung huruf serta angka.');
    if (pw !== pw2) return showAlert('Konfirmasi password tidak cocok.');
    await UI.withLoading(resetForm.querySelector('button[type=submit]'), async () => {
      const { error } = await db.auth.updateUser({ password: pw });
      if (error) return showAlert(UI.errorMessage(error));
      UI.toast('Password berhasil diubah.', 'success');
      await db.auth.signOut();
      history.replaceState(null, '', 'login.html');
      showMode('login');
      showAlert('Password berhasil diubah. Silakan masuk dengan password baru.', 'success');
    });
  });
}

/* =====================================================================
   Halaman Registrasi
   ===================================================================== */
function initRegisterPage() {
  const form = document.getElementById('registerForm');
  const alertBox = document.getElementById('authAlert');

  const showAlert = (msg, type = 'error') => {
    alertBox.className = `alert ${type}`;
    alertBox.textContent = msg;
    alertBox.classList.remove('hidden');
  };

  document.querySelectorAll('.pw-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = btn.parentElement.querySelector('input');
      input.type = input.type === 'password' ? 'text' : 'password';
      btn.textContent = input.type === 'password' ? '👁️' : '🙈';
    });
  });

  if (!db) return;
  Auth.getProfile().then(p => { if (p) location.replace(Auth.dashboardUrl(p)); });

  const setErr = (name, msg) => {
    form.querySelector(`[data-err="${name}"]`).textContent = msg || '';
    form[name].classList.toggle('invalid', !!msg);
    return !msg;
  };

  form.addEventListener('submit', async e => {
    e.preventDefault();
    alertBox.classList.add('hidden');
    const name = form.full_name.value.trim();
    const email = form.email.value.trim();
    const pw = form.password.value;
    const pw2 = form.confirm.value;

    const ok = [
      setErr('full_name', name.length < 3 ? 'Nama minimal 3 karakter.' : ''),
      setErr('email', !Auth.validEmail(email) ? 'Format email tidak valid.' : ''),
      setErr('password', (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) ? 'Minimal 8 karakter, mengandung huruf dan angka.' : ''),
      setErr('confirm', pw !== pw2 ? 'Konfirmasi password tidak cocok.' : '')
    ].every(Boolean);
    if (!ok) return;

    await UI.withLoading(form.querySelector('button[type=submit]'), async () => {
      // Role TIDAK dikirim dari formulir. Trigger database selalu membuat 'member'.
      const { data, error } = await db.auth.signUp({
        email,
        password: pw,
        options: {
          data: { full_name: name },
          emailRedirectTo: new URL('login.html', location.href).href
        }
      });
      if (error) return showAlert(UI.errorMessage(error));

      // Supabase mengembalikan user tanpa identities jika email sudah terdaftar
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return showAlert('Email sudah terdaftar. Silakan login.');
      }
      if (data.session) {
        UI.toast('Registrasi berhasil!', 'success');
        setTimeout(() => location.replace('dashboard-member.html'), 700);
      } else {
        form.reset();
        showAlert('Registrasi berhasil! Cek email Anda untuk konfirmasi akun, lalu login.', 'success');
      }
    });
  });
}

/* Inisialisasi otomatis */
document.addEventListener('DOMContentLoaded', () => {
  const page = document.body.dataset.page;
  if (page === 'login') initLoginPage();
  if (page === 'register') initRegisterPage();
  if (document.getElementById('navAuth')) Auth.initNav();
});
