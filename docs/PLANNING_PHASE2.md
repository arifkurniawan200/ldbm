# LDBM — Planning Phase 2 & 3 (Power Features, Tetap Super Lite)

Dokumen ini merinci rencana pengembangan fitur lanjutan tanpa mengorbankan target performa LDBM (**RAM < 80 MB**, **binary < 10 MB**, **cold start < 500 ms**).

---

## 1. Generate DDL (PostgreSQL, MySQL, SQLite)
- **Backend (`DatabaseEngine::get_table_ddl`):**
  - **SQLite:** Ambil langsung dari `SELECT sql FROM sqlite_master WHERE name = ?` + daftar `CREATE INDEX` terkait.
  - **MySQL/MariaDB:** Jalankan `SHOW CREATE TABLE \`schema\`.\`table\``.
  - **PostgreSQL:** Rekonstruksi DDL bersih dari `information_schema.columns`, `pg_constraint` (PK/FK/UNIQUE), dan `pg_indexes` (`indexdef`).
- **UI:** Tab **DDL** di panel kanan (sebelah *Row JSON* & *Structure*) dengan tombol **Copy DDL** dan **Open in SQL Tab**.

---

## 2. Lightweight ERD Viewer (Schema Active Only)
- **Prinsip Anti-Bloat:** Hanya memuat tabel & relasi Foreign Key pada **schema yang sedang aktif**, bukan seluruh database sekaligus, dan tanpa library diagram berat (pure SVG + pan/zoom ringan).
- **Backend (`DatabaseEngine::get_schema_relations`):**
  - **SQLite:** `PRAGMA foreign_key_list("table")` per tabel.
  - **PostgreSQL & MySQL:** Query `information_schema.key_column_usage` + `referential_constraints`.
- **UI:** Tab khusus **ERD** yang menampilkan card tabel (kolom + PK/FK badge), garis relasi 1:N, filter tabel, dan klik ganda tabel untuk membuka datanya.

---

## 3. Query Explain, Index Inspector & Index Advisor
- **Index Inspector:**
  - Tambah `list_indexes(schema, table)` di `DatabaseEngine` untuk menampilkan nama index, kolom, `UNIQUE`, dan tipe (`BTREE`/`HASH`).
  - Tombol cepat **+ Create Index** (generate template `CREATE INDEX CONCURRENTLY ...` / `CREATE INDEX ...`).
- **Visual Query Explain (`EXPLAIN`):**
  - Tombol **Explain** (`Ctrl+Shift+E`) di sebelah tombol **Run**.
  - **PostgreSQL:** `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`
  - **MySQL:** `EXPLAIN FORMAT=JSON`
  - **SQLite:** `EXPLAIN QUERY PLAN`
  - **Visualisasi & Advisor:** Render pohon eksekusi + bar persentase waktu per node, beri highlight merah/amber pada **Sequential Scan / Full Table Scan**, dan tampilkan saran pembuatan index otomatis jika ada filter/join pada tabel besar tanpa index.

---

## 4. Quick Result Chart (SVG Ringan, Zero Dependency)
- **Konsep:** Bukan BI tool berat—melainkan tab **Chart** di sebelah **Results** untuk langsung memvisualisasikan hasil query yang sudah ada di grid (maks. ~1.000–5.000 baris).
- **Tipe Grafik:**
  - **Bar Chart** (misal: total order per status / per hari).
  - **Line / Area Chart** (tren time-series).
  - **Pie / Donut** (proporsi kategori).
- **Implementasi:** Pure SVG + React (~0 KB tambahan ke bundle, tetap super cepat).

---

## 5. Fitur Tambahan Lainnya (Opsional / Roadmap)
1. **Built-in SSH Tunneling (`russh`):** Koneksi aman ke database private VPC langsung dari Connection Modal tanpa terminal terpisah.
2. **Parameterized Queries (`:id`, `:start_date`):** Pop-up input parameter otomatis sebelum query dijalankan.
3. **Lightweight Schema Diff:** Bandingkan daftar tabel, kolom, dan index antara koneksi `DEV` vs `STAGING`/`PROD` dan hasilkan script `ALTER TABLE`.
4. **SQL Server (MSSQL) Driver:** Menggunakan crate native Rust `tiberius`.

---

## Urutan Implementasi yang Disarankan
1. **Milestone 5:** Generate DDL + Index Inspector (`list_indexes` + `get_table_ddl`).
2. **Milestone 6:** Visual Query Explain (`EXPLAIN` parser + tree/bar view + Index Advisor).
3. **Milestone 7:** Quick Result Chart (SVG Bar/Line/Pie) + Lightweight ERD Viewer.
4. **Milestone 8:** Built-in SSH Tunnel (`russh`) & Schema Diff.
