# LDBM — Planning Perbaikan Connection Lifecycle & Manajemen Config

## 1. Analisa Masalah Saat Buka-Tutup Aplikasi
Saat ini konfigurasi koneksi disimpan di `localStorage` WebView2 (tanpa password) dan password dititipkan ke `keyring`. Beberapa penyebab error saat buka-tutup aplikasi:
1. **Storage WebView2 (`localStorage`):** Kurang andal untuk aplikasi desktop dibanding penyimpanan native di `%APPDATA%/ldbm/` (SQLite).
2. **Tidak Ada Manajemen Koneksi:** Belum ada tombol **Edit Config**, **Reconnect**, **Duplicate**, atau **Delete**, sehingga jika host/port/password berubah atau credential tidak terbaca, user tidak bisa memperbaikinya tanpa membuat koneksi baru.
3. **Koneksi Idle Putus / Timeout:** Server PostgreSQL/MySQL memutus koneksi idle; butuh tombol **Reconnect** cepat dan auto-retry saat koneksi terputus.
4. **SSL/TLS Mode:** Banyak database cloud (Supabase, Neon, RDS, Railway) mewajibkan TLS (`sslmode=require`), sedangkan `PostgresEngine` saat ini masih menggunakan `NoTls`.

---

## 2. Rencana Implementasi (Milestone 9 — Reliable Connection Manager)

### A. Persistent Storage di Rust (`connections` table di `history.db` / `ldbm.db`)
- Pindahkan penyimpanan daftar koneksi ke SQLite native di `%APPDATA%/ldbm/ldbm.db` (dengan migrasi otomatis dari `localStorage` jika masih ada).
- Tambah command IPC:
  - `save_connection_config(config)` (insert / update config + simpan password ke Windows Credential Manager).
  - `list_connection_configs()` (ambil daftar koneksi tersimpan saat startup, plus flag `has_stored_password`).
  - `delete_connection_config(id)` (hapus config + hapus secret dari keyring).
- **Fallback Credential:** Jika `keyring` gagal menyimpan/membaca di sistem tertentu, berikan pesan yang jelas (*"Password belum tersimpan, klik Edit untuk memasukkan ulang"*), dan sediakan opsi **"Remember Password"** yang eksplisit.

### B. UI Manajemen Koneksi (Edit, Reconnect, Duplicate, Delete)
- **Sidebar Connection Item Actions:**
  - Ikon aksi muncul saat hover (atau menu): **Edit** (ikon pensil), **Reconnect** (ikon refresh), **Duplicate**, dan **Delete** (ikon trash).
- **`ConnectionModal` Mode Edit:**
  - Bisa dipakai untuk **Create** maupun **Edit** koneksi yang sudah ada (password tidak perlu diketik ulang jika tidak ingin diubah).
- **Top Header Reconnect:**
  - Tombol **Reconnect** langsung di sebelah badge koneksi aktif saat status terputus atau timeout.
- **Auto-Reconnect on Query:**
  - Jika koneksi terputus karena idle timeout server, `PostgresEngine` / `MysqlEngine` otomatis mencoba menyambung ulang sebelum melempar error.

### C. Fitur Tambahan Koneksi (Anti-Bloat)
1. **SSL / TLS Toggle (`Disable` / `Require`):** Dukungan `tokio-postgres-rustls` untuk PostgreSQL cloud (Neon, Supabase, RDS).
2. **Environment Border Guard:** Garis tipis merah di tepi atas editor saat terhubung ke `PROD` sebagai pengingat visual konstan.
3. **Auto-Connect Last Used (Opsional):** Checkbox *"Connect automatically on startup"* per koneksi.
4. **Built-in SSH Tunneling (`russh`):** Koneksi ke database private VPC lewat bastion host (opsional di tab SSH pada Connection Modal).
