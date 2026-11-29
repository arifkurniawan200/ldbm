# LDBM — Roadmap Lanjutan (Polish, Code Signing & Power Tools)

Berikut daftar fitur lanjutan yang masih bisa ditambahkan sesuai kebutuhan tim:

1. **Windows Authenticode Code Signing di CI:**
   - Saat ini `tauri.conf.json` sudah menyertakan `publisher: "QubaLabs"`.
   - Agar Windows SmartScreen & antivirus 100% langsung percaya tanpa peringatan *Unknown Publisher*, langkah berikutnya adalah menandatangani `.exe`/`.msi` menggunakan **Code Signing Certificate** (atau **Azure Trusted Signing**) di GitHub Actions via `signtool` / `TAURI_SIGNING_PRIVATE_KEY`.
2. **In-App Auto-Updater (`tauri-plugin-updater`):**
   - Cek rilis terbaru dari GitHub Releases dan update otomatis dari dalam aplikasi.
3. **Mock Data / Seeder Generator:**
   - Generate 100–10.000 baris dummy (nama, email, UUID, tanggal) ke tabel `DEV` untuk kebutuhan testing performa.
4. **Full Light-Mode Theme Polish:**
   - Saat ini `SqlEditor` sudah mendukung Light/Dark mode; langkah berikutnya menyempurnakan seluruh panel/grid agar mendukung Light Mode Windows 11 secara menyeluruh.
5. **Export ERD ke PNG / SVG:**
   - Tombol download langsung diagram ERD aktif ke file `.svg` atau `.png` untuk dokumentasi tim.
