# Changelog HABIL SUPERAPP

Semua perubahan signifikan pada Habil SuperApp akan dicatat di file ini.

## [v1.68.5-stable] - 2026-12-01

- Faktur tanpa SP dapat dipindahkan ke Trash setelah pengurangan stok lewat Stok Opname terverifikasi. Trash hanya menarik sisa stok faktur yang masih ada; restore hanya mengembalikan jumlah yang ditarik oleh Trash. Pengaman pemakaian stok oleh nota tetap berlaku.
- Dialog hapus faktur menampilkan alasan penolakan dari server.

## [v1.68.4-stable] - 2026-11-22

- Dashboard memakai cache TanStack Query untuk insight (restock, dormant, pinjaman) dan detail nota harian. Pindah halaman lalu kembali dalam 5 menit tidak lagi memanggil ulang ketiga endpoint insight.
- Hasil ukur endpoint produksi dengan akun admin: restock 76 sampai 82 ms, dormant 63 sampai 71 ms, pinjaman 56 sampai 65 ms; paralel ketiganya 76 ms; detail nota harian 57 sampai 58 ms. Cache menghapus biaya itu pada kunjungan ulang.
- Cache dibersihkan saat login dan logout supaya data pengguna sebelumnya tidak terbawa di perangkat bersama.

## [v1.68.3-stable] - 2026-11-22

- Perbaiki cache aset produksi: `vercel.json` tidak lagi mengarahkan `/assets/*` ke `index.html`, dan aset ber-hash kini memakai `Cache-Control: public, max-age=31536000, immutable`. Kunjungan ulang tidak lagi melakukan revalidasi 304 untuk setiap file JS/CSS.

## [v1.68.2-stable] - 2026-11-22

- Redesign cetak A5/A6: Nota Penjualan muat sampai 10 barang (A5) dan 5 barang (A6) dalam satu halaman; Tanda Terima sampai 14 (A5) dan 10 (A6).
- Isi A5 9pt dan A6 8pt; ED/batch pindah ke kolom sendiri agar nama barang tidak memakan dua baris. Header, pelanggan, dan blok tanda tangan dirapatkan.
- Kelebihan barang tetap pindah halaman tanpa kehilangan baris, catatan, rekening, atau tanda tangan. Nama pelanggan dinormalkan agar tidak tercetak "Yth. Yth.".
- Refinement garis dan jarak: kolom "No" tidak lagi pecah, garis pemisah header tidak memotong teks, dan ada garis tipis penutup blok pelanggan. Tanda tangan A4 di bawah halaman; A5/A6 menempel setelah barang.

## [v1.68.1-stable] - 2026-11-22

- Pulihkan A5 dan A6 landscape untuk Nota Penjualan dan Tanda Terima. A4 tetap portrait.
- Rapikan tata letak A6 dan cegah pengulangan halaman saat tabel dan ringkasan tidak muat bersama. Pratinjau, unduhan, dan cetak memakai PDF yang sama.

## [v1.68.0-stable] - 2026-11-22

Integritas qty/satuan nota & faktur, UX pilih batch, dan alat audit data.

### Integritas data
- **Bug kelas "qty pcs × harga karton" ditutup di tiga lapis.** Server (`validateSaleItems` → `utils/salesItemIntegrity.js`) menolak item yang `subtotal ≠ qty × harga` (toleransi Rp 1) atau `qty_in_unit ≠ qty`; database mendapat constraint `sales_items_chk_subtotal`, `sales_items_chk_pack_qty`, `sales_items_chk_qty_positive`, `invoice_items_chk_pack_qty`, `invoice_items_chk_qty_positive` (migrasi idempotent `scripts/migrate-integrity-constraints.js`); dan audit terjadwal via `npm run audit:data`.
- **Faktur:** `validateInvoiceItems` menolak `quantity` vs `qty_in_unit` yang berbeda; detail faktur + ekspor CSV kini memakai qty satuan beli (`invoiceFormQuantity`) sehingga tidak lagi menampilkan qty base pcs seolah-olah karton.
- **Data historis dibersihkan** (backdoor DB, backup + revert tersedia): 49 baris nota yang tertukar qty/karton dipulihkan ke konvensi app (`qty` = base pcs, `qty_in_unit` = satuan jual), 21 nota direcompute gp sesuai rumus snapshot, HPP DUS NASI nota 0239 diisi 910 (estimasi nota 0244), batch 108 (−38) dikoreksi lewat opname, dan batch 154 HNA 0 diisi 48.733,33. Laba DB menjadi **68.837.664,09** (omzet 1.090.610.140).

### UX
- **Pilih batch di form nota**: batch siap jual dikelompokkan dan diurutkan ED terdekat (FEFO); batch stok habis/kedaluwarsa dipindah ke grup "Riwayat batch" yang tersembunyi sampai user menekan "Tampilkan batch historis". Batch yang sedang dipilih saat edit tetap tampil.

## [v1.67.24-stable] - 2026-09-29

Batch hardening hasil audit: keamanan (kebocoran error, sandi, lockout login, hak hapus), integritas data (transaksi + nomor dokumen), dan performa (query Inventory, cache frontend, indeks DB). **Belum dipush** — commit lokal sesuai instruksi owner.

### Keamanan
- **Pesan error internal tidak lagi bocor ke klien.** Sebelumnya ~147 titik memakai `res.status(500).json({ error: err.message })` sehingga pesan Postgres (nama tabel/kolom/constraint) terkirim ke browser — termasuk ke endpoint publik `POST /api/bugs`. Kini semua route memakai helper `backend/utils/serverError.js`: error yang disengaja (validasi/bisnis, punya `statusCode` < 500) tetap menyampaikan pesannya; error internal (kode Postgres / TypeError) hanya masuk log server dan di production dijawab "Terjadi kesalahan server". Termasuk jalur error delta faktur (`responseForDeltaError`).
- **Login tanpa bcrypt dihapus.** Fallback password plaintext (perbandingan `===` yang tidak konstan waktunya + auto-hash) dihapus; akun non-bcrypt kini ditolak dan dicatat untuk di-reset. Verifikasi: 4/4 akun sudah bcrypt.
- **Lockout login dipindah ke database** (tabel `login_attempts`, migrasi `20260930_024`). Sebelumnya disimpan di memori proses sehingga tidak berlaku lintas instance serverless & hilang saat cold start. Helper dibuat best-effort: bila tabel belum ada, login tidak ikut gagal.
- **Endpoint destruktif diberi `roleGuard('direktur','admin')`** (11 rute): hapus nota, hapus faktur, hapus faktur **permanen**, hapus batch, hapus produk, hapus customer, hapus distributor, hapus pinjaman, hapus toko/mapping marketplace. Role `pajak` (konsultan) tidak lagi bisa menghapus data.
- **`middleware/auth.js`**: token kedaluwarsa dibedakan ("Sesi berakhir, silakan login lagi") dan tidak lagi membanjiri error log; `JWT_SECRET` yang tidak diset kini gagal eksplisit (500), bukan menyamar sebagai token invalid.

### Integritas data / logic
- **`PUT /inventory/batches/:id` dibungkus transaksi** (`SELECT … FOR UPDATE` → update → audit → sinkron snapshot nota). Sebelumnya 3+ statement jalan terpisah sehingga gagal di tengah bisa meninggalkan batch terubah tanpa jejak audit; audit log yang dulu fire-and-forget kini ikut transaksi.
- **Generator nomor dokumen diperkuat** (`utils/docNumbers.js`): (1) `pg_advisory_xact_lock` per jenis dokumen sehingga dua pembuatan dokumen bersamaan tidak lagi bertabrakan di unique index (dulu bisa error 500 ke operator); (2) perhitungan MAX memakai `SUBSTRING` + filter regex sehingga nomor tak berpola (mis. input manual) tidak lagi menggagalkan pembuatan dokumen; (3) baris counter yang belum ada mulai dari MAX+1, bukan 1, supaya nomor tidak bertabrakan.
- **`POST /marketplace/sku-map` dibungkus transaksi** (kamus SKU + katalog toko) — mapping tidak lagi bisa tersimpan setengah.

### Performa
- **`GET /inventory/products` ditulis ulang** dari 4 `LEFT JOIN LATERAL` + subquery `json_agg` menjadi CTE agregat sekali jalan. Terukur pada data nyata (85 produk, 319 batch): **exec 8,1 ms → 1,5 ms**, pemindaian `inventory_batches` 5 → 1, dan **hasil identik 85/85 produk untuk semua kolom** (diverifikasi query lama vs baru).
- **Indeks baru** (migrasi `20260930_024`): `purchase_order_items(po_id)` (detail SP) dan `inventory_batches(product_id, expired_date)` (FEFO).
- **Cache frontend**: master data (produk, customer, distributor, daftar harga, pengaturan cetak, counter) kini `staleTime` 10 menit (dari 60 detik) — pindah-pindah tab tidak lagi memicu rentetan refetch ke Neon; mutasi tetap memaksa data segar lewat invalidasi eksplisit.

### Diverifikasi
- Backend: seluruh `npm test` lulus (exit 0) termasuk expiry contract 67/67, schema-boundary dengan migrasi 024, dan HTTP smoke (guard read-only diperluas khusus tabel `login_attempts`).
- Frontend: **316 lulus / 1 skip** (32 berkas) + Vite build lulus.
- Query produk: perbandingan hasil lama vs baru identik (85/85 baris, semua kolom; juga identik untuk pencarian q="a"/"tropicana"/kosong).
- Migrasi 024 diterapkan: tabel `login_attempts` + 3 indeks terverifikasi ada.

### Ronde 2 — audit-diri + tindak lanjut (masih v1.67.24, belum dipush)
- **P0 tertangkap sebelum rilis: generator nomor dokumen.** `SUBSTRING(order_number FROM $1)` tanpa `::int` membuat PostgreSQL memilih varian REGEX, sehingga MAX nomor ngawur dan nomor dokumen bisa bertabrakan (uji nyata: dihasilkan `...015` padahal nomor aktif `...128`). Diperbaiki dengan `$1::int`; dibuktikan lewat pemanggilan fungsi asli ke DB dalam transaksi yang di-ROLLBACK → `...129, ...130, ...131` unik & berurutan, tanpa sisa baris. Penjaga: contract test statis `scripts/test-sql-param-contract.js` (ikut `npm test`) + test live opsional `npm run test:db:docnumbers`.
- **Konflik lock tidak lagi menggantung.** `SET LOCAL lock_timeout = '5s'` pada edit nota & edit batch (dua urutan lock berlawanan), dan `sendServerError` memetakan `40P01`/`55P03` → **409 "Data sedang dipakai proses lain. Coba lagi sebentar."**
- **Audit edit batch memakai SAVEPOINT.** Audit ikut transaksi (tidak ada "data berubah tapi audit hilang") tetapi kegagalan tabel audit tidak lagi memblokir edit batch yang sah.
- **Lockout login dirapikan.** Baris `login_attempts` yang basi (> 1 hari) dibersihkan saat ada login sukses.
- **Status skema terlihat.** `GET /api/health` menyertakan `schema.ok/expectedLatest/latestApplied`; `server.js` mencatat `[schema] TERTINGGAL` saat boot. (Import `app.js` tetap tidak menyentuh DB — invarian yang dijaga test.)
- **Logging & error handling.** `sendServerError` menulis log JSON satu baris (mudah dicari/dialertkan di Vercel), ada error handler global Express 5 + log `unhandledRejection`; pesan `roleGuard` kini berbahasa Indonesia.
- **UI mengikuti hak akses.** Hook baru `useCanDelete` (peran `direktur`/`admin`) menjaga tombol/aksi hapus pada Nota, Faktur (+ permanen), Produk, Batch, Customer, Distributor; bila peran tidak diketahui, UI fail-open dan backend tetap penjaga sebenarnya (403).
- **Dependency:** `npm audit` **0 kerentanan** di backend & frontend (sebelumnya 1 moderate masing-masing).

### Catatan
- Belum dipush (commit lokal saja sesuai instruksi owner).
- Diverifikasi lewat pemanggilan langsung ke DB untuk SQL baru (nomor dokumen, status skema) — bukan hanya test dengan mock.
- Belum dikerjakan (sengaja, butuh keputusan atau risikonya besar): migrasi token JWT dari `localStorage` ke cookie httpOnly, batching N+1 tulis nota/faktur, memindahkan item list dari payload daftar, cache agregat dashboard, file base64 marketplace ke object storage.
- Risiko kecil yang diterima sadar: potensi deadlock antara edit nota dan edit batch (kini dibatasi `lock_timeout` + dijawab 409), dan rate-limit API umum yang masih per-instance.

## [v1.67.23-stable] - 2026-09-29

### Diperbaiki
- **P0 — input ED di form Faktur Pembelian sama sekali tidak tersimpan (bulan maupun tanggal lengkap).** Baris item form faktur dirender komponen `InvoiceModal`, yang menerima `items`/`updateItem` sebagai prop dan **tidak punya `setItems`**; handler ED di sana memanggil `setItems(...)` sehingga setiap perubahan ED melempar `ReferenceError` dan nilainya kembali kosong (keluhan "ED tidak bisa diisi/select"). Sekarang handler memakai `updateItem(idx, "expired_date", …)` + `updateItem(idx, "expired_date_precision", …)`. Ditambah test regresi `InvoiceModal.expiry.test.jsx` (4 kasus: pilih bulan, tanggal lengkap, tampil bulan tersimpan, ED legacy tetap utuh) yang **gagal pada kode lama**.
- **Audit setter se-aplikasi.** Pemindaian statis seluruh komponen (`src/**/*.jsx`) untuk setter yang dipakai tapi tidak ada di scope: hanya satu ditemukan (bug ED di atas); sisanya false positive (fungsi lokal/API/DOM). Empat pemakai `ExpiryInput` lain (Stok Masuk, Edit Batch, Surat Pesanan, Pinjaman) terverifikasi memakai setter state yang valid.
- **Mode bulan tidak lagi bergantung picker bawaan browser.** `<input type="month">` diganti **dua dropdown eksplisit: Bulan (Jan–Des) + Tahun** (tahun−3 s/d tahun+12, ditambah tahun dari nilai lama) agar pengisian deterministik dan cepat.
- **Nilai bulan tidak pernah ter-render kosong.** Bila data berbentuk `YYYY-MM` tetapi metadata presisi hilang (data lama/draft), input otomatis dibuka dalam mode bulan; sebelumnya bisa jatuh ke mode tanggal dan tampil kosong.
- **Urutan pengisian bebas.** Memilih tahun lebih dulu lalu bulan (atau sebaliknya) tetap menghasilkan `YYYY-MM`; mengosongkan dropdown bulan mengembalikan nilai ke kosong (NULL).

### Diverifikasi
- `ExpiryInput` 15/15 (termasuk tahun-dulu-lalu-bulan, nilai bulan tanpa metadata, penghapusan) dan `InvoiceModal` 4/4; seluruh suite frontend **316 lulus / 1 skip** (32 berkas); Vite build lulus; checker versi lulus `v1.67.23-stable`; seluruh `npm test` backend tetap lulus (expiry contract 67/67). **Tanpa perubahan backend/DB** pada batch ini (migrasi 023 tetap seperti v1.67.22), dan tanggal lama `dd/mm/yyyy` tidak tersentuh (dibuktikan test legacy + hash data).

## [v1.67.22-stable] - 2026-09-29

### Ditambahkan
- **Presisi ED bulan/tahun (dual precision) di seluruh alur.** Input ED kini punya pilihan "Bulan/tahun" atau "Tanggal lengkap" (`ExpiryInput`). `YYYY-MM` disimpan sebagai DATE akhir bulan kalender (kabisat: `2028-02` → `2028-02-29`) plus metadata presisi `month`; tanggal lengkap legacy tetap disimpan apa adanya dengan presisi `day`. Dipakai di Stok Masuk, Edit Batch, Surat Pesanan, Faktur Pembelian, dan Pinjaman Produk.
- **Migrasi `20260929_023_expiry_precision`.** Enam kolom presisi nullable di 5 tabel (`inventory_batches`, `invoice_items`, `sales_items`, `loan_items`, `sales_adjustment_items`) + CHECK nilai hanya `day`/`month`. **Tanpa backfill** — jumlah dan hash tanggal lama identik sebelum/sesudah migrasi (319 batch, 247 invoice item, 564 sales item, 1 loan item).
- **Snapshot presisi ikut terbawa** ke delta/hash/preview faktur, audit adjustment, tampilan PDF/preview/WA (ED bulan tampil `Sep 2027`, tanggal lengkap tampil penuh), dan konversi pinjaman→nota.

### Diperbaiki
- **P0 — edit nota bisa menimpa ED historis baris lain.** `PUT /api/sales/:id` kini mencocokkan identitas item lebih dulu: ID item eksplisit wajib milik nota itu, unik, dan produknya sama; baris tanpa ID (client lama) hanya dicocokkan lewat posisi (saat jumlah baris sama) atau snapshot asal yang unik — bila ambigu permintaan ditolak `400` sebelum COMMIT. FE ikut mengirim `id` item + flag `selected_batch_changed`, sehingga memilih batch yang sama / memperbarui HPP tidak lagi dianggap "ganti batch".
- **Presisi hilang di dua endpoint.** Detail Surat Pesanan (`received_batches`) dan daftar batch per produk (Inventory) kini mengembalikan `expired_date_precision` — sebelumnya kolom tidak ikut di-SELECT sehingga faktur dari SP jatuh ke mode tanggal lengkap.
- **Hidrasi batch saat Edit Nota tidak lagi menebak.** Pencocokan nama+ED kini precision-aware (legacy `day` tidak lengket ke batch `month` dengan DATE sama) dan pencocokan nama saja hanya dipakai bila nomornya unik; nomor batch kembar membiarkan picker kosong alih-alih memilih acak.
- **Penting saat deploy:** kode ini membaca kolom presisi baru, jadi migrasi 023 harus sudah diterapkan sebelum backend baru melayani permintaan (sudah diterapkan di DB produksi 29 Sep 2026 14:10 UTC). Bila belum, daftar produk/batch akan error dan Inventory tampak kosong.

### Diverifikasi
- `backend/scripts/test-expiry.js` 67/67 lulus dan seluruh `npm test` backend lulus (exit 0).
- Unit `ExpiryInput` 13/13 dan `SalesOrderList` (identitas/intent/payload edit nota) 13/13 lulus.
- Migrasi 023 dijalankan dengan `pg_dump` backup lebih dulu (`~/Downloads/habil-db-backup-pre-023-20260929.dump`); 6 kolom + 6 CHECK terpasang; audit pasca-migrasi: 0 orphan item, 0 transaksi DB menggantung, 0 baris presisi tidak valid.
- Catatan: `InvoiceList.expiry.test.jsx` di-skip — mounting `<InvoiceList/>` di jsdom membuat proses spin 100% CPU (terbukti juga pada render tanpa modal/data, jadi bukan akibat fitur ini; komponen belum pernah punya test render). Kontrak PO→faktur diverifikasi lewat test backend + wiring prefill/payload yang ditelusuri langsung.

## [v1.67.21-stable] - 2026-09-26

### Diubah
- **Preview Live form Buat/Edit Nota memakai bahasa desain baru, setara PDF.** Panel preview kini monokrom (tinta untuk teks utama, abu untuk metadata, headFill/zebra untuk tabel), memakai mark "H" resmi sebagai satu-satunya aksen, kolom "Harga Satuan", baris "Estimasi Berat Paket", label NOTE bertinta (bukan merah), dan kepala dokumen logo + identitas persis seperti PDF.
- **Surat Pesanan (PDF + preview form Buat/Edit) memakai format baru dengan logo.** Header dua kolom (logo + identitas perusahaan / judul + No. SP + tanggal + estimasi tiba), tabel headFill/zebra tanpa harga, catatan abu, tanda tangan aman multi-halaman, footer rapi. PDF SP kini membawa mark H (sebelumnya tanpa logo) dan judul metadata `SP_<nomor>`.
- **Nama file saat menyimpan PDF dari dialog cetak mengikuti nomor nota.** Judul metadata PDF diset ke nama file (`Nota_HSB-…`, `TT_…`) untuk A4/A5/A6 sehingga "Simpan sebagai PDF" dari dialog cetak tidak lagi menawarkan nama UUID blob URL; tombol Unduh PDF tetap seperti sebelumnya.
- **Status cetak kini terlihat persisten.** Panel Opsi Cetak menampilkan chip "Sudah dicetak" (langsung muncul setelah operator menandai, tanpa tutup-buka modal) dan daftar nota menampilkan badge "✓ Sudah dicetak" di kolom nomor; teks prompt unduh diperjelas menjadi "PDF sudah diunduh…".
- **Daftar nota: teks tidak lagi terpotong dua baris.** Nomor nota (mis. `HSB-NOTA-2609054`), tanggal, nama customer, dan baris "Jatuh Tempo Pembayaran" kini masing-masing utuh satu baris (no-wrap); tabel menggeser horizontal di layar sempit alih-alih memotong teks.
- **Perbaikan pasca-review owner — header SP anti-tabrakan + logo ter-center.** Pada cetak A6, nama perusahaan sebelumnya menimpa judul "SURAT PESANAN" (berakhir 77,1 mm vs judul mulai 70,1 mm). Kini nama perusahaan & judul menyesuaikan lebar kolomnya (fit-to-width, A4/A5/A6) sehingga tidak mungkin bertumpuk, dan logo mark H ter-center vertikal terhadap blok identitas — di PDF maupun preview. Preview SP juga disamakan dengan PDF untuk qty satuan pack (qty_in_unit + sub-line "= X pcs").
- **Tab Penjualan/Pinjaman kini sinkron dua arah dengan URL.** Klik tab mengubah URL (`/sales` ↔ `/sales?tab=pinjaman`) — sebelumnya `pageTab` hanya membaca `?tab=pinjaman` satu arah dan tombol tab tidak mengubah URL, sehingga sidebar (pencocokan `pathname + search`) tetap menyorot "Pinjaman Produk" walau tab "Penjualan" sedang aktif. Navigasi dari banner Dashboard (state `loanTab`) juga menormalkan URL.
- **Preview nota berbentuk lembar landscape seperti hasil cetak.** Live Preview (Pengaturan Cetak) dan Preview Live (form Buat/Edit Nota) kini memakai rasio kertas 210:148 — konsisten dengan orientasi cetak A5/A6 `generateNotaPDF` — dengan blok bawah menempel ke dasar lembar (catatan kiri, bank tengah, tanda tangan kiri/kanan, footer dasar); kolom sempit dapat digeser kiri/kanan alih-alih memaksa tata letak portrait.
- **Form Pengaturan Cetak lebih lega.** NAMA TOKO dan ALAMAT satu baris penuh (nilai panjang tidak terpotong), ALAMAT 2 baris; deskripsi Live Preview diperjelas (lembar landscape, sama dengan hasil cetak).
- **Modal Changelog Dashboard rapi di layar sempit.** Baris versi membungkus (`flex-wrap`) dan kolom tanggal tidak lagi terpotong (`whitespace-nowrap`).
- **Fix regresi parse daftar Invoice & Pembelian.** Satu `</div>` berlebih di penutup panel filter membuat halaman gagal render; dihapus.
- **Checker versi ikut rebrand.** Assertion label login tidak lagi menuntut teks "HABIL SUPERAPP" — cukup versi stabil terkini.

### Diverifikasi
- Frontend lulus 204/204 test (27 berkas) termasuk test baru `NotaPreview.test.jsx`, `SPPreview.test.jsx`, `generateSPPDF.test.js`, judul metadata PDF di `salesDocumentPdfSource.test.js`, chip status di `PdfPreviewPanel.test.jsx`, serta regresi header SP anti-tabrakan (`computeSpHeaderMetrics`, A4/A5/A6); production build Vite lulus; version checker `v1.67.21-stable` lulus; `git diff --check` bersih. Batch ronde 2 (26 Sep, lokal) diverifikasi ulang setelah fix tab↔URL, lembar landscape preview, kerapian form Pengaturan Cetak, modal Changelog, dan fix parse daftar Invoice: frontend 204/204 (27 berkas), Vite build, checker, `git diff --check` — semuanya lulus.
- Di-push/dideploy **27 September 2026** (fast-forward `main` → Vercel auto-deploy). Tidak ada perubahan database/migrasi di batch ini.

## [v1.67.20-stable] - 2026-09-27

### Diperbaiki
- **P0 — "Buat Nota Baru" selalu gagal di produksi dengan `invalid input syntax for type date: "final"`.** Statement `INSERT INTO sales_orders` (POST `/api/sales`) menaruh literal `'final'` di posisi nilai terakhir padahal kolom `status` ada di posisi ke-26 — PostgreSQL lalu menugaskan `'final'` ke kolom DATE `tax_invoice_date` dan seluruh snapshot formal (buyer_*, ppn_rate, tax_invoice_*) bergeser satu kolom. Literal `'final'` kini tepat di posisi kolom `status`, snapshot formal menyusul setelahnya. Bug diperkenalkan commit `e165485` (persist legal/procurement snapshots) yang sudah ter-deploy bersama v1.67.19. Tidak ada data korup — INSERT gagal sebelum menulis; jalur edit nota dan konversi pinjaman→nota memakai statement terpisah yang sudah benar sehingga tidak terpengaruh.
- **Contract test baru `backend/scripts/test-sales-insert-contract.js`** menjaga paritas kolom↔value dan posisi literal `'final'` pada INSERT create nota (statis, tanpa DB) — ikut berjalan di `npm test`.

### Diverifikasi
- Repro statement di dalam `BEGIN..ROLLBACK` terhadap DB target: versi lama memberi error identik dengan laporan produksi; versi terkoreksi menyimpan `status='final'` dan seluruh kolom formal di posisi benar (read-back di dalam transaksi, tidak ada data tertulis).
- Contract test dibuktikan **gagal pada kode lama** sebelum fix dan **lulus setelah fix**. Backend `npm test` lulus seluruh skrip (21 + 4 + 16 + 25 + 43 checks, schema boundary, dan contract baru); frontend **192/192 test (24 berkas)** + Vite production build lulus; checker versi `v1.67.20-stable` lulus; `git diff --check` bersih.

### Catatan
- Hotfix di-push langsung ke `main` (jalur cepat prod P0). Batch "ronde 2" (`feat/official-sales-documents`) tidak ikut push dan telah di-renumber menjadi `v1.67.21-stable` di branch lokal tersebut — siap di-merge setelah review owner.

## [v1.67.19-stable] - 2026-09-23

### Diperbaiki
- **Simpan Pengaturan Cetak tidak lagi menghapus kunci `nota_layout` yang tidak diedit.** Payload simpan kini menggabungkan layout asli dari server dengan 8 field form, sehingga kunci seperti `npwp` (seed migrasi 022), `email`, dan kunci lain di luar form tidak lagi terhapus — dokumen tidak jatuh ke hardcode NPWP.
- **PPN 0% dan tarif pecahan tampil sesuai snapshot.** `resolveVatRate` membedakan `0` eksplisit dari kosong/legacy (fallback 11% hanya untuk `null`/`undefined`/`''`/invalid), dan label tarif tidak lagi dibulatkan ke bilangan bulat — 11,5% tampil "11,5%", bukan "12%".
- **Judul dokumen mengikuti ukuran.** A4 memakai "FAKTUR PENJUALAN / SALES INVOICE", A5/A6 memakai "NOTA PENJUALAN" (termasuk header lanjutan) — sebelumnya satu konstanta untuk semua profil.
- **Validasi total kini berbasis item, bukan identitas aljabar.** Total dokumen dibandingkan dengan jumlah baris item (qty mengikuti semantik model — `qty_in_unit ?? qty` × harga satuan) + ongkir + biaya; total nol/negatif/bukan angka dan total yang tidak cocok dengan jumlah item memblokir unduh & cetak — termasuk saat `ppn_excluded` aktif (sebelumnya seluruh blok dilewati). Split DPP/PPN tetap dilewati saat `ppn_excluded`.
- **Pengaturan Cetak tidak bisa lagi menimpa pengaturan tersimpan saat muat gagal.** Jika GET gagal atau respons tidak memuat `nota_layout`, form tidak dirender (mencegah simpan form kosong), muncul panel error + tombol "Coba lagi", dan Simpan nonaktif sampai layout berhasil dimuat.
- **Kegagalan render kanvas di preview PDF kini terlihat + bisa diulang.** Halaman yang gagal dirender menampilkan pesan error + tombol "Coba lagi" (render ulang tanpa membangun blob baru); unduh & cetak tetap aktif karena memakai blob, bukan kanvas.
- **Aksi cetak/unduh & prompt konfirmasi kini terikat pada nota dan sesi modal.** Hook baru `useSalesPrintFlow` menyimpan guard sinkron (`sessionRef`/`busyRef`/`savingRef`) sehingga hasil async dari sesi lama — mis. cetak nota A selesai setelah operator menutup modal dan membuka nota B — tidak lagi memunculkan prompt untuk nota B, tidak melepas `busy` sesi baru, dan tidak mengirim PATCH untuk nota yang salah; menutup modal mengakhiri sesi berjalan.
- **PATCH status cetak yang gagal tidak lagi menghilangkan konfirmasi.** Prompt "Ya, tandai"/"Tidak" dipertahankan saat penyimpanan status gagal sehingga "Ya, tandai" bisa dicoba ulang tanpa mengunduh ulang; klik ganda "Ya, tandai" hanya mengirim satu PATCH (guard `savingRef` + tombol nonaktif selama menyimpan).
- **Canvas 2D tidak tersedia kini menjadi kegagalan preview yang terlihat + bisa diulang.** Cabang `getContext('2d')` yang mengembalikan `null` tidak lagi meninggalkan kanvas kosong tanpa penjelasan — muncul pesan "canvas 2D tidak tersedia" + tombol "Coba lagi", sementara unduh & cetak tetap aktif karena memakai blob.

### Diubah
- **Renderer lama (A5/A6, tanda terima, pinjaman) memakai bahasa visual baru.** Aksen biru diganti tinta monokrom dan mark "H" resmi (`frontend/public/habil-mark.svg`, dirasterisasi saat runtime agar bisa dipakai jsPDF) sebagai satu-satunya aksen identitas; ukuran font A6 disesuaikan (7 → 7.5). Perubahan visual yang disengaja pada semua cetakan jalur lama.
- **Tanda terima mendapat validasi konten.** `validateSalesDocument` untuk `type: 'terima'` memblokir dokumen tanpa item dan item dengan qty ≤ 0/non-numerik.
- **Modal Opsi Cetak tidak bisa ditutup saat penyimpanan status cetak berjalan.** Escape dan tombol X ditahan (`closeSession` menolak saat `savingRef` aktif) agar konfirmasi retry PATCH tidak hilang di tengah proses.
- **Migrasi 022 kompatibel `print_settings.setting_value` bertipe TEXT maupun JSONB.** DB lama menyimpan `setting_value` sebagai TEXT (bukan JSONB seperti definisi migrasi 014), sehingga merge NPWP memakai blok `DO` yang memilih operator sesuai tipe kolom aktual; seed flag memakai literal teks yang valid untuk keduanya.

### Ditambahkan
- **Preview PDF aktual di modal Opsi Cetak.** Satu modul sumber (`buildSalesDocumentPdf`) menghasilkan blob yang sama untuk preview, unduh, dan cetak; preview merender via `pdfjs-dist` (lazy) dengan canvas, toolbar ukuran/zoom/fit, navigasi halaman, jumlah halaman selalu terlihat, state loading/error + "Coba lagi", dan tata letak responsif (target sentuh ≥44px, akses keyboard).
- **Panel validasi sebelum cetak.** Pemeriksaan nomor nota, kelengkapan identitas A4, jatuh tempo, panjang referensi pengadaan, jumlah item vs ukuran, dan konsistensi nominal. Ketidakkonsistenan nominal serta data wajib A4 memblokir unduh dan cetak; peringatan lain bersifat informatif.
- **Status cetak diputuskan operator secara eksplisit.** Unduh dan cetak tidak lagi menandai nota `sudah_dicetak` otomatis; setelah sukses muncul prompt "Ya, tandai" / "Tidak", dan hanya "Ya, tandai" yang menyimpan status.
- **Helper cetak anti-macet `printBlobInIframe`.** Cetak via iframe tersembunyi dengan timeout 10 detik, handler `onerror`, fallback popup, dan pembersihan iframe + revoke blob URL di semua jalur; pesan gagal spesifik per penyebab (timeout, gagal muat, popup diblokir, dialog gagal).

### Catatan
- Flag `documents_renderer_v2` **masih `false`** — A5/A6 tetap memakai renderer lama sampai paritas terbukti; `terima` tetap di renderer lama, nota hasil konversi pinjaman ikut jalur lama selama flag masih `false` (A4 nota selalu renderer baru).
- **Migration 022 sudah dijalankan ke database target pada 26 Sep 2026** (backup penuh `pg_dump` lebih dulu, 1 applied / 21 skipped), dengan verifikasi read-only: 20/20 kolom `sales_orders`, 8/8 kolom `customers`, `nota_layout.npwp` ter-seed, flag `documents_renderer_v2` tetap `false`. Urutan rollout, audit penulis kolom baru, verifikasi read-only, dan rollback ada di `docs/superpowers/notes/2026-09-22-migration-022-rollout.md`.
- Panel "Preview Live" di form (draft HTML saat mengetik) belum diganti PDF — keputusan pemilik.
- Verifikasi visual PDF (layout, halaman, ukuran) tetap manual oleh Harun.

### Diverifikasi
- Frontend lulus **192/192 test (24 berkas)** termasuk test baru fase 2–4 dan batch final (PrintSettings anti-timpa, PPN snapshot, PdfPreviewPanel prompt status + retry kanvas + kanvas 2D null, validasi total item-based + `terima`, `printBlobInIframe`, race sesi/retry PATCH/anti klik ganda `useSalesPrintFlow`, logo `habil-mark`); production build Vite lulus. Backend lulus 21 delta unit checks, 4 delta confirmation checks, 16 delta safety checks, 13 schema boundary checks, 25 HTTP smoke checks, dan 43 adjustment hardening checks. Version checker `v1.67.19-stable` lulus; `git diff --check` bersih.
- Migrasi 022 dijalankan 26 Sep 2026 setelah backup `~/Downloads/habil-db-backup-pre-022-20260923.dump` (1.64 MB): **1 applied, 21 skipped**; verifikasi read-only pasca-migrasi lulus (kolom 20/20 + 8/8, `npwp` ter-seed, flag `false`). Verifikasi visual aplikasi pasca-deploy tetap manual oleh owner.

## [v1.67.18-stable] - 2026-09-22

### Ditambahkan
- **Model dokumen penjualan kanonis.** Satu fungsi `buildSalesDocumentViewModel` di `frontend/src/utils/documents/` kini menjadi sumber tunggal isi dokumen; renderer tidak lagi menyusun data sendiri-sendiri. Disertai 30 ekspektasi golden (fixture × format A4/A5/A6) dan test paritas antar-ukuran.
- **Renderer monokrom A4/A5/A6.** Engine baru menggambar Faktur Penjualan A4 resmi, nota bisnis A5, dan nota operasional ringkas A6 dengan tema monokrom, profil informasi per ukuran, serta pagination yang menjaga blok tanda tangan tetap di halaman terakhir.
- **A4 "Faktur Penjualan" di Opsi Cetak.** Format A4 kini dapat dipilih dengan default mengikuti konteks: data formal → A4, customer bertipe `toko` → A6, selain itu A5. Nota `terima` tetap memakai renderer lama; nota hasil konversi pinjaman bertipe `nota` sehingga A4 memakai engine baru dan A5/A6 mengikuti flag.
- **Kolom legal & pengadaan (additive).** Migration `20260922_022_sales_document_legal` menambah kolom legal/pengadaan pada `customers` dan `sales_orders`, snapshot `ppn_rate`, seed NPWP di `nota_layout`, dan flag `documents_renderer_v2` di print_settings — tanpa backfill dan tanpa mengubah baris historis.
- **Field legal di form.** Form nota penjualan mendapat bagian collapsible "Dokumen Resmi (A4)"; master customer mendapat field legal (NPWP, NIK, entity type, alamat tagih/kirim, PIC, unit kerja).

### Diubah
- **NPWP pindah dari hardcode frontend ke print_settings.** Fallback frontend tetap ada bila setting belum tersedia.

### Catatan
- Routing renderer dikendalikan flag `documents_renderer_v2` (seed `{"enabled": false}`): A4 selalu memakai engine baru, sedangkan A5/A6 tetap memakai renderer lama sampai flag dinyalakan.
- Menyimpan nota lewat form kini selalu menulis snapshot `ppn_rate` eksplisit (default 0.11) — disengaja untuk jejak pajak dokumen resmi.
- Default A6 baru tercapai bila customer bertipe `Toko`; tanpa itu default jatuh ke A5.
- **Migration 022 belum dijalankan di database mana pun** pada saat commit rilis ini dibuat.
- Preview PDF aktual, panel validasi, dan cutover A5/A6 menyusul pada Plan 2.

### Diverifikasi
- Frontend lulus 87/87 test (16 berkas) termasuk golden renderer baru dan `generateNotaPDF.test.js` lama, plus production build Vite. Backend lulus 21 delta unit checks, 4 delta confirmation checks, 16 delta safety checks, 13 schema boundary checks, 25 HTTP smoke checks, dan 43 adjustment hardening checks. Tidak ada migration yang dijalankan saat validasi rilis ini.

## [v1.67.17-stable] - 2026-09-13

### Diperbaiki
- **Konfirmasi delta tidak lagi mengirim string kosong ke kolom tanggal.** Tanggal jatuh tempo, pembayaran, dan ED opsional kini disimpan sebagai SQL `NULL`; tanggal faktur tetap wajib dan seluruh tanggal divalidasi sebagai kalender `YYYY-MM-DD` sejak preview.
- **Jalur commit diaudit menyeluruh.** Update mapping, item, metadata batch, HNA batch, HNA master, saldo batch, PO, header, dan audit sekarang fail-closed bila target row tidak ditemukan atau berubah, sehingga transaksi tidak dapat terlihat sukses dengan write yang diam-diam terlewat.
- **Payload frontend dinormalisasi.** Form tidak lagi mengirim `""` untuk field tanggal opsional pada edit faktur.

### Diverifikasi
- Contract test commit lengkap lulus untuk tambah produk/stok, HNA, PO, header, audit, qty turun, koreksi metadata batch, dan ED kosong. Backend juga lulus 21 delta unit checks, 16 delta safety checks, 13 schema boundary checks, serta frontend production build. Tidak ada HTTP smoke test yang dijalankan pada validasi rilis ini.

## [v1.67.16-stable] - 2026-09-13

### Diperbaiki
- **Konfirmasi edit faktur delta kembali berfungsi.** Proses simpan kini membaca pembaruan mapping legacy dari struktur plan kanonis sehingga tombol Konfirmasi & simpan delta tidak lagi gagal dengan `plan.mappingUpdates is not iterable`.
- **Kontrak preview-ke-confirm dijaga regression test.** Safety suite memastikan hasil resolver yang dibuat saat preview dibaca dari lokasi yang sama saat transaksi konfirmasi dijalankan.

### Diverifikasi
- Backend lulus 21 delta unit checks, 15 delta safety checks, 13 schema boundary checks, 24 HTTP smoke checks, dan 43 adjustment hardening checks. Frontend lulus 43/43 test dan production build Vite.

## [v1.67.15-stable] - 2026-09-13

### Diperbaiki
- **Preview edit faktur legacy kembali berfungsi.** Resolver mutasi stok kini memakai flag `hasPostedStock` yang benar sehingga tombol Update Faktur tidak lagi gagal dengan `hasPosted is not defined` sebelum preview delta tampil.
- **Regression test runtime untuk mapping legacy.** Test baru menjalankan resolver terhadap faktur lama yang sudah memiliki mutasi stok dan memastikan line key dipetakan tanpa reference error.

### Diverifikasi
- Backend lulus 21 delta unit checks, 14 delta safety checks, 13 schema boundary checks, 24 HTTP smoke checks, dan 43 adjustment hardening checks. Frontend lulus 43/43 test dan production build Vite.

## [v1.67.14-stable] - 2026-09-13

### Diperbaiki
- **Kontrak bootstrap legacy diselaraskan dengan schema production.** Verifier dan SQL operator sekarang memeriksa `invoice_items.batch_number`, nama kolom yang dipakai Habil, bukan `batch_no`. Gagalnya preflight sebelumnya terjadi sebelum write dan telah di-roll back.

### Diverifikasi
- Schema boundary suite lulus kembali termasuk assertion eksplisit untuk `batch_number`. Migration production belum dijalankan pada saat release commit dibuat.

## [v1.67.13-stable] - 2026-09-13

### Diperbaiki
- **Legacy schema bootstrap aman.** Migration runner sekarang menolak database operasional yang memiliki schema aplikasi tetapi belum memiliki `schema_migrations`, sehingga 19 migration historis tidak dapat diputar ulang tanpa sengaja.
- **Bootstrap eksplisit untuk Neon legacy.** Jalur `--bootstrap-legacy` memverifikasi kontrak schema terlebih dahulu, mencatat baseline `001–019` sebagai metadata tanpa menjalankan fungsinya, lalu menerapkan hanya migration additive `020–021` dalam satu transaction ber-lock.
- **Paket SQL operator terjaga.** SQL manual untuk Neon memakai preflight schema, read-write guard, timeout, advisory lock, rollback atomik, dan verifikasi hasil. Tidak mengubah faktur, stok, batch, HNA, penjualan, atau purchase order lama.

### Diverifikasi
- Backend suite lulus: 21 delta unit checks, 13 delta safety checks, 13 schema boundary checks, 24 HTTP smoke checks, dan 43 adjustment hardening checks. Frontend test 43/43 dan Vite production build lulus. Migration production belum dijalankan pada saat release commit dibuat.

## [v1.67.12-stable] - 2026-09-12

### Diperbaiki
- **Edit faktur memakai delta inventory ledger.** Perubahan qty, produk, satuan, dan batch pada faktur yang stoknya telah diposting tidak lagi ditolak atau melakukan stock-in ulang. Sistem menyimpan mutasi awal, lalu menulis hanya selisih positif/negatif yang diperlukan.
- **Preview dan konfirmasi eksplisit sebelum stok berubah.** Operator meninjau dampak stok per batch, warning saldo minus, revaluasi HNA, dan dampak Surat Pesanan sebelum backend mengunci ulang data dan menyimpan dalam satu transaksi atomik.
- **Idempotency, audit, dan legacy safety.** Edit yang diulang tidak menggandakan stok; snapshot sebelum/sesudah dan delta dicatat. Faktur lama dengan mapping mutasi ambigu atau stok parsial diblokir aman tanpa write.
- **Schema additive untuk delta edit.** Migration `20260911_020` menambah metadata line/event dan audit event; `20260911_021` menjaga audit edit tetap ada setelah permanent delete. Tidak ada histori mutasi stok lama yang dihapus.

### Diverifikasi
- Backend delta unit, safety, schema boundary, HTTP smoke, dan hardening suite lulus. Frontend test serta production build Vite lulus. Migration belum dijalankan pada database production pada saat release commit ini dibuat.

## [v1.67.11-stable] - 2026-09-05

### Diperbaiki
- **P0 hardening adjustment/retur-tukar.** Harga replacement negatif, NaN, atau Infinity kini ditolak backend (HTTP 400); invariant nominal `refund ≤ nilai retur` ditegakkan untuk return/exchange dan `refund ≤ total nota` untuk koreksi nominal, sehingga refund tidak dapat digelembungkan.
- **Qty pack dihitung backend sebagai sumber kebenaran.** `qty_base` dari client tidak lagi memengaruhi konversi stok; retur memakai snapshot `pack_size_at_sale` nota asal dan replacement memakai master produk pengganti. Payload lama `qty_base`-only pada produk pack ditolak, retur pack pecahan ditolak, dan satuan replacement yang tidak dikenal ditolak.
- **Void adjustment dikunci ke direktur + audit wajib.** Endpoint void kini memakai `roleGuard('direktur')` (operator/admin mendapat 403), `void_reason` wajib diisi, dan `voided_by`/`voided_at`/`void_reason` selalu ditulis (fail-closed) plus jejak `VOID_ADJUSTMENT` di `sales_audit_log`. Migrasi `20260905_019` (kolom audit + `payload_hash`) adalah prasyarat deploy.
- **Idempotency ketat anti-replay siluman.** Setiap adjustment menyimpan hash SHA-256 kanonis (termasuk alasan dan nominal); key sama + payload sama diputar ulang (200), key sama + payload berbeda ditolak (409).
- **Settle vs void bebas deadlock dan anti-ganda.** Kedua route mengunci baris adjustment dulu (`FOR UPDATE`) dalam satu transaksi; balapan settle/settle, void/void, maupun settle/void selalu menghasilkan tepat satu pemenang dan satu 409 tanpa state campuran.
- **Bug void 500 tertangkap staging gate.** `CONCAT(..., $2)` tanpa cast tipe membuat seluruh void gagal; diperbaiki dengan `$2::text` dan dibuktikan lewat integrasi PostgreSQL nyata sebelum rilis.

### Developer Experience
- **Staging gate PostgreSQL terisolasi.** Migrasi s.d. 019, konkurensi nyata (6 checks), integrasi HTTP 18 skenario, dan rollback incl. fault-injection trigger (3 checks) lulus di cluster disposable loopback-only; production database tidak tersentuh.
- **Default `npm test` kini 100% offline.** `test-regression` dan `test-route-regression` (baca live DB) pindah ke `test:db`/`test-route` eksplisit; default menjadi `test-schema-boundary` + `test-route-http` + `test-adjustment-hardening`. Skrip integrasi staging (`test:integration`, `test:staging`) no-op aman tanpa environment terisolasi.

### Diverifikasi
- Backend `npm test` hijau offline (76 checks, exit 0); staging gate hijau di DB dari-nol (migrasi 19/19, konkurensi 6/6, HTTP 17/17, rollback 3/3). Frontend `npm test` lulus: 14 test files, 43 tests. Production build Vite lulus.

## [v1.67.10-stable] - 2026-09-02

### Diperbaiki
- **Nota A6 tiga item kembali satu halaman.** Perhitungan tinggi tabel kini memakai ukuran baris hasil wrapping AutoTable, bukan reserve footer global yang sebelumnya memaksa item kedua dan ketiga pindah meski halaman pertama masih kosong.
- **Pembagian nota panjang lebih seimbang.** Halaman awal diisi baris item secara proporsional; tabel dan tail panjang dapat melintasi banyak halaman, sementara rekening serta tanda tangan tetap di halaman final.
- **Auto-release popup dinonaktifkan.** Popup "Apa yang Baru?" yang otomatis muncul pasca-login dicabut agar alur kerja pengguna tidak terinterupsi; log rilis tetap dapat diakses manual via tombol versi di header.
- **Micro-stutter kursor & scroll dieliminasi.** Global `pointermove` capture listener di `App.jsx` dicabut dan digantikan oleh CSS `:active` GPU-accelerated murni; transisi halaman dibuat instan (murni opacity 140ms), dan dimensi skeleton KPI dikunci untuk mencegah Cumulative Layout Shift (CLS).
- **Aset font disubset ke Latin saja.** Menghentikan import subset Cyrillic/Greek/Vietnamese pada Inter dan JetBrains Mono, memangkas ukuran CSS ~43 kB dan membuang 50+ file woff2 yang tidak digunakan aplikasi Indonesia.
- **Endpoint komposit `/api/dashboard/bootstrap`.** Menggabungkan pengambilan statistik dashboard dan heatmap per bulan dalam satu network round-trip terpadu, mengurangi koneksi simultan dari browser ke backend serverless.
- **Workflow retur/tukar barang futureproof.** Nota lunas kini immutable untuk edit/hapus biasa; adjustment mendukung multi-item, batch/ED, invoice sumber, kondisi saleable/rusak/karantina, idempotency, settlement selisih, histori, void inventory, dan dokumen PDF retur/tukar A5/A6.
- **Production schema adjustment aktif.** Empat tabel adjustment sudah dibuat melalui targeted transactional migration setelah backup; tidak ada nota, stok, atau pembayaran bisnis yang diubah.
- **Adjustment production siap dites.** Schema delta untuk snapshot nominal, batch/ED, kondisi `expired`, settlement status, dan ledger link sudah diterapkan setelah backup kedua; endpoint histori authenticated mengembalikan `200` dengan data kosong.
- **Dokumen retur/tukar kini lengkap.** PDF A5/A6 menyimpan snapshot nota utama, total dan pembayaran awal, customer, batch/ED, faktur sumber, nilai retur, nilai replacement, selisih, total penerimaan setelah adjustment, serta status settlement. Dokumen dapat dicetak ulang dari histori tanpa membuat adjustment baru.
- **Pinjaman lebih mudah ditemukan.** Sidebar menyediakan entry Pinjaman Produk yang membuka langsung tab Pinjaman; riwayat aktif, selesai, dan semua pinjaman dapat difilter terpisah.

### Developer Experience
- Root project kini menyediakan satu perintah `bun dev` untuk frontend dan backend. Jika environment lokal menunjuk database remote, koneksi backend dipaksa read-only agar inspeksi dan generate PDF tidak dapat mengubah data produksi. Bun hanya menjadi task runner; runtime aplikasi tetap mengikuti konfigurasi Node.js yang sudah terverifikasi.
- Backend Vercel dikunci ke region Singapore (`sin1`) agar jalur Vercel ke Neon Singapore tidak melintasi North America.
- Endpoint `/api/health/db` menjalankan `SELECT 1` dan dipakai workflow keep-warm setiap lima menit. Neon Free tetap dapat scale-to-zero karena jadwal GitHub tidak memiliki jaminan real-time.

### Diverifikasi
- Frontend `npm test` lulus: 13 test files, 41 tests. Production build Vite lulus. Fixture regression pagination sudah dianonimisasi tanpa data pelanggan nyata.
- Backend HTTP smoke test lulus 18/18 dan version consistency lulus. Regression terhadap database dev menghasilkan 15 pass/3 fail karena temuan integritas data yang sudah ada; tidak ada data database yang diubah oleh release ini.

## [v1.67.9-stable] - 2026-09-02

### Diperbaiki
- **Pagination Nota Penjualan multi-item.** AutoTable kini menjadi sumber kebenaran page break, header lanjutan muncul saat tabel berlanjut, dan total, catatan, rekening, serta tanda tangan ditempatkan bersama setelah tabel terakhir tanpa halaman kosong yang tidak perlu.

### Diverifikasi
- Frontend `npm test` lulus: 13 test files, 36 tests. Production build Vite lulus.

## [v1.67.8-stable] - 2026-08-29

### Diperbaiki
- **Tanggal faktur tanpa timezone shift:** PostgreSQL `DATE` kini dipertahankan sebagai literal `YYYY-MM-DD`, sehingga tanggal belanja, jatuh tempo, pembayaran, dan kedaluwarsa tidak mundur satu hari saat dikirim ke frontend.
- **Qty edit faktur multi-unit:** form Edit/Duplikasi kini memakai `qty_in_unit` sebagai qty yang diketik operator, dengan fallback ke qty basis untuk data lama.
- **Countdown dan FEFO tanggal lokal:** badge kedaluwarsa serta pemilihan batch menghitung hari kalender lokal, bukan offset UTC.

### Diverifikasi
- Frontend 35/35 test dan production build lulus; backend schema boundary 9/9, route regression 16/16, HTTP smoke 17/17, dan pricing 38/38 lulus pada Node 24.19.0.
- Tidak ada route stok, migration, DDL, atau generic stock-rebuild yang ditambahkan.

## [v1.67.6-stable] - 2026-08-23

### Diperbaiki
- **Vercel SPA routing:** menambahkan `frontend/vercel.json` dengan fallback ke `index.html`, sehingga refresh langsung pada `/login` dan route React Router lain tidak lagi menghasilkan `404 NOT_FOUND`.

### Diverifikasi
- Build Vite tetap menghasilkan `dist/`; konfigurasi rewrite berlaku pada deployment frontend dengan Root Directory `frontend/`.

## [v1.67.5-stable] - 2026-08-23

### Didokumentasikan
- `TESTING_GUIDE.md` menjelaskan provisioning PostgreSQL disposable, guard environment, seluruh command Node/Bun, evidence yang wajib, dan cleanup.
- `BASELINE_REPORT.md` memisahkan baseline Fase 0 yang read-only dari coverage write Fase 8 yang terisolasi dan selalu rollback.
- Wrapper rollback probe kini memakai relation fixture aplikasi yang sudah ada; tidak ada hidden table atau DDL saat test.

### Finalisasi
- Fase 8A–8D terverifikasi pada Node 24.19.0 dan Bun 1.4; Fase 8E menutup dokumentasi dan final handoff.

## [v1.67.4-stable] - 2026-08-23

### Ditambahkan
- **Fase 8D safety net:** assertion row-count terpusat mendeteksi mismatch sebagai `ROLLBACK_FAILED`, mencetak baseline/after detail, dan memutus test.
- Verifikasi khusus dummy rollback: row terlihat di dalam transaksi lalu dipastikan hilang setelah rollback.

### Diverifikasi
- Node 24.19.0 dan Bun 1.4 lulus safety-net test pada schema disposable; DDL selama test nol dan row count distributor kembali ke baseline.

## [v1.67.3-stable] - 2026-08-23

### Ditambahkan
- **Deep-freeze HTTP route coverage:** enam route write nyata diuji melalui Express dengan adapter transaction-to-savepoint pada satu koneksi outer transaction.
- Mode integrasi Fase 8C tersedia melalui `test-route:deep-freeze`, `test-http:deep-freeze`, dan `test-db:deep-freeze`; mode default tetap memakai smoke/read-only guard.

### Diverifikasi
- Node 24.19.0 dan Bun 1.4 masing-masing lulus 6/6 route HTTP write; row count dan nilai fixture kembali ke baseline, DDL selama test nol, dan cluster disposable dibuang setelah verifikasi.
- HTTP suite tidak mengklaim sequence fingerprint identik karena route menghasilkan ID serial; cluster test dihancurkan setelah kedua runtime selesai.

## [v1.67.2-stable] - 2026-08-23

### Ditambahkan
- **Enam skenario write deep-freeze pada schema aplikasi penuh:** create Purchase Order, edit Sales Nota, update stok beserta mutasi, delete distributor, alur autentikasi JWT, dan create batch beserta mutasi.
- Fixture baseline disposable memakai ID eksplisit agar test tidak meninggalkan perubahan sequence; setiap skenario memverifikasi perubahan di dalam transaksi dan pemulihan nilai setelah rollback.

### Diverifikasi
- Node 24.19.0 dan Bun 1.4 masing-masing lulus 6/6 skenario pada 47 tabel hasil 17 migrasi eksplisit.
- Fingerprint row/value dan seluruh PostgreSQL sequence identik sebelum/sesudah dua runtime, DDL saat test nol, dan cluster disposable dihentikan serta dihapus.

## [v1.67.1-stable] - 2026-08-23

### Ditambahkan
- **Deep-freeze transaction wrapper.** `runWithRollback()` dan `createTestClient()` hanya menerima target PostgreSQL lokal dengan nama test/CI, membutuhkan flag write eksplisit, mencatat seluruh query, dan selalu melakukan rollback pada koneksi yang sama.
- Test body dibatasi maksimum 30 detik serta dilarang menjalankan DDL atau mengambil alih `BEGIN`/`COMMIT`/`ROLLBACK` milik wrapper.

### Diverifikasi
- PostgreSQL disposable membuktikan `before=0`, `inside=1`, dan `after rollback=0`; jalur sukses, exception, serta timeout lulus 5/5 pada Node 24.19.0 dan Bun 1.4.
- Row count akhir tetap nol, tidak ada DDL saat test, target remote/production-like ditolak, dan cluster lokal dihentikan serta dihapus setelah verifikasi.

## [v1.67.0-stable] - 2026-08-23

### Ditingkatkan
- **Sistem desain dibebaskan dari ketergantungan nama warna dan doktrin vendor.** Token `primary` diganti dengan peran semantik `action`, `selection`, `focus`, `info`, dan status sehingga palet dapat berubah tanpa menulis ulang komponen.
- `DESIGN.md` dan `PRODUCT.md` kini menetapkan performance-first, accessibility, serta UI yang bersih dan teroptimasi sebagai prinsip utama. Nilai warna saat ini menjadi default implementasi, bukan aturan merek permanen.

### Diverifikasi
- Seluruh sumber frontend bebas token warna lama dan utility Tailwind yang mengunci warna; kontrak desain baru dilindungi regression test.
- Node 24.19.0 dan Bun 1.4 masing-masing lulus 11 file/28 frontend test serta production build. Rasio kontras peran kritis memenuhi target yang didokumentasikan di `DESIGN_LIBERATION_REPORT.md`.
- Detector Impeccable final mencatat 0 error dan 6 warning lama yang dibatasi sebagai debt terpisah: lima animasi properti layout dan satu side-accent card.

## [v1.66.23-stable] - 2026-08-23

### Ditingkatkan
- **Lifecycle schema dipisahkan total dari runtime HTTP.** Tujuh belas initializer route, seed, sequence repair, dan backfill dipindahkan ke registry migrasi eksplisit; import route pada development/test/production tidak lagi menjalankan query database.
- Runner deployment baru menolak `NODE_ENV=test`, membutuhkan `ALLOW_SCHEMA_MIGRATION=true` serta konfirmasi hostname persis, memblok target audit/prod-smoke, menerapkan timeout, dan melakukan rollback pada kegagalan.

### Diverifikasi
- Static boundary scan menemukan 0 DDL/initializer di `backend/routes`; mocked development import menjalankan 0 statement DB; HTTP smoke lulus 17/17 dengan 0 mutating attempt.
- Registry 17 langkah lulus dry-run/list tanpa koneksi DB serta execution/idempotency test terhadap mock. Tidak ada migration, DDL, DML, atau perubahan database yang dijalankan pada fase ini.

## [v1.66.22-stable] - 2026-08-23

### Ditingkatkan
- **SheetJS kini dimuat on-demand hanya saat upload/download workbook marketplace.** Membuka route Toko Online tidak lagi mengunduh parser Excel hampir 1 MB sebelum dibutuhkan.
- Chunk Online Store turun dari 529.37 kB menjadi 40.47 kB (-92.36%); chunk workbook terpisah 489.21 kB dan seluruh output kini berada di bawah gate 500 kB tanpa menaikkan warning limit.

### Diverifikasi
- Node 24 dan Bun masing-masing lulus 10 file/25 frontend test dan production build tanpa warning chunk besar. Regression baru membuktikan parse serta write/read harga-stok XLSX tetap kompatibel.

## [v1.66.21-stable] - 2026-08-23

### Ditingkatkan
- **Node 24.19.0 LTS resmi menjadi runtime default.** Pin developer, package engines, dokumentasi, dan CI frontend/backend kini selaras pada Node 24; Node 20 yang sudah EOL dikeluarkan dari supported runtime.
- npm 10 tetap package manager default dan Bun 1.4 tetap pilot paralel; migrasi runtime tidak mencampur keputusan package manager.

### Diverifikasi
- Node 24 lulus 23/23 frontend test dan build, 5/5 compatibility, 5/5 Smart-Assistant, 38/38 pricing, 17/17 HTTP smoke, 18/18 route regression, live assistant 8/8, serta startup/health/graceful shutdown.
- DB regression tetap persis 15 pass/3 known failures setelah guard membuktikan `transaction_read_only=on`; tidak ada DML/DDL atau regresi baru.

## [v1.66.20-stable] - 2026-08-23

### Ditingkatkan
- **Dependency security audit kini bersih.** Axios, React Router, DOMPurify, SheetJS, dan Testing Library user-event diperbarui satu per satu; frontend dan backend sama-sama menghasilkan 0 advisory pada `npm audit`.
- SheetJS 0.20.3 dipin dari distribusi resmi karena npm registry berhenti pada versi 0.18.5 yang rentan. Parser marketplace serta generator laporan lulus write/read round-trip pada Node dan Bun.

### Dihapus
- **Background WebGL Three/Vanta dicabut total.** Dependency, hook, canvas, import dinamis, state, dan prop plumbing dihapus; background kini memakai gradient CSS statis yang ringan.
- `web-vitals` dan `@habil/core` diverifikasi sudah tidak ada, sehingga dependency mati tidak ditambahkan kembali.

### Diverifikasi
- Frontend lulus 9 file/23 test dan build pada Node 20 serta Bun 1.4. Backend lulus 5/5 compatibility check pada kedua runtime, 15/15 route regression DB-independent, dan 17/17 HTTP read-only smoke tanpa mutating query/DDL.
- Warning chunk 529.37 kB pada Online Store dicatat terbuka untuk ditangani khusus di Fase 7C.

## [v1.66.19-stable] - 2026-08-23

### Ditambahkan
- **Habil Smart-Assistant hadir sebagai asisten rule-based yang transparan.** Route baru merangkum prioritas restock, customer dormant, dan tren penjualan dari aturan existing dengan reason, evidence, severity, serta action path yang dapat diaudit.
- **Design system hasil audit disimpan untuk agen berikutnya.** `DESIGN.md`, `PRODUCT.md`, surface brief, dan sidecar Impeccable menangkap token serta aturan evidence-first yang benar-benar dipakai.

### Keamanan
- Endpoint `POST /api/ai/recommendations` mewajibkan JWT dan role admin/direktur, rate limit 30/menit, timeout, input/output bounds, structured errors, dan transaksi PostgreSQL yang membuktikan `transaction_read_only=on` sebelum seluruh query.
- Tidak ada LLM SDK, Python, vector database, atau query mutasi. Label lama “AI based” pada insight existing diganti menjadi “Rule-based”.

### Diverifikasi
- Node 20 dan Bun lulus 5/5 assistant contract test, 17/17 HTTP smoke, live read-only integration, 18/18 route regression, serta DB baseline tetap persis 15 pass/3 known failure. Frontend lulus 9 file/23 test dan build pada Node 20, Node 24, serta Bun.
- Impeccable memvalidasi desktop/mobile/dark mode, keyboard radiogroup, reduced motion, zero horizontal overflow, target minimal 44 px, input mobile 16 px, dan contrast chip 5.10–7.88:1.
- Lockfile npm dan Bun diuji dari clean install; Tailwind 4.3.3, PostCSS 8.5.26, Vite 8.2.2, dan Vitest 4.1.11 resolve konsisten.

## [v1.66.18-stable] - 2026-08-23

### Dihapus
- **Socket.io dicabut dari backend setelah inventory membuktikan tidak ada frontend consumer.** Inisialisasi server, 10 emitter, test mock, compatibility contract lama, dependency langsung, dan 21 package transitif telah dihapus; sistem kini eksplisit memakai REST/HTTP.

### Diverifikasi
- Node 20 dan Bun masing-masing lulus HTTP smoke 14/14, compatibility 5/5, route regression 18/18, startup/health smoke, serta DB regression read-only dengan baseline tetap 15 pass dan tiga known failure.

## [v1.66.17-stable] - 2026-08-23

### Ditingkatkan
- **Audit Impeccable menguatkan aksesibilitas login dan application shell.** Label form, error announcement, focus management, semantics navigasi/modal, Bahasa Indonesia, target mobile, dark-mode contrast, dan motion easing kini tervalidasi melalui browser serta 19 frontend regression test.

### Catatan
- Skor audit teknis saat ini 14/20. Optimasi chunk besar, tujuh layout-property transition, dan migrasi warna inline komponen legacy dicatat sebagai debt terukur, bukan dicampur ke hardening aksesibilitas ini.

## [v1.66.16-stable] - 2026-08-23

### Ditingkatkan
- **Frontend resmi memakai Vite 8 sebagai build tool tunggal.** Script default, CI, dokumentasi, manifest, test runner, dan output production telah diselaraskan ke Vite/Tailwind lokal.

### Dihapus
- **Create React App dicabut setelah parity gate.** `react-scripts`, template CRA, setup Jest lama, dan satu-satunya sisa Tailwind CDN telah hilang; install tree berkurang 1.190 package.

## [v1.66.15-stable] - 2026-08-23

### Ditingkatkan
- **Vite kini membangun Tailwind 4 secara lokal melalui PostCSS.** Desktop mencapai visual parity dengan CDN; mobile 375 px, responsive utility, dan dark mode juga lulus pemeriksaan render nyata.

### Catatan
- CDN sudah hilang dari entry Vite. CRA fallback masih memuat CDN karena CRA 5 mengabaikan config PostCSS eksternal; fallback tersebut akan dihapus bersama CRA pada gate berikutnya.

## [v1.66.14-stable] - 2026-08-23

### Ditingkatkan
- **Frontend test runner pindah ke Vitest 4.** Seluruh 7 file dan 16 regression test mencapai parity pada JSDOM dengan mock ESM yang eksplisit.

### Catatan
- CRA masih dipertahankan sebagai fallback build sampai Vite dan Tailwind lokal menyelesaikan seluruh parity gate.

## [v1.66.13-stable] - 2026-08-23

### Ditingkatkan
- **Vite 8 tersedia sebagai jalur frontend paralel.** Build Node/npm dan Bun lulus dengan SPA deep-link preview, sementara CRA tetap menjadi default dan ikut diverifikasi di CI.

### Catatan
- Tailwind CDN belum dilepas pada tahap ini. Output Vite dipisahkan ke `dist/`; output CRA tetap di `build/` agar rollback tetap sederhana.

## [v1.66.12-stable] - 2026-08-23

### Ditingkatkan
- **Backend Bun 1.4 runtime pilot tersedia secara paralel.** Compatibility contract untuk Express, JWT, PostgreSQL, Socket.io, dan XLSX lulus; route test, HTTP smoke, DB regression read-only, startup, health check, dan graceful shutdown mencapai parity dengan Node 20.

### Catatan
- Node tetap runtime default. Bun menunjukkan latency health lebih rendah, tetapi RSS smoke benchmark sekitar 24% lebih tinggi, sehingga belum ada dasar untuk mengganti runtime produksi.

## [v1.66.11-stable] - 2026-08-23

### Ditingkatkan
- **Bun 1.4 package-manager pilot tersedia secara reversible.** Frontend dan backend kini memiliki `bun.lock` hasil migrasi alami dari npm lockfile. Seluruh direct dependency resolve ke versi yang sama dan test/build parity lulus.

### Catatan
- npm tetap package manager default dan kedua `package-lock.json` dipertahankan. Backend belum dipindahkan ke runtime Bun; evaluasi tersebut dilakukan terpisah pada fase berikutnya.
- CRA menghasilkan perbedaan kecil pada byte bundle ketika script dijalankan melalui Bun, tanpa regression test atau behavior yang terdeteksi.

## [v1.66.10-stable] - 2026-08-23

### Ditingkatkan
- **Runtime baseline kini reproducible dan diperiksa CI.** Node 20.20.2/npm 10.9.9 dipin sebagai baseline kompatibilitas deployment, backend lockfile kini dilacak, dan CI menjalankan frontend serta backend DB-independent pada Node 20 dan Node 24.
- **Route regression dapat berjalan tanpa database di CI.** Bagian health check DB hanya dilewati ketika `SKIP_DB_TESTS=true`; mode lokal/default tetap menjalankan pemeriksaan read-only lengkap.

### Catatan
- Node 20 sudah EOL dan dipertahankan hanya untuk kompatibilitas deployment lama. Node 24 LTS menjadi jalur pembanding aktif sebelum penggantian runtime produksi.
- CI tidak memiliki database credential dan tidak menjalankan DB regression. Pemeriksaan database tetap manual dengan read-only guard.

## [v1.66.9-stable] - 2026-08-23

### Diperbaiki
- **HTTP smoke test tidak lagi memicu DDL marketplace.** `ensureSchema()` pada route marketplace kini dilewati ketika `NODE_ENV=test`, sehingga baseline test dapat berjalan dengan kebijakan database read-only tanpa mengubah logic schema pada runtime normal.

### Catatan
- Tidak ada query DDL atau perubahan database yang dijalankan. Pemindahan schema initialization ke migration/deployment step eksplisit dicatat sebagai pekerjaan jangka panjang dan tidak dikerjakan pada rilis ini.

## [v1.66.8-stable] - 2026-08-18

### Diperbaiki
- **Edit Nota menjaga batch sesuai pilihan operator.** Saat beberapa batch memiliki HPP sama, batch dan tanggal ED yang dipilih pada tiap baris kini tetap tersimpan setelah nota disimpan ulang. Sebelumnya snapshot batch lama dapat menimpa pilihan baru hanya karena produk, unit, dan HPP-nya sama.

### Catatan
- Tidak ada perbaikan data manual. Nota historis tetap aman; buka lalu simpan ulang nota yang perlu dikoreksi agar mutasi stok normal aplikasi diarahkan ke batch yang dipilih.

## [v1.66.7-stable] - 2026-08-18

### Diperbaiki
- **Nota A6 multi-batch siap cetak.** Baris dengan produk, harga, unit, batch, dan ED yang benar-benar sama kini dirangkum pada PDF tanpa mengubah baris transaksi maupun stok di database. Jika beberapa batch memang berbeda dan isi tak muat, blok catatan, rekening, serta tanda tangan dipindahkan bersama ke halaman lanjutan yang jelas, bukan menyisakan halaman kedua hampir kosong.

## [v1.66.6-stable] - 2026-08-18

### Diperbaiki
- **Pagination Nota Penjualan saat barcode tercetak.** Nota A5 dengan beberapa barang tidak lagi memindahkan bank dan tanda tangan ke halaman kedua yang hampir kosong hanya karena barcode menambah tinggi header. Posisi konten sekarang mengikuti metadata yang benar-benar tampil; bila nota memang terlalu panjang, halaman lanjutan tetap memiliki header dan blok tanda tangan yang rapi.

## [v1.66.5-stable] - 2026-08-18

### Diperbaiki
- **Pagination Nota Penjualan multi-item.** Nota yang masih muat di satu halaman tidak lagi memindahkan bank dan tanda tangan ke halaman kedua yang hampir kosong. Jika isi benar-benar panjang, halaman lanjutan memakai header yang jelas agar tetap mudah dibaca saat dicetak.

## [v1.66.4-stable] - 2026-08-18

### Dipoles
- **Ruang tanda tangan pada dokumen cetak.** Nota Penjualan, Surat Pesanan, dan Berita Acara Stok Opname kini memberi jarak yang lebih proper antara label, garis tanda tangan, nama/paraf, dan footer. Preview Nota, SP, serta Pengaturan juga diselaraskan.

## [v1.66.3-stable] - 2026-08-15

### Diperbaiki
- **Nilai persediaan menambahkan PPN ke batch yang dibeli TANPA PPN.** Dilaporkan pemilik pada `MIKA-NASI-20X20-5SKT`: faktur berjenis `nota` (tanpa PPN masukan), HNA Rp 190, tapi halaman Inventory menampilkan HPP Rp 210,90 dan nilai Rp 316.350 untuk 1500 pcs — seharusnya Rp 190 dan Rp 285.000.
  - Akar masalah: `inventory_batches` SUDAH menyimpan `tax_type` dan `ppn_rate` per batch, dan endpoint detail batch sudah memakainya dengan benar (`inventory.js:959-965`). Tapi endpoint daftar produk hanya menjumlah `qty × hna`, lalu `InventoryDashboard.jsx` mengalikan `hppFromHna()` (× 1,11) rata ke SEMUA batch. Satu aturan, dua tempat, dua hasil.
  - Lebih menyakitkan: helper yang benar sudah ada sejak v1.22.3 — `hppForBatch()` di `utils/rupiah.js`, lengkap dgn penanganan `tax_type` dan rate per-batch, komentarnya sendiri berbunyi *"Pakai ini di mana pun yg dihitung batch"*. Penyisiran `frontend/src` menemukan **nol pemanggil**. Aturannya ditulis, lalu tidak pernah dipakai.
  - Dampak terukur di data produksi: 6 batch ber-`tax_type = 'nota'` (5.588 unit). Total nilai persediaan **kelebihan Rp 1.083.306**. Terdampak: `DUS-IVORY-R10K` +Rp 590.480, `SPGT-10SCT` +Rp 258.500, `PROTEN-50G` +Rp 213.290, `MIKA-NASI-20X20-5SKT` +Rp 20.900, `DUSNASI-R10K-SABLON` +Rp 136.
  - Perbaikan backend: `GET /api/inventory/products` menambah kolom `stock_value_inc_ppn` yang dihitung per batch — `CASE tax_type='nota' THEN 1 ELSE 1 + COALESCE(ppn_rate, 0.11)`. Tiap elemen `batch_cost_tiers` kini membawa `tax_type` dan `ppn_rate`, dan pengelompokannya ikut memakai kedua kolom itu supaya batch nota dan faktur berharga sama tidak tergabung keliru.
  - Perbaikan frontend: `totalNilai` memakai `stock_value_inc_ppn` apa adanya (tidak mengalikan apa pun lagi); HPP baris produk dan rincian per-tingkat memakai `hppForBatch()`. Kolom lama `stock_value` tetap dikirim sebagai cadangan.
  - **Angka nilai persediaan akan TURUN sekitar Rp 1,08 juta setelah rilis ini.** Itu angka yang benar, bukan kehilangan stok.

### Catatan
- Cacat yang sama ada di `core/src/inventory.ts` pada cabang `v2/slice-1` (`stockValue()` belum sadar pajak). Wajib diperbaiki sebelum Slice 4.
- Skrip paritas `scripts/paritas-inventory.mjs` melaporkan "Beda: 0" meski V2 salah — karena V2 meniru v1 dengan setia. **Paritas membuktikan kesetiaan, bukan kebenaran.**

## [v1.66.2-stable] - 2026-08-14

### Diperbaiki
- **Stok hantu: batch nonaktif ikut dihitung sebagai stok padahal tidak bisa dijual.** Dilaporkan lewat gejala HPP yang salah pada `TS-CLS-160SCT`.
  - `stats.total_stock` di `GET /api/inventory/products` menjumlah `qty_current` **semua** batch tanpa filter `is_active`, padahal pengurangan stok FEFO saat penjualan sudah mengecualikan batch nonaktif. Akibatnya stok tampil lebih besar dari yang benar-benar bisa keluar.
  - Terverifikasi di database produksi, 4 produk / **168 unit**: `TS-CLS-160SCT` 221→187, `NEPHD-VAN-210G` 227→179, `DIAN-VAN-180G` 182→134, `NEPH-VAN-201G` 65→27. Pemilik mengonfirmasi barangnya memang sudah tidak ada.
  - Perbaikan: `FILTER (WHERE COALESCE(b.is_active, TRUE) = TRUE)` pada `total_stock` dan `nearest_expiry`, plus query peringatan stok menipis yang punya kelalaian sama. **Data batch tidak diubah** — hanya cara menghitungnya, jadi kalau ada batch yang ternyata salah dinonaktifkan, datanya masih utuh.

- **Kolom HPP diambil dari batch yang stoknya sudah habis.** `latest_hna` memilih batch dengan `created_at` terbaru tanpa syarat `qty_current > 0`. Pada `TS-CLS-160SCT`, batch `ANQC30DA` (qty 0) yang terpilih, sehingga tampil Rp 94.905 padahal 159 dari 187 pcs ada di harga Rp 97.014.
  - Perbaikan: kolom baru `batch_cost_tiers` — `json_agg` rincian `{hna, qty}` dari batch berstok, batch berharga sama digabung, urut lama→baru. Angka HPP utama diambil dari elemen terakhir (batch terbaru yang masih ada stok), dengan rincian tiap harga ditampilkan di bawahnya.
  - Nama `batch_cost_tiers` dipilih untuk menghindari tabrakan dengan `price_tiers` yang sudah ada — itu tingkat harga **jual** (`product_price_tiers`), konsep yang sama sekali berbeda.

- **Nilai persediaan dihitung dengan satu harga dikali seluruh stok.** `totalNilai` di `InventoryDashboard.jsx` memakai `getProductDisplayHpp(p) * total_stock`, padahal tiap batch punya harga beli sendiri. Diganti dengan kolom `stock_value` = `SUM(qty_current × hna)` per batch berstok. Nilai persediaan yang benar: **Rp 226.120.468** inc PPN.

### Belum dikerjakan
- `system_qty` pada opname (`inventory.js:763`) punya kelalaian `is_active` yang sama, TAPI sengaja tidak disentuh: nilai itu dibandingkan dengan hitungan fisik lalu **menulis penyesuaian stok**. Mengubahnya tanpa pengawasan bisa menghasilkan koreksi yang salah. Perlu keputusan pemilik terpisah.
- 6 batch berstok masih ber-HNA 0 di seluruh database — nilainya jadi nol dalam perhitungan. Perlu ditelusuri asalnya.

## [v1.66.1-stable] - 2026-08-12

### Diperbaiki
- **Toast error tertutup modal — pesan "Faktur tidak disimpan" tidak terbaca operator.** Dilaporkan pemilik saat menyimpan faktur dengan produk yang belum ada di master.
  - Akar masalah: `.ui-toast-notice` memakai `z-index: 99999`, **seri** dengan modal Faktur (`InvoiceList.jsx:2992`), `ConfirmModal.jsx:38`, dan `NewProductModal.jsx:179`. Saat z-index seri, pemenangnya ditentukan urutan DOM — dan modal-modal itu dipindah ke `document.body` lewat `createPortal` sehingga selalu berada setelah toast dalam urutan dokumen, alias menang stacking. Toast tidak hilang; dia ada di balik modal.
  - Perbaikan berlapis: (1) `UI_ZINDEX` baru di `constants/ui.js` sebagai skala lapisan terpusat — sebelumnya nilai z-index ditulis ad-hoc di ~26 berkas tanpa aturan; (2) `ToastNotice` kini merender lewat `createPortal(..., document.body)` sehingga ikut jadi anak `body` seperti modal; (3) z-index toast dipaksa ke `UI_ZINDEX.toast` (2147483000), di atas onboarding (100000) dan tooltip.
  - Portal itu inti perbaikannya. Menaikkan angka saja hanya menang balapan sampai ada komponen baru yang menimpali lebih tinggi.

- **Empat halaman memakai toast buatan sendiri, bukan `ToastNotice`.** `InvoiceList.jsx` (state `successToast` + markup manual), `EmployeesPage.jsx:133`, `LedgerPage.jsx:343`, dan `OnlineStoreDashboard.jsx` masing-masing merender div melayang sendiri di pojok kanan **bawah** dengan gaya dan warna berbeda, semuanya `zIndex: 99999`. Keempatnya kini memakai `ToastNotice` — posisi, ikon, dan perilaku seragam. `InvoiceList` mendapat state `toastType` yang diisi sekali di `showToast` memakai deteksi `isErrorish` yang sudah ada, jadi ke-20 pemanggil `showToast` tidak berubah sama sekali.
  - Penyisiran akhir memastikan tidak ada lagi toast manual tersisa di `frontend/src`; jumlah pemakai `ToastNotice` naik dari 10 menjadi 17 berkas.

### Catatan
- `FinancePage.jsx` masih memakai `alert()` polos di dua tempat dan `window.confirm()` di tiga berkas (`FinancePage`, `TasksKanban`, `inventory/ProductDrawer`). Itu dialog bawaan browser yang memblokir layar dan tampil beda sendiri, tapi bukan bagian dari bug z-index ini — sengaja tidak disentuh, menunggu keputusan pemilik.

## [v1.66.0-stable] - 2026-08-12

### Ditambahkan
- **Buat produk baru langsung dari form Faktur Pembelian.** Komponen baru `frontend/src/components/common/NewProductModal.jsx` — menanyakan KODE (disarankan otomatis dari nama, dibuat unik dengan sufiks `-2`/`-3` bila bentrok), satuan dasar, serta `pack_unit` + `pack_size` bila barang dijual per karton. Peringatan nama-mirip dihitung di sisi klien dari daftar produk yang memang sudah dimuat, jadi tanpa panggilan server tambahan; tiap kandidat bisa dipakai ulang lewat tombol "Pakai ini".
  - `pack_size` sengaja ditanyakan, bukan didiamkan ke default `1`. Ini pelajaran langsung dari bug HPP Omela (v1.65.2): produk `pack_size` 12 dengan harga per karton tersimpan sebagai harga per pcs membuat HPP meleset 12×. Membuat produk diam-diam dengan `pack_size: 1` akan mengulang kelas bug itu pada tiap produk baru.

### Diperbaiki
- **Tombol "Tambah Baru" pada dropdown produk SELALU gagal 400 di tiga berkas.** `SalesOrderList.jsx`, `PurchaseOrderList.jsx`, dan `InventoryDashboard.jsx` memanggil `inventoryAPI.createProduct({ name, unit, hna, sell_price, category, min_stock })` **tanpa `code`**, padahal `POST /api/inventory/products` (`backend/routes/inventory.js:261`) mewajibkannya: `if (!code?.trim()) return res.status(400)`. Blok `catch` di dua berkas bahkan sudah mengakuinya — "Produk baru wajib punya KODE — buat dulu di halaman Inventory ya". Fitur itu tidak pernah bisa berhasil sejak ada. Ketiganya kini memakai `NewProductModal`.
- **Form Faktur menawarkan sesuatu yang server tolak.** `InvoiceList.jsx` mengoper `allowCustomValue` tanpa `onAdd`, sehingga `MasterSelect` menampilkan tombol "Ketik nama bebas" yang mengisi `product_name` tapi membiarkan `product_id` null — lalu backend menolak 422 "belum dikenali master Inventory". Prop `allowCustomValue` diganti `onAdd`; tombol nama-bebas hilang dengan sendirinya.

### Catatan teknis
- Titik rawan: bila `product_name` disetel sebelum daftar master ter-refetch, pencocokan by-nama menghasilkan `product_id` null dan faktur tetap ditolak. `InvoiceList` dan `PurchaseOrderList` menghindarinya lewat jalur `updateItem(idx, 'product_option', prod)` yang sudah ada (`product_id: val?.id`) sehingga id diambil langsung dari respons API, bukan dari hasil lookup. `SalesOrderList` tidak punya jalur itu, jadi memakai penambalan eksplisit `_product_id` setelah update.
- Backend tidak diubah sama sekali — `POST /api/inventory/products` sudah mengembalikan baris lengkap (`RETURNING *` → `res.status(201).json(rows[0])`), jadi `id` tersedia untuk pemanggil.

## [v1.65.7-stable] - 2026-08-12

### Keamanan
- **`/api/finance/*` tidak punya `roleGuard` — admin bisa membaca DAN mengubah data keuangan.** Ditemukan saat audit produksi dengan login `admin`.
  - `routes/finance.js` hanya memasang `auth` (sekadar "sudah login") pada kedua rutenya, tanpa `roleGuard`. `ledger.js` (`roleGuard('direktur')`) dan `tax.js` (`roleGuard('direktur','pajak')`) sudah benar sejak awal — hanya `finance.js` yang terlewat; penyisiran `backend/routes/*.js` memastikan cuma dua berkas itu yang memakai `roleGuard`.
  - Bukti langsung dengan token admin: `GET /api/ledger` → **403**, `GET /api/tax/summary` → **403**, tetapi `GET /api/finance/summary` → **200 dengan data lengkap**. Di layar, admin yang mengetik `/finance` melihat Total Hutang Rp 81.770.410, Total Piutang Rp 62.127.500, 47 angka rupiah, plus nama distributor (PT. JNI MITRAJAYA, PT. ENSEVAL …).
  - Lebih berat dari sekadar kebocoran baca: `PATCH /hutang/:invoiceNumber/lunas` juga tanpa penjaga, sehingga admin dapat **menandai hutang ke distributor sebagai lunas**.
  - Perbaikan: `router.use(auth, roleGuard('direktur'))` dipasang **sebelum** semua definisi rute, lalu `auth` per-rute yang kini berlebihan dihapus. Mengikuti pola `tax.js`/`ledger.js` persis.
  - Diperiksa juga apakah `ledger.js` punya celah serupa karena `router.use`-nya berada di baris 116: tidak ada satu pun rute yang didefinisikan sebelum baris itu, jadi aman.
  - Sisi frontend tidak diubah — `/ledger` pun tidak punya penjaga peran di klien, jadi perilakunya sudah konsisten. Sidebar memang sudah menyembunyikan menu untuk admin; yang kurang selama ini penguncian di server.

## [v1.65.6-stable] - 2026-08-07

### Diperbaiki
- **Halaman Keuangan menampilkan `Invalid Date` di 64 tempat.** `formatDate()` di `FinancePage.jsx:12` melakukan `new Date(d + "T00:00:00")`, padahal `GET /api/finance/summary` mengirim timestamp ISO penuh — hasil gabungannya `"2026-07-17T00:00:00.000ZT00:00:00"` yang tidak bisa di-parse. Diverifikasi dengan memanggil endpoint aslinya di produksi (`invoiceDate: "2026-07-17T00:00:00.000Z"`). Perbaikan: `String(d).split("T")[0]` dulu — idiom yang sama dengan `fmtEd` di `utils/waMessage.js` — plus penjaga `Number.isNaN` agar jatuh ke `—` alih-alih `Invalid Date`. Penyisiran `frontend/src` menemukan dua pemakaian pola serupa lain (`Dashboard.jsx:5385`, `SalesOrderList.jsx:142`) yang aman karena sumbernya string `YYYY-MM-DD` buatan sendiri; pemindaian halaman juga tidak menemukan `Invalid Date` di sana, jadi keduanya tidak diubah.

- **Toast masih hanyut saat scroll — perbaikan v1.65.5 mengenai lapisan yang salah.** Yang jadi containing block sesungguhnya bukan `.route-fade`, melainkan `.ui-page.ui-motion-page` satu lapis di dalamnya: `animation: ui-fade-scale-in … both`, dan keyframe akhirnya menyetel `transform: translateY(0) scale(1)`. `fill-mode: both` menahan nilai itu selamanya, sehingga transform identitas menempel permanen dan tetap membentuk containing block. Karena `.ui-page` lebih dalam daripada `.route-fade`, dialah yang selalu menang — artinya perbaikan v1.65.5 tidak pernah bisa menyelesaikan gejalanya.
  - Perbaikan: `both` → `backwards` pada `.ui-motion-page`. Animasi masuk tidak berubah (keadaan awal tetap diterapkan sebelum animasi jalan), tapi setelah selesai semua nilai dilepas sehingga `transform` kembali `none`. Opacity dasar `.ui-page` memang 1, jadi tidak ada kedipan.
  - Diverifikasi langsung di produksi, bukan di repro terisolasi: dengan `both` → `transform: matrix(1,0,0,1,0,0)`, `offsetParent` toast = `ui-page`, posisi bergeser 24 → −502 saat scroll 900px. Dengan `backwards` → `transform: none`, `offsetParent` = `null` (viewport), posisi tetap 24 → 24.
  - `will-change: auto` dari v1.65.5 tetap dipertahankan: itu instance laten yang nyata dan praktik yang benar, hanya saja bukan penyebab aktifnya.
  - **Catatan proses:** v1.65.5 diverifikasi memakai repro HTML terisolasi yang hanya memuat `.route-fade` tanpa `.ui-page`. Repro itu mengkonfirmasi hipotesis alih-alih menguji halaman sungguhan — persis kegagalan yang membuat perbaikan salah sasaran lolos.

## [v1.65.5-stable] - 2026-08-07

### Diperbaiki
- **Toast (`Draft WA disalin`, dll) ikut hanyut saat halaman di-scroll**, padahal `.ui-toast-notice` sudah `position: fixed`.
  - Akar masalah di `index.css`: `.route-fade` (pembungkus tiap halaman, dari `common/RouteFade.jsx`) memasang `will-change: opacity, transform`. Properti itu menjadikan elemennya **containing block** untuk seluruh keturunan `position: fixed`, dan efek tersebut **bertahan** meski `.route-fade--entered` sudah menyetel `transform: none` — karena `will-change`-nya tidak pernah dilepas. Toast jadi berpatokan ke wadah halaman, bukan viewport.
  - Perbaikan: `will-change: auto` pada `.route-fade--entered`. Satu baris, dan sekaligus praktik yang dianjurkan — `will-change` memang hanya untuk selama animasi berlangsung, bukan permanen.
  - Ikut sembuh tanpa perubahan lain: `.ui-tooltip` dan `.ui-onboarding-layer` yang sama-sama `position: fixed` di dalam pembungkus itu.
  - Diverifikasi dengan repro CSS terisolasi: scroll 800px, toast bergeser dari `top: 24` ke `top: -776` (ikut hanyut) sebelum perbaikan, dan tetap di `top: 24` sesudahnya.
  - Tidak berlaku saat `prefers-reduced-motion` aktif — `RouteFade` memang tidak memasang kelas apa pun di mode itu, jadi bug ini tidak pernah muncul di sana.

## [v1.65.4-stable] - 2026-08-07

### Diperbaiki
- **Draft WA: baris item mengalikan qty base unit dengan harga per satuan jual** (dilaporkan pada nota `HSB-NOTA-2608018`, Omela `pack_size` 12). Gejala: `4 karton x Rp 212.000` tertulis `48 karton x Rp 212.000 = Rp 10.176.000`, sementara `Total:` di bawahnya benar Rp 848.000 — jadi pelanggan menerima pesan yang angkanya bertentangan sendiri.
  - Akar masalah di `utils/waMessage.js:43`: `Number(item.qty ?? item.qty_in_unit)`. Prioritasnya terbalik. `sales_items.qty` selalu base unit (pcs), sedangkan `item.unit` dan `item.unit_price` per satuan jual, jadi qty pcs dipasangkan dengan label + harga karton → subtotal 12×.
  - Aturan yang benar sudah lama ada di codebase (`saleItemDisplayQty`, `SalesOrderList.jsx:172`, v1.23.2) dan dipakai konsisten oleh 7 tempat lain: `generateNotaPDF`, `generateSPPDF`, `generateLaporanPDF`, `NotaPreview` (2×), dan tabel margin `SalesOrderList`. Penyisiran seluruh `frontend/src` memastikan `waMessage.js` satu-satunya yang membalik urutan.
  - Perbaikan: `Number(item.qty_in_unit ?? item.qty)`. Operator `??` menjaga dua jalur lain tetap utuh — item form nota (belum punya `qty_in_unit`; di situ `qty` memang qty tampilan) dan `qty_in_unit` bernilai `null` dari DB.
  - **Bukan efek samping perbaikan HPP Omela v1.65.2.** Bug ini laten di tombol draft WA sejak v1.65.1 dan muncul pada produk satuan pack mana pun; Omela kebetulan produk pack yang sedang dipakai.
  - Regresi dikunci test baru `utils/waMessage.test.js` (3 kasus: nota tersimpan satuan karton, item form, `qty_in_unit` null). Diverifikasi gagal di kode lama — reproduksi persis baris `48 karton … Rp 10.176.000` — dan lolos setelah perbaikan.

## [v1.65.3-stable] - 2026-08-07

### Diperbaiki
- **Baris "Metode: …" menimpa "Jatuh Tempo Pembayaran" di header nota PDF** (regresi dari v1.65.1). Barcode nomor nota mendorong seluruh blok kanan-atas ke bawah lewat `infoShift`, tapi satu baris tertinggal: `Metode:` di `utils/generateNotaPDF.js` masih memakai koordinat keras `margin + 30` tanpa `+ infoShift`.
  - Akibatnya pada A4 baris itu tetap di Y=42, sementara "Jatuh Tempo" ikut turun ke Y=38.5 dan garis pembatas biru ke Y=44.5 — jadi `Metode:` terjepit di antara keduanya dan bertindihan.
  - Perbaikan: pakai `customerY` (yang sudah memuat `infoShift`) alih-alih angka keras, sehingga `Metode:` kembali sejajar dengan blok "Kepada Yth" persis seperti maksud desain sebelum barcode ada. Y berubah 42 → 50.5 pada A4.
  - Elemen header lain sudah aman: `tableStartY` mengambil `Math.max` dengan `addressY` yang merupakan turunan `customerY`, jadi ikut terdorong dengan sendirinya.
  - Hanya menyentuh tata letak; tidak ada perubahan nilai, perhitungan, atau data. Nota pinjaman tidak terpengaruh (baris `Metode:` memang tidak dirender saat `isLoan`).

## [v1.65.2-stable] - 2026-07-31

### Diperbaiki
- **HPP produk satuan pack tersimpan per-pack, bukan per-pcs** (dilaporkan pada Omela Foaming Milk 1 L, `pack_size` 12). Gejala di Nota: satuan `pcs` menarik HPP 178.092 (itu harga per karton), lalu ganti satuan ke `karton` mengalikannya lagi ×12 → 2.137.104.
  - Akar masalah di `routes/invoices.js`. `effectiveHna()` punya 4 cabang: `hna_after_cod` dan `hna_baru` adalah **nominal total baris** sehingga dibagi `qtyBase` (sudah per base unit, benar), tapi `hna_per_item` dan `hna` adalah **harga per satuan yang diketik operator** dan dikembalikan mentah. Kalau barisnya memakai satuan pack, nilai per-karton itu masuk ke `inventory_batches.hna` yang kolomnya wajib per base unit.
  - Bug kedua sejenis di route PUT (edit faktur): `UPDATE product_master SET hna = $1` memakai `parseFloat(item.hna)` mentah, padahal komentarnya sendiri menyatakan "per pcs".
  - Perbaikan: kedua jalur dinormalisasi lewat `uom.pricePerBase(nilai, item.unit, product)` — helper yang sudah ada di `utils/uom.js` tapi belum dipakai di sini. `effectiveHna()` kini menerima parameter `product` (7 pemanggil ikut diperbarui). Aman untuk produk non-pack: `pricePerBase` no-op kalau `unit` bukan `pack_unit`.
  - Data: penyisiran seluruh `inventory_batches` aktif menemukan **1 batch** terdampak (`FF1181557`, faktur MJ23.2026026577) — HNA 178.092 → 14.841 (`master_hna` per pcs 14.840,54, cocok). Dikoreksi dalam transaksi dengan dua pengaman: rasio harus mendekati `pack_size`, dan batch tidak boleh punya mutasi keluar. Batch tersebut belum pernah dipakai jualan, jadi tidak ada nota/laba yang berubah.

- **Satuan & qty batch `FF1181557` ikut dikoreksi** setelah dikonfirmasi pemilik: faktur itu **10 karton**, bukan 10 pcs. `inventory_batches.qty_current` 10 → **120 pcs**, `source_qty_unit` `pcs` → `karton` (`source_qty_value` 10); `inventory_mutations` baris masuk disesuaikan (qty 120, `qty_unit` karton, `qty_in_unit` 10); `invoice_items.quantity` 10 → 120 dengan `unit` `karton`. Total stok Omela Foaming 10 → 120 pcs.
  - Nominal faktur **tidak berubah** (Rp 1.780.920) — dijaga assertion di dalam transaksi, karena yang salah memang satuannya saja, bukan uangnya. Backup baris asli disimpan sebelum eksekusi.

### Hasil akhir
- Nota satuan `pcs` → HPP **14.841**; satuan `karton` → HPP **178.092** (14.841 × 12). Kedua gejala yang dilaporkan hilang.

## [v1.65.1-stable] - 2026-07-29

### Ditambahkan
- **Barcode nomor nota** (CODE128) di bawah judul "NOTA PENJUALAN", di atas baris "No: …". Muncul di pratinjau (`NotaPreview.jsx`, SVG) dan hasil cetak (`generateNotaPDF.js`, canvas→PNG→`addImage`). Memakai `jsbarcode` yang sudah jadi dependensi (dipakai `generateBarcodePDF.js`) — tidak ada pustaka baru.
  - Ruang header mepet (A6 hanya sisa 1 mm sebelum garis pembatas), jadi barcode **mendorong** baris No/tanggal/jatuh tempo + `dividerY` + `customerY` lewat satu variabel `infoShift` — pergeseran merambat konsisten di A4/A5/A6.
  - Impor `JsBarcode` **statis** di `generateNotaPDF.js` supaya fungsinya tetap sinkron (mengubah jadi async = mengubah signature API yang dipakai 2 komponen). Modul PDF sendiri sudah lazy-loaded, jadi tidak membebani bundle utama (+9 B).
  - Gagal render barcode di-`catch` → nota **tetap tercetak** tanpa barcode. Nomor kosong/`HSB-NOTA-AUTO` → tidak dirender.
- **Tombol Salin Draft WA di baris daftar nota** — sebelumnya hanya ada di dalam modal Edit. Memakai `buildNotaWaMessage` dari nota tersimpan (bukan state form). Versi di modal tetap ada (memakai isi form termasuk perubahan belum tersimpan).
- **Filter PPN** di daftar nota: `Semua PPN` / `Dengan PPN` / `Tanpa PPN`. `ppn_excluded` null/undefined diperlakukan sebagai ber-PPN supaya nota lama tidak hilang. Ikut ke counter filter mobile + EmptyState.

### Diperbaiki
- **"Loading chunk NNN failed" setelah deploy.** Modul PDF dimuat dinamis; setelah versi baru naik, tab yang masih terbuka meminta nama chunk lama yang sudah tidak ada → toast "Gagal membuat PDF". Ditambah helper `utils/importWithReload.js`: deteksi chunk error → muat ulang halaman **sekali** (dijaga `sessionStorage`, tidak bisa jadi lingkaran), error jenis lain tetap dilempar ke penanganan lama. Dipasang di **9 titik** (nota, laporan, pinjaman, daftar harga, SP, stok, opname, barcode, pemindai).
- **Mock ikon test tidak lagi rapuh.** `SalesOrderList.test.js` dulu mem-mock `lucide-react` dengan daftar-putih 15 ikon; tiap ikon baru bikin suite gagal `Element type is invalid ... got: undefined` walau produksi sehat (terjadi saat `MessageCircle` ditambahkan). Diganti Proxy — nama ikon apa pun otomatis dapat komponen tiruan.

### Catatan lingkungan (berkas gitignored, tidak ikut commit)
- `CLAUDE.md` dikoreksi: **port TIDAK seragam**. `server.js`/`docker-compose` = 5001, `backend/.env` = 5005, `backend/.env.dev` = 5006 — backend lokal sebenarnya mendengarkan **5006**. Salah port muncul sebagai "Login failed" tanpa error jaringan. Selalu baca log startup, jangan percaya dokumen.
- Akun `superadmin` (role `direktur`) dibuat untuk kemudahan dev. ⚠️ Dibuat di DB **produksi** karena lokal & Vercel berbagi database yang sama — belum ada Neon branch dev terpisah seperti yang diwajibkan `docs/ENVIRONMENT_SAFETY_v1.19.2.md`.

## [v1.65.0-stable] - 2026-07-28

### Ditambahkan — nota dengan / tanpa PPN
- Segmented tab **"Nota PPN" | "Nota Tanpa PPN"** di dalam modal buat/edit nota (`SalesOrderList.jsx`), meniru pola tab Penjualan|Pinjaman yang sudah ada.
- **Memakai ulang kolom `sales_orders.ppn_excluded`** yang sudah dibuat modul Pajak (v1.51.x) — BUKAN kolom baru. Sebelumnya kolom itu "terisolasi, tidak dibaca jalur nota" dan hanya bisa diubah dari halaman Pajak; sekarang tersambung ke form, pratinjau, dan cetakan. Satu sumber kebenaran, jadi menandai nota di sini otomatis mengecualikannya dari perhitungan PPN di menu Pajak.
- `NotaPreview.jsx` menerima prop `ppnExcluded`; `generateNotaPDF.js` membaca `order.ppn_excluded`. Saat aktif, baris `Subtotal (DPP)` & `PPN 11%` tidak dirender. **GRAND TOTAL tidak berubah nilainya** — flag ini murni penanda tampilan, tidak menyentuh total/HPP/margin/laba/stok.
- Backend `sales.js` POST+PUT menyimpan flag; `ppn_marked_by`/`ppn_marked_at` diisi hanya saat nilainya berubah. PUT mempertahankan nilai lama kalau field tidak dikirim. GET tidak diubah (query sudah `SELECT s.*`).
- Badge **"TANPA PPN"** di baris daftar nota.

### Diperbaiki — edit harga faktur tersimpan setengah jadi
- `PUT /invoices/:id`: penjaga lama (`invoiceStockFieldsChanged`) hanya mendeteksi perubahan qty/produk, tidak harga. Akibatnya mengubah HPP pada faktur yang stoknya sudah diposting membuat **header ikut berubah sementara baris item tidak** — data bertentangan tanpa pesan error. Terjadi nyata pada 2 faktur beras (header 21.600.000 vs item 15.600.000).
- Ditambah `invoicePriceFieldsChanged` (cek `hna`/`disc_percent`/`disc_nominal`, toleransi 0,005) → tolak dengan pesan yang mengarahkan ke Stok Opname.
- Lapis kedua: saat item terkunci, total header **dihitung ulang dari `invoice_items` yang sungguhan ada**, bukan dari payload. `hna_baru_total` diturunkan dari `SUM(hna_times_qty) − SUM(disc_nominal)`, bukan `SUM(hna_baru)` — kolom turunan itu di sebagian baris lama berisi harga satuan (mis. faktur MVG06262516717: `hna_times_qty`=285.000 tapi `hna_baru`=190), sehingga memakainya justru akan menimpa header yang benar. Diuji ke seluruh 127 faktur: cara ini cocok 126, `SUM(hna_baru)` hanya 125.
- **Data**: HPP beras 3 faktur Om Irul diseragamkan ke 360.000 (2 baris item + 2 batch). Laba kotor terverifikasi tidak bergeser — nota penjualannya memang sudah memakai 360.000 sejak awal.

## [v1.64.1-stable] - 2026-07-27

### Diperbaiki — nomor batch di nota tidak ikut terupdate
- **Akar masalah ganda.** (1) `PUT /inventory/batches/:id` hanya meng-update `inventory_batches.batch_no`; nota menyimpan salinan teks sendiri di `sales_items.batch_no_snapshot` dan query GET nota (`json_agg(i)`) mengembalikannya tanpa join ke batch hidup. (2) Lebih parah: di `PUT /sales/:id`, loop "kunci HPP" v1.59.1 me-restore `batch_no_snapshot`/`expired_date_snapshot` LAMA setelah re-insert — jadi menyimpan ulang nota justru **mengembalikan** typo, dan nota lama ber-snapshot `NULL` dipaksa `NULL` terus.
- **Fix**: loop kunci HPP sekarang hanya mengunci `batch_id_snapshot` + field HPP; teks batch/ED diambil ulang dari batch hidup lewat `batch_id`. Ditambah propagasi di `PUT /inventory/batches/:id` → `sales_items` yang `batch_id_snapshot`-nya cocok, jadi pembetulan typo batch langsung menyembuhkan semua nota lama.
- **Data**: 17 dari 315 baris `sales_items` terlanjur salah (11 teks basi, 6 kosong) diperbaiki sekali jalan dalam satu transaksi ber-invarian (jumlah baris & total laba kotor wajib tidak berubah). Backup + skrip rollback di `backend/backups/`. `batch_id_snapshot` terverifikasi 100% sehat — 0 yatim, jadi stok/HPP/laba tidak pernah terpengaruh.

### Diperbaiki — saran "harga biasanya" memunculkan angka ganjil
- `insights.js` `/baselines/sales` dulu memakai `AVG(price)` 180 hari. Satu diskon sekali mencemari saran selamanya: Bu Ling 18× di 105.000 + 1× 103.000 → saran 104.895.
- Sekarang memakai **modus dari 8 transaksi terakhir** (`RECENT_PRICE_WINDOW`), bukan rata-rata seluruh riwayat. Diskon sesekali kalah suara, tapi perubahan harga sungguhan tetap terbaca dalam beberapa nota — modus dari seluruh 180 hari akan membekukan harga usang.
- Response menambah `price_usual` (dipakai UI), `price_mode`, `price_mode_n`, `price_window_n`, `price_last`; `price_mean` dipertahankan untuk kompatibilitas.

### Diperbaiki — test suite
- `Dashboard.test.js` mem-mock `insightsAPI` tanpa `getRestock`/`getDormant` dan tanpa `loansAPI` → 1 suite merah walau produksi sehat. CRA memasang `resetMocks: true`, jadi implementasi default harus dipasang di `beforeEach`, bukan di factory `jest.mock()`.
- `CI=true npm test` sekarang **5/5 suite, 10/10 test hijau** (sebelumnya 1 gagal).

## [v1.64.0-stable] - 2026-07-14

### Ditambahkan — Buku Besar 2.0 + Karyawan (Direktur-only)
- **Import mutasi bank**: `POST /ledger/import` (dedup `bank_ref` unique, auto-kategori rules: AIRPAY→KULAK, ENSEVAL/ANTARMITRA→KULAK, GAJI/BENSIN/PLN/INTERNET/PAJAK/ADM dst; gagal tebak → `needs_review`). Backfill 1.218 mutasi e-statement BCA Jan–Jun 2026 (parse pdfplumber): 180 kategori dari label Excel user (match tanggal+nominal), 602 dari rules, 436 review.
- **Jurnal**: filter bulan / cari / "Perlu review", kategori inline per baris, bulk-select → `PATCH /ledger/bulk-category`. Kolom baru `tax_scope` (ppn/non_ppn), `source`, `auto_cat`.
- **Laporan Bulanan (amplop)**: `GET /ledger/monthly-report?month=` — laba kotor (entri LABA KOTOR PENJUALAN) × pct per amplop (`ledger_budget_targets`, seed dari blok April Excel: GAJI 60%, MODAL 11%, BENSIN 4%, OPERASIONAL 11%, LISTRIK AIR INTERNET 4%, DARURAT 10%) − pengeluaran aktual + carry-over berantai antar bulan; scope PPN vs Non-PPN (dus lipat); pembanding laba nota sistem (recompute `hppSqlForSalesItem`). LABA Apr–Jun disuntik dari engine marketplace (ditandai, bisa dikoreksi).
- **Hutang Piutang di luar transaksi** (`personal_loans`): per orang, + pinjam / − cicil, saldo berjalan; 36 baris Excel terimpor. Tab di Buku Besar.
- **Karyawan** (menu aktif, route `/employees`): master karyawan + `salary_payments`; 8 karyawan + 464 pembayaran gaji 2025–2026 terimpor dari sheet GAJI KARYAWAN. Tabel `employees` lama ditambal (role/daily_wage/active + fix sequence + unique name); dummy lama dinonaktifkan.

## [v1.63.2-stable] - 2026-07-14

### Ditambahkan / Diperbaiki (tab Produk & Harga)
- **Input margin % + band cepat** di kolom Harga Final (seperti nota): ketik target margin → `harga = HPP/(1−fee−margin)` lalu `psychoRound` (…900). Tombol ↧ (batas untung/`harga_floor`) · = (rekomendasi) · ↥ (margin sehat ~18%).
- **Fix lag "gabisa diedit" + timeout saat simpan**: `/listing-update` kini recompute hanya saat HPP override berubah, pakai `loadOneProduct(id)` (bukan `loadProducts` semua produk). Autosave harga/stok tidak me-render ulang tabel → ketik lancar.

## [v1.63.1-stable] - 2026-07-13

### Ditambahkan
- **Apply semua saran** (bulk): `POST /marketplace/stores/:id/auto-apply` (min_score 0.3) memetakan semua listing belum-dipetakan yang punya saran sekaligus + isi harga (market-anchored), tandai `auto — cek`. Tombol di header tab. Semua toko sudah diproses (matched 145→259).

## [v1.63.0-stable] - 2026-07-13

### Ditambahkan (Harga market-anchored)
- **Riset harga dari penarikan**: tambang harga jual aktual semua export Shopee `Order.all` (kolom Harga Setelah Diskon) + TikTok `Semua pesanan` (SKU Subtotal After Discount / qty), April–Juli, semua toko → median per SKU (`market_price`) sebagai jangkar "harga terbukti laku".
- **Rekomendasi kompetitif**: `recommendMarket(anchor, bundleQty)` — anchor≥floor → pakai harga pasar (jangan naikkan); anchor≥BEP×0.6 → naikkan ke `floor`; else `cek` (pertahankan, curiga ecer/salah match). Floor laba operasional diturunkan **5rb → 3rb**; bundle target 12% (boleh margin tebal karena voucher).
- **Label sumber harga** di UI + Excel: `pasar` / `floor` (batas untung) / `cek` (mungkin ecer).
- Kolom `market_price`, `price_source`. Semua toko diisi otomatis (`recommended_price` + `final_price`). Excel per-toko diregenerate dengan kolom Harga Historis + Sumber.

## [v1.62.1-stable] - 2026-07-13

### Diperbaiki
- **Tombol Apply** (saran produk inline) tidak berfungsi → `doMap(row, productId, bundle)` tak lagi bergantung pada `mapRow`.
- **Download template dari toko tersimpan** kini benar mengisi harga/stok via `downloadFilledByKey` (cocokkan `match_key` → parse template utk dapat `excelRow`; baris dari DB tak punya excelRow). Tabel `marketplace_store_files` menyimpan SEMUA file per toko + `GET /stores/:id/templates` → **TikTok multi-file terunduh terisi** (bukan lagi per-upload).
- **Urutan sidebar** dibetulkan sesuai permintaan: Dashboard → Surat Pesanan → Faktur → Nota → Inventory → Customer → Distributor → Daftar Harga → Toko Online → (Buku Besar/Finance/Pajak/Karyawan) → Pengaturan.

## [v1.62.0-stable] - 2026-07-13

### Ditambahkan (Tab Produk & Harga)
- **HPP override manual per-listing**: koreksi HPP langsung di kolomnya (kasus batch lama vs harga kulak baru, atau HPP=0). Laba & rekomendasi ikut, tanpa mengubah data inventory HABIL. `marketplace_listings.hpp_override`, `hpp_source` (batch/master/override).
- **Autosave**: harga final, stok upload, HPP override tersimpan otomatis (debounce 600ms) via `POST /marketplace/listing-update` yang juga menghitung ulang matched. Tombol "Simpan harga ke HABIL" kini hanya untuk mendorong ke Daftar Harga.
- **Barang ecer/repack**: `bundle_qty` jadi NUMERIC → mendukung pengali PECAHAN (mis. 50 sachet dari box 150 = ×0.333). HPP di-fold ke total agar lolos clamp qty≥1 pricingEngine. Mode ecer di modal Petakan (isi produk → qty jual = bundle).
- **Saran + Apply**: baris belum dipetakan menampilkan saran teratas + tombol Apply satu klik.
- **Download dari DB**: file template Shopee disimpan (`template_b64`) → tombol Download aktif tanpa upload ulang. Endpoint `GET /marketplace/stores/:id/template`. (TikTok multi-file tetap per-file.)
- Toko **Semesta, Zi Shop, Nabila, Gizi** diimpor (Shopee + TikTok) ke DB.

### Diubah
- **Urutan sidebar**: Surat Pesanan dipindah paling atas (permintaan Ayah), Dashboard di bawahnya, lalu urut by workflow (transaksi harian → master data → setting).

## [v1.61.1-stable] - 2026-07-13

### Diperbaiki (UX tab Produk & Harga)
- **Laba live**: ubah "Harga final" → estimasi laba & margin dihitung ulang seketika (frontend `liveProfit` = harga×(1−fee)−hpp_bundle), tanpa refresh.
- **Petakan tanpa reload penuh**: setelah map, baris di-patch di tempat pakai objek `matched` dari response `/sku-map` (bukan re-analyze) — tidak lagi "mecah fokus".
- **Modal pemetaan di-portal** ke `document.body` (`createPortal`) → benar-benar center (fix pola sama seperti paymentModal InvoiceList).
- **Deteksi bundle Pouch**: `detectBundleQty(name, variation)` + pola `N POUCH` / `ISI N POUCH`, variasi diprioritaskan (HOTTO "2 Pouch" → ×2). SACHET sengaja bukan multiplier (ukuran pack, bukan kelipatan). Semesta di-import ulang (sku_map-aware, mapping manual dipertahankan).

## [v1.61.0-stable] - 2026-07-13

### Ditambahkan / Diubah
- **Tab "Produk & Harga" → per-Toko**: konsep Toko tersimpan di DB.
  - Tabel `marketplace_stores` (toko: nama + platform + shop id) & `marketplace_listings` (snapshot katalog per toko: produk, harga, stok, hasil match, rekomendasi, harga final).
  - Daftar toko di UI (mis. Semesta · Shopee / TikTok) → buka lagi tanpa upload ulang ("lengket"). Tambah toko baru = upload file.
  - **Auto-match**: sistem menebak produk HABIL yang cocok (fuzzy Jaccard; auto bila skor ≥0.6, atau ≥0.4 & unggul ≥0.15 dari kandidat ke-2), ditandai "auto — cek". User tinggal koreksi, bukan petakan ratusan manual.
  - Guard **HPP = 0**: produk tanpa HNA/batch tidak diberi harga rekomendasi (dulu keluar angka ngawur ~Rp6.900), diganti flag "lengkapi HPP dulu".
  - `save-prices` menyimpan `final_price` ke katalog toko + `price_list_entries`. Endpoint `/stores`, `/stores/:id/listings`.
- Data toko **Semesta** (Shopee 207 + TikTok 87 listing) sudah diimpor ke DB.

## [v1.60.0-stable] - 2026-07-13

### Ditambahkan
- **Toko Online — tab "Produk & Harga"**: alat mini-AI untuk mengelola harga & stok listing marketplace dari HABIL.
  - Upload template batch-edit **TikTok Seller Center** (All Information) atau **Shopee** (mass-update). File diproses di browser (SheetJS) — template TikTok ~2.7MB tidak di-upload mentah ke server.
  - Tiap listing dicocokkan ke produk HABIL via `marketplace_sku_map` (kunci `seller_sku`, fallback nama+varian). Sekali dipetakan, toko lain dengan SKU sama otomatis cocok.
  - Rekomendasi harga per platform pakai `pricingEngine.recommendPrice` + `marketplace_fee_profiles` (fee TikTok vs Shopee beda), floor laba Rp5.000, pembulatan psikologis ...900. HPP incl-PPN diambil dari batch FEFO.
  - Menandai listing yang **di bawah BEP (rugi)** dan **selisih stok** HABIL vs marketplace.
  - Download template terisi (harga + stok) untuk di-upload balik ke marketplace. Opsi simpan harga ke Daftar Harga HABIL (channel `shopee`/`tokopedia_tiktok`).
  - Mengunduh template **tidak** mengubah inventory HABIL (stok opname tetap sumber kebenaran).

### Teknis
- Backend: `routes/marketplace.js` (`/analyze`, `/sku-map` CRUD, `/save-prices`), tabel `marketplace_sku_map`. Frontend: `utils/marketplaceTemplate.js` (parse/fill xlsx di browser), komponen `MarketplaceProductTab.jsx`. `ensureFullRange` memperbaiki `!ref` xlsx yang terpotong (TikTok deklarasi A1:AL5 padahal ada puluhan produk). Dependency `xlsx` ditambah di frontend.

## [v1.59.1-stable] - 2026-07-12

### Fixed (batch/HPP terkunci saat edit — lanjutan bug HPP)
- **Edit nota tidak lagi memindahkan batch/HPP ke yang terbaru.** Handler update kini menangkap snapshot lama sebelum re-insert, lalu mengunci ulang `unit_hpp_tax_type`/`ppn_rate`/batch untuk item yang tidak di-reprice (match produk+unit+unit_hpp), dan `gross_profit` di-recompute dari snapshot final. Item baru atau yang sengaja di-reprice ("Perbarui HPP dari batch terkini") tetap memakai snapshot fresh.

## [v1.59.0-stable] - 2026-07-12

### Fixed (bug HPP mental saat edit nota — KRITIS)
- **HPP nota menggelembung ~11% tiap disimpan saat diedit.** Contoh: Dianeral HPP 33.407 jadi 37.082, Diabtx 81.141 jadi 90.067 → margin tampil rugi palsu.
  - Akar: `resolveItemHppTaxType(item, batch)` memakai `batch.tax_type || item.unit_hpp_tax_type` → saat update, backend re-resolve batch (FEFO) faktur dan **override tag 'nota' item jadi 'faktur'**; `unit_hpp` yang sudah inc-PPN lalu di-`hppSqlForSalesItem` × (1+ppn) LAGI → **PPN dobel**.
  - Fix: hormati tag item 'nota' lebih dulu (`item.unit_hpp_tax_type==='nota' ? 'nota' : batch||item`). Item 'faktur' tidak berubah perilakunya.
  - Catatan: batch pada item tanpa snapshot masih di-FEFO ulang saat edit (belum di-lock ke batch saat penjualan) — untuk item 'nota' dampaknya ternetralkan karena HPP dipakai apa adanya (tanpa gross-up). Lock batch penuh = perbaikan lanjutan.

## [v1.58.0-stable] - 2026-07-10

### Added (dashboard per-bulan)
- **Dashboard ikut bulan terpilih** di kalender Aktivitas Nota. Geser ke bulan lain → Total Penjualan, Laba Kotor (+delta vs bulan sebelumnya), Margin per Channel, Top Kategori, Top 5 Customer, dan grafik Pergerakan Stok semuanya menampilkan bulan itu. Kartu Surat Pesanan Aktif & Stok Low tetap kondisi terkini.
  - Backend `GET /dashboard/stats?month=YYYY-MM` (regex-validated → literal SQL aman, no injection); query bulanan pakai `monthStart/prevMonthStart/monthEnd`, query state-terkini tetap.
  - Frontend `useDashboardStats(month)`: `queryKey` per-bulan + `keepPreviousData` (no kedip saat pindah bulan). Label KPI/kartu dinamis. `buildStockMovementSeries` pakai bulan terpilih (bukan 30d rolling).

### Fixed
- **Salin reminder / Salin pesan WA** tidak lagi salah menampilkan "Gagal menyalin" padahal teks sudah tersalin. `copyTextToClipboard` sekarang return boolean (dulu `undefined` → semua pemanggil kira gagal); 4 pemanggil (SalesOrderList, LoanList, CustomerList) cek return; fallback `execCommand` aman.
- **Popup "Catat Pembayaran / Tandai Lunas"** di Faktur Pembelian kini selalu di tengah layar (dibungkus `renderPortal` → lepas dari ancestor ber-`transform`). Tombol Reset filter dibuat lebih kontras.

## [v1.57.0-stable] - 2026-07-05

### Added (halaman Pajak + akses konsultan)
- **Halaman Pajak** (`/tax`, route `/api/tax`, guard role `direktur`+`pajak`): rekap PPN per masa pajak — PPN keluaran (DPP = porsi produk/(1+11%), porsi = total − ongkir − fee pass-on, mirror breakdown PDF nota) vs pajak masukan (faktur `tax_type='faktur'`), perkiraan kurang bayar, dan omzet barang **sumber-nota** (tanpa kredit masukan → PPN beban penuh).
- **Penandaan per nota**: toggle "Masuk / Dikecualikan" dari PPN keluaran — hanya direktur & konsultan, tercatat `ppn_marked_by`+`ppn_marked_at` (audit). Default semua nota MASUK (posisi aman). Banner peringatan bila ada yang dikecualikan. Badge `SUMBER-NOTA` per nota.
- **Role baru `pajak`** (akun konsultan): sidebar hanya menu Pajak, route lain redirect ke `/tax`, Buku Besar tetap 403.
- **Export CSV** rekap per masa pajak (separator `;`, BOM) buat kertas kerja lapor.
- Isolasi: hanya 3 kolom penanda baru di `sales_orders` (`ppn_excluded/ppn_marked_by/ppn_marked_at`) — TIDAK dibaca/ditulis jalur nota, stok, faktur, inventory mana pun (diaudit grep).

## [v1.56.5-stable] - 2026-07-04

### Fixed (audit mobile tahap 2 — polish dari temuan Harun)
- **Global**: padding `.ui-page`/`.ui-toolbar` mobile diseragamkan (0.75rem/0.6rem — jarak antar blok tidak makan tempat, konsisten antar fitur); **tooltip dimatikan di layar sentuh** (`@media (hover:none)`) — tooltip "Buka menu" nempel setelah tap dan nutupin judul modal.
- **Nota**: tab Penjualan|Pinjaman centered di HP; Buat Nota kiri + Trash kanan; draft banner 1 baris compact (jam disembunyikan di HP); legend "Patokan untung" dikasih background surface (dulu teks muted tak terbaca di atas vanta); modal form: baris Tanggal/Metode & Ongkir/Biaya kurir stack 1 kolom di HP (input date iOS nabrak select).
- **Pinjaman**: chip "N pinjaman aktif" ber-background (terbaca); badge tempo + chevron rata kanan di HP.
- **Inventory**: 5 tombol aksi jadi grid 2 kolom rapi di HP.
- **Daftar Harga**: hint "Ketik harga → Enter" disembunyikan di HP; kartu produk dirapatkan (padding 14→10); label saluran 92→64px.

## [v1.56.4-stable] - 2026-07-04

### Added (Cetak A4 Daftar Harga: dengan/tanpa HPP)
- Tombol **Cetak A4** kini memunculkan popup pilihan: **🏪 Tanpa HPP** (versi customer, format lama) atau **🔒 Dengan HPP** (internal: + kolom HPP per pcs, header tabel merah, watermark "DOKUMEN INTERNAL — JANGAN DIBERIKAN KE CUSTOMER", nama file `-INTERNAL-HPP`). HPP dari batch pembelian terakhir (sadar PPN per-batch).

## [v1.56.3-stable] - 2026-07-04

### Changed (pembulatan harga 3 arah + stepper persen)
- Tombol bulatkan di form nota jadi **3 pilihan**: ⬇ bawah (76.123 → 76.000), ½ setengah (→ 76.500), ⬆ atas (→ 77.000). Harga <10rb pakai step ratusan (setengah = 50). Pilihan yang sama dengan harga sekarang otomatis disembunyikan.
- Persen custom markup dari HPP dapat tombol **− / +** (step 1%) — tap-friendly di HP, tidak perlu ketik.

## [v1.56.2-stable] - 2026-07-04

### Fixed (audit mobile lanjutan — iPad + Toko Online)
- **iPad/tablet 768–1023px**: form nota tampil berdampingan dgn preview → kolom form ~360px, grid item 6 kolom desktop collapse lagi (bug yang sama spt HP). Layout item bertumpuk kini dipakai bila `isMobile ATAU viewport < 1024px` (state `viewportW` + resize listener), bukan cuma <768.
- **Toko Online**: tabel transaksi 8 kolom dibungkus `overflowX: auto` + `minWidth 760px` — di HP bisa digeser horizontal, tidak lagi kegencet.

## [v1.56.1-stable] - 2026-07-04

### Fixed (audit mobile tahap 1 — semua device Android/iOS/iPadOS)
- **Global CSS**: input/select/textarea `font-size ≥16px` di layar ≤767px (hilangkan auto-zoom iOS Safari saat fokus input — layar tidak "loncat" saat ngetik); `touch-action: manipulation` di elemen interaktif (hapus delay double-tap); modal `overscroll-behavior: contain` (scroll modal tidak tembus halaman belakang).
- **Pinjaman (LoanList)**: form item di HP jadi kartu berlabel (Nama/Batch-ED/Qty/Harga) — sebelumnya stacked polos tanpa label; modal retur batch-baru stack 1 kolom di HP.
- **Faktur (InvoiceModal)**: grid item Qty/Satuan/Harga/Disc 4 kolom → 2×2 di HP (prop `isMobile` diteruskan ke modal).
- **Surat Pesanan**: baris item `minmax(0,2fr)+fixed` dirampingkan di HP (nama produk dapat lebar layak); baris PIC/tanggal 3 kolom → stack.
- **Inventory**: baris tier harga grosir 5 kolom fixed → wrap 2 kolom di HP.
- **Nota**: nomor preview di pesan WA form kini ikut format asli `{prefix}{YYMM}{NNN}` (sebelumnya "HSB-NOTA-011" padahal tersimpan "HSB-NOTA-2607011").

## [v1.56.0-stable] - 2026-07-04

### Added (rekomendasi harga dari HPP + pembulatan)
- Di tiap baris produk form nota (kalau HPP > 0) ada baris **💰 dari HPP**: chip **+5% / +10% / +15%** (klik → harga jual langsung di-set = HPP × (1+p%)) + **custom %** (input persen sendiri, diingat antar sesi via localStorage `habil_markup_custom`, apply via Enter/klik chip).
- Tombol **⬆ Bulatkan** ke atas: harga ≥10rb dibulatkan ke ribuan (75.632 → 76.000), <10rb ke ratusan (1.362 → 1.400). Muncul hanya kalau harga belum bulat; label menampilkan hasil pembulatannya.

## [v1.55.1-stable] - 2026-07-04

### Fixed (form nota mobile)
- Baris item PRODUK di form Buat/Edit Nota **rusak di HP** (grid fixed `2fr 60px 70px 80px 100px 30px` = 340px+ → input Nama produk collapse ~0px di layar 375px, header numpuk). Sekarang mobile pakai **layout bertumpuk per kartu item**: Nama produk full-width + tombol hapus, lalu grid 2×2 Qty/Unit/HPP/Harga dengan label mini. Desktop tidak berubah. Batch/ED picker & rekomendasi harga per-customer aman (sudah full-width) — diverifikasi visual 375px.

## [v1.55.0-stable] - 2026-07-02

### Added (Daftar Harga: deteksi jual rugi + redesign)
- **Deteksi JUAL RUGI** rule-based: harga jual efektif (net setelah `safe_effective_fee_rate` marketplace; offline tanpa fee) **≤ HPP pembelian terakhir** → badge merah `⚠ RUGI` per produk (tooltip: saluran mana + HPP), pill filter `⚠ N jual rugi` di header, border merah di input harga, hint `⚠ rugi` di sel "ikut inventory". HPP referensi kini **sadar ppn_rate per-batch** (`priceList GET` +`lb.ppn_rate`).
- Redesign density: header card, toolbar, tabel (padding 12→8-9px), input harga (44→34px), tombol ✨/riwayat (40→32px), `maxHeight` tabel lebih tinggi — lebih banyak baris terlihat.

### Added (Faktur: alert HNA naik + ringkasan tempo bayar)
- Alert **📈 HNA naik +X%** di form item faktur bila harga beli > pembelian terakhir (≥1%), tampil harga lama → baru + distributor & tanggal pembanding. Backend `insights /baselines/purchase` +`last_hna/last_date/last_invoice/last_distributor`.
- Strip **⏰ Tempo Bayar** di halaman Faktur: faktur Pending ber-due-date dikelompokkan 🔴 lewat tempo / 🟠 ≤7 hari / ⚪ nanti + total per grup; expand → detail per faktur (hari + nominal), urut jatuh tempo.

### Added (Distributor termurah + auto-draft SP)
- `insights /restock` per produk kini bawa **distributor termurah** (harga terakhir per distributor 365 hari, dinormalisasi per base unit — harga karton ÷ pack_size — ambil termurah) + `n_distributors`.
- Kartu Saran Restock Dashboard: baris `🏷 termurah: {distributor} · Rp/pcs` per produk + tombol **📝 Draft SP otomatis** (konfirmasi inline) → 1 SP draft per distributor termurah via `purchaseOrdersAPI.create` (qty = kebiasaan order, tanpa harga sesuai aturan SP), lalu redirect ke Surat Pesanan.

## [v1.54.1-stable] - 2026-07-02

### Fixed (WA reminder → salin teks)
- Tombol WA reminder (Nota Penjualan & Pinjaman) sekarang **menyalin teks** pesan ke clipboard (paste manual di WA) — tidak buka `wa.me` lagi yang merusak emoji (� di URL). Tombol tampil untuk **semua** nota terlambat, termasuk customer tanpa No. HP (salin tidak butuh nomor). `buildWaUrl+window.open` → `copyTextToClipboard` + toast.

## [v1.54.0-stable] - 2026-07-02

### Added (fitur Peminjaman Produk)
- **Tab "Pinjaman"** di halaman Nota Penjualan: catat barang yang dipinjam customer lengkap dengan **batch & ED** (1 item = 1 batch), stok langsung terpotong (`inventory_mutations` `reference_type='loan'`). Nomor dokumen **HSB-PJM-{YYMM}{NNN}** — counter `document_counters` terpisah dari NOTA (tidak nabrak). Batas pengembalian 7/14/30 hari atau custom.
- **Kembalikan barang**: qty balik ke **batch asal** atau masuk **batch baru** (input No. Batch + ED; HNA/tax ikut snapshot asal). Mutasi `loan-return`.
- **Jadikan Nota**: item pinjaman (sebagian/semua, bisa multi-item → 1 nota) dikonversi jadi nota penjualan resmi bernomor HSB-NOTA. Harga & HPP pakai **snapshot saat pinjam**; stok **TIDAK dipotong lagi** (sudah keluar saat pinjam). Link `sales_orders.source_loan_id` + tabel `loan_conversions`.
- **PDF Nota Pinjaman** (`generateNotaPDF` type `pinjaman`): judul NOTA PINJAMAN, batas pengembalian merah, total nilai barang tanpa breakdown PPN/bank, keterangan "barang berstatus PINJAMAN".
- **Warning overdue**: badge "TERLAMBAT X HARI" di list, banner merah di Dashboard (klik → tab Pinjaman), tombol **WA Reminder** (`buildLoanReminderMessage`).

### Changed (proteksi integritas stok)
- Nota hasil konversi pinjaman **dikunci dari edit** (PUT diblok backend + tombol Edit di list kasih toast) — edit akan reverse mutasi kosong lalu potong stok baru = dobel. Pelunasan tetap bisa (PATCH payment-status).
- **Hapus nota konversi** → stok TIDAK berubah (barang masih di customer), `qty_purchased` di-revert → item balik berstatus **dipinjam**; restore nota → re-apply (dengan guard sisa pinjaman). **Void pinjaman** → sisa outstanding balik ke stok batch asal (`loan-void`); item yang sudah diretur/jadi nota tidak disentuh.
- `generateOrderNumber` nota dipindah ke util bersama `utils/docNumbers.js` (`generateMonthlyDocNumber`) — dipakai NOTA + PJM, logic identik (sync MAX + reset bulanan).

## [v1.53.9-stable] - 2026-06-30

### Added (cari nota by nama produk)
- Search Nota Penjualan kini juga cocokkan **nama produk** di dalam nota (mis. "peptibren" → semua nota berisi Peptibren). `matchesSearch` +`o.items.some(product_name includes q)`.

## [v1.53.8-stable] - 2026-06-30

### Added (cari nota by total nominal)
- Search Nota Penjualan kini juga cocokkan **total nominal** (mis. "236250" → nota Rp 236.250), selain no nota & customer. `qDigits>=3` includes `String(round(total))`.

## [v1.53.7-stable] - 2026-06-30

### Fixed (rekomendasi customer dobel)
- Insight **"Biasanya dibeli customer"** tak lagi memunculkan produk sama 2x karena beda ejaan nama (snapshot lama vs master). `insights /customer/:id`: `item_history` group by nama **canonical** (`product_master` via `product_aliases`), mirror weekly-summary. Contoh: Tropicana Classic 7x + 2x → 1 entri 10x.

## [v1.53.6-stable] - 2026-06-29

### Changed (UI density batch 3 — Faktur Pembelian)
- KPI cards (HNA*Qty/PPN/HNA Final/Jumlah) lebih kecil & rapat (grid minmax 200→165, padding 1.25→0.85rem). Rekap per distributor dirapatkan (grid minmax 280→230). Tombol Buat Faktur/Trash diperkecil.

## [v1.53.5-stable] - 2026-06-29

### Changed (UI density batch 2 — Nota filter & Inventory)
- **Nota Penjualan**: lebar search & dropdown filter dikecilkan biar muat satu baris (tak wrap). Legend persen untung dipisah jadi baris info kecil di bawah filter; istilah **"Ambang aktif" → "Patokan untung"**.
- **Inventory**: `marginBottom` antar section `1.5/1.25rem → 0.875rem`, padding kartu Saran Restock dirapatkan.

## [v1.53.4-stable] - 2026-06-29

### Changed (penyeragaman teks)
- Label tempo pembayaran → **"Jatuh Tempo Pembayaran"** di PDF nota (header), live preview, dan daftar nota.
- Subjudul login → **"CV Habil Sejahtera Bersama"** (sebelumnya "CV Habil").

## [v1.53.3-stable] - 2026-06-29

### Fixed (Nota PDF/preview + WA jatuh tempo)
- **No. HP customer di nota** dibersihkan dari karakter sampah (`*`, `,`, spasi ganda) via `cleanPhone`; nama–HP–alamat **lurus satu kolom** (`contactX = nameX`).
- **"JT:" → "Jatuh Tempo:"** di PDF header & live preview (NotaPreview). Preview juga sanitasi phone/address.
- **Pesan WA nota** kini ada baris **"Jatuh tempo pembayaran: <tgl>"** di bawah Total (`buildNotaWaMessage` +`dueDate`).

### Added (WA reminder per nota)
- Daftar Nota Penjualan: tombol **"💬 WA reminder"** di nota belum bayar → kirim pengingat jatuh tempo (`buildDueReminderMessage`: no nota + total + tgl jatuh tempo). Muncul hanya bila customer punya No. HP.
- CustomerList radar follow-up: ikon `📡` → `✨` + badge **"AI based"**.

## [v1.53.2-stable] - 2026-06-29

### Changed (UI density pass — batch 1)
- **CustomerList**: radar "Customer Lama Tak Order" dari kartu 3-kolom besar → **strip ringkas collapsible** (baris tipis + max-height scroll, tombol Sembunyikan/Lihat). Hemat scroll banyak.
- **index.css**: `.ui-toolbar` (padding/gap), `.ui-action-button` (min-height 2.5→2.25rem, padding/font), `.ui-search-box__input` (44→38px) dikompakkan → search bar & tombol app-wide lebih ramping.
- **SalesOrderList** & **InventoryDashboard**: `inputStyle` (padding 10→7px, font 14→13, radius) + tombol header (Buat Nota/Trash, headerBtn) diperkecil.
- Faktur (KPI/rekap distributor) & Daftar Harga redesign menyusul di batch berikut.

## [v1.53.1-stable] - 2026-06-29

### Fixed (CRM linkage nota ↔ customer)
- **164 nota lama dengan `customer_id` NULL** (nama diketik manual) di-backfill by exact name match → riwayat order per customer, customer card count, dan dormant/churn akurat. Contoh: CATUR LIMAS keliru "70 hari sepi" → benar (order terakhir 14 Jun, tidak dormant).
  - `sales.js` create+update: auto-resolve `customer_id` dari nama saat simpan kalau cocok tepat 1 customer (cegah recurrence). Sisa 4 null = nota terhapus + nama tak ada di master (legacy/test, diabaikan).

### Changed (Dashboard insight 1 zona AI + follow-up customer baru)
- Kartu **Saran Restock** & **Customer Perlu Follow-up** digabung ke dalam panel ringkasan mingguan (satu zona "AI based"), bukan 3 stack terpisah.
- `/insights/dormant` +tipe **`never`**: customer belum pernah order (0 nota final) tapi punya HP → masuk follow-up CRM. Kartu type-aware (badge "belum order" vs "X hari"). `CustomerList` radar filter `type!=never` (never-order sudah tampil di grid).

## [v1.53.0-stable] - 2026-06-29

### Added (Pesan WA nota lengkap)
- Sapaan WA pakai **nama customer + nomor nota + "CV Habil Sejahtera Bersama"**; tiap item +baris **No. Batch & ED**.
  - `waMessage.buildNotaWaMessage`: param `orderNumber`, header nama PT lengkap, sub-baris `Batch X · ED Y`. `SalesOrderList.currentWaMessage` enrich item (batch_no/ED dari batch terpilih/snapshot) + kirim orderNumber.

### Added (Rekomendasi harga per-customer)
- Di form nota, chip **rekomendasi harga berdasarkan kebiasaan customer** (mis. "CV Surya Sakti biasanya Rp78.000") + banding **harga umum** + tombol "Pakai".
  - `SalesOrderList`: `salesBaselines.price_mean` (per produk+customer, 180 hari) vs `product_master.sell_price`; apply ke `unit_price`. Data dari `/insights/baselines/sales`.

### Added (Insight Dashboard + dormant)
- Dashboard +2 kartu **"Saran Restock"** & **"Customer Lama Gak Order (>1 bulan)"** dengan tombol Chat WA, label **AI based**.
  - Endpoint baru `GET /insights/dormant` (last order > `min_days`, default 30; CTE 2-step gap→median). `CustomerList` radar pindah `/churn` → `/dormant(30)`; pesan WA guard median null + nama PT lengkap.

## [v1.52.8-stable] - 2026-06-27

### Fixed (Nama/HP/alamat panjang melar di nota)
- **Nama, No. HP, dan alamat customer panjang** kini membungkus ke baris berikutnya, tidak menarik melebar ke kanan / keluar area nota — di **preview live** maupun **PDF cetak**.
  - `NotaPreview`: `overflowWrap: 'anywhere'` + `wordBreak` pada nama/HP/alamat.
  - `generateNotaPDF`: nama & HP di-`splitTextToSize` (maxTextW konsisten dgn alamat), `addressY` mengikuti baris tambahan agar tidak tumpuk.

## [v1.52.7-stable] - 2026-06-27

### Added (Trash Nota info lengkap)
- **Modal Trash Nota** kini menampilkan detail lengkap (seperti baris nota yang di-expand): rincian produk (qty, satuan, HPP, harga, subtotal, margin), **No. Batch & ED**, **status bayar** (LUNAS + tanggal / BELUM BAYAR + jatuh tempo + sisa hari), tanggal nota, dan saluran.
  - `GET /sales/trash`: tambah `json_agg(items)` + `customer_phone` (mirror list utama).
  - `SalesOrderList` modal Trash dirombak: header + status bayar (`fmtDateDay`/`notaDaysDiff`) + daftar item (`hppIncFor`/`saleItemDisplayQty` → subtotal & margin, batch/ED).

## [v1.52.6-stable] - 2026-06-27

### Fixed (Nota/Faktur lama "hilang" dari daftar — limit list)
- **Nota & faktur lama (April–Mei) tidak muncul** padahal ada di DB. Penyebab: `GET /sales` & `GET /invoices` default `limit 100`, di-sort tanggal terbaru → 63 nota terlama (dari 163 aktif) terpotong. **Tidak ada data hilang.**
  - Backend: cap limit `500 → 5000` di kedua route.
  - Frontend: `salesAPI.getAll` & `invoicesAPI.getAll` kirim `params.limit = 5000` (sebelumnya tidak kirim → kena default 100).

## [v1.52.5-stable] - 2026-06-26

### Fixed (Edit No. Batch & ED faktur sudah posting stok)
- **Faktur yang sudah masuk stok kini tetap bisa edit No. Batch & Expired Date**. Sebelumnya `invoiceItemsChanged` ikut membandingkan `batch_number`/`expired_date` → perubahan metadata dianggap "ubah item" → backend menolak **400** ("Qty faktur posted tidak bisa diedit").
  - `PUT /invoices/:id`: guard baru `invoiceStockFieldsChanged` (bandingkan **produk + qtyBase + unit** saja). Tolak hanya jika field stok berubah.
  - Jalur `shouldPatchItemMeta`: update `invoice_items.batch_number/expired_date` + `inventory_batches` terkait (match `source_ref`+`product_id`+nilai lama; batch_no kosong default = invoice_number) **tanpa** menyentuh qty/mutasi stok. + audit log.

### Added (Nama hari di tanggal bayar)
- Tanggal **LUNAS/bayar** di Nota Penjualan (`paid_at`) & Faktur Pembelian (`payment_date`) kini menampilkan nama hari (mis. "Jumat, 26 Jun 2026").

## [v1.52.4-stable] - 2026-06-25

### Added (Info jatuh tempo lebih jelas)
- **Faktur Pembelian & Nota Penjualan**: di bawah badge "BELUM BAYAR" kini tampil **tanggal jatuh tempo + nama hari** (mis. "Selasa, 01 Jul 2026") dan **sisa hari dieja penuh** ("5 hari lagi", "Terlambat 3 hari", "Jatuh tempo hari ini"). User tak perlu buka Ubah untuk tahu tanggal/tempo.
  - `InvoiceList.getDueStatus`: singkatan `Xh` → `X hari`; tambah cabang `diff===0` ("hari ini") & selalu kembalikan status (termasuk >7 hari). Render due: baris tanggal+weekday (`formatLocalDate` `weekday:'long'`) di atas badge relatif; blok `JT: date` lama dihapus (redundant).
  - `SalesOrderList`: helper `fmtDateDay` (with weekday); blok info due dirombak agar selalu menampilkan tanggal+hari lalu baris relatif berwarna.

## [v1.52.3-stable] - 2026-06-25

### Fixed (Harga Offline = Inventory, satu sumber)
- **Offline sinkron dua arah dengan Inventory**: harga Offline di Daftar Harga sebelumnya pakai override `price_list_entries` yang bisa "nyangkut" di harga lama walau `sell_price` inventory sudah berubah (mis. Entrakid Offline Rp66.000 padahal Excel Rp70.000).
  - Offline kini = `product_master.sell_price` (single source): GET `list_price` offline = NULL (selalu ikut sell_price); PUT `channel=offline` → `UPDATE product_master.sell_price`. Ubah di Inventory atau di Daftar Harga sama-sama nyambung.
  - 13 override offline lama dihapus dari prod. Shopee & Tokopedia/TikTok tetap pakai override per-saluran sendiri (fallback ke sell_price kalau kosong).
  - `PriceListPage`: `saveChannel` offline patch `sell_price`; stat "sudah di-set" & filter "belum di-set" berbasis `sell_price`.

### Changed (Cetak A4)
- Daftar Harga A4 dipecah jadi kolom terpisah: `No | Kode | Nama Produk | Harga Eceran | Isi/Karton | Harga/Karton` (dari `pack_size` & `sell_price_pack`).

## [v1.52.2-stable] - 2026-06-25

### Fixed (Satuan pcs/karton + Daftar Harga)
- **Bug satuan pcs ke-treat sebagai karton**: produk dengan `pack_size>1` tapi `pack_unit` NULL atau sama dengan base unit (`pcs`) membuat satuan `pcs` salah dikali isi karton (mis. `3 pcs` jadi `72 pcs`, harga jual ikut harga per-karton).
  - Fix DB prod: 49 produk → `pack_unit='karton'` (uom `isPackUnit` hanya aktif kalau `unit===pack_unit`; `pack_unit='pcs'` bikin base unit dianggap pack). Sekarang `pcs` = 1 biji, `karton` = sesuai isi.
- **Update harga & HPP massal dari Excel**: `product_master` (hna=HPP/1.11, sell_price, pack_size, sell_price_pack) di-update untuk 61 produk; `inventory_batches.hna` diisi untuk 21 batch hasil opname yang HNA-nya 0.
  - Snapshot `sales_items` & cost batch riil **tidak disentuh** → nota lama tidak berubah, hanya nota baru ikut harga baru.

### Fixed (Draft Nota)
- **Batch terpilih muncul saat draft dipulihkan**: `loadDraft` dulu mengosongkan `itemBatches` sehingga batch picker (render saat `batches.length>0`) hilang dan batch yang sebelumnya dipilih tak tampil sampai diklik manual. Kini fetch `getProductBatches` per item + re-match batch terpilih (by id, fallback batch_no), mirror alur `openEdit`.

## [v1.52.1-stable] - 2026-06-19

### Added (Faktur Pembelian)
- **Status pembayaran klik-cepat**: badge `BELUM BAYAR`/`SUDAH DIBAYAR` di daftar faktur kini bisa diklik → modal pilih **tanggal bayar** (mirror Nota Penjualan), tanpa buka form Ubah penuh.
  - Backend `PATCH /invoices/:id/payment-status` (set `status` + `payment_date`, tidak menyentuh item/stok, + audit log `PAYMENT_STATUS`).
  - `invoicesAPI.updatePaymentStatus`; InvoiceList badge → tombol → `paymentModal` (optimistic `upsertInvoiceCache`). Saat sudah lunas ada tombol "Tandai Belum Bayar".

### Fixed (quick fixes UI — batch)
- **Faktur — gap raksasa saat filter dibuka**: card `.ui-toolbar` (flex column) + `flex-wrap: wrap` bikin panel filter melar (667px). Tambah `flexWrap: "nowrap"`.
- **Faktur — modal pembayaran "terlalu center"**: overlay `zIndex` 2000 → 99999 (ketutup sidebar z-9999); sekarang nutup penuh kayak modal lain. Modal Trash Nota juga (1000 → 99999).
- **Nota — layout toolbar disamakan Faktur**: baris aksi tunggal `[Buat Nota][Trash]` kiri · draft tengah · `[Terlambat][Jatuh Tempo]` kanan, di atas filter (dipindah dari breadcrumb/banner terpisah).
- **Nota & Faktur — banner draft tersimpan**: kotak jadi oren **opaque** (readable, sebelumnya `warning-soft` 12% transparan tembus gradient), tombol **Hapus** merah solid, + **toast "Draft tersimpan sudah dihapus"** saat draft dihapus.
- **Customer — radar churn tidak "kedip"**: hapus skeleton "menyiapkan…"; panel tampil hanya saat ada data.
- **Dashboard — card "Pergerakan Stok 30 Hari"** tidak lagi melar kosong (grid `items-start`).
- **Dashboard — Manajemen Tugas** saat dibuka melebar **penuh** (`lg:col-span-2`, sebelumnya separuh karena jadi item ke-3 grid 2-kolom).

## [v1.52.0-stable] - 2026-06-19

### Added (Nota Penjualan)
- **Badge jatuh tempo** di atas daftar: `⚠ X Terlambat` (merah) & `🕒 X Jatuh Tempo` (oranye), **klik → filter** nota terkait; tombol Reset muncul saat filter aktif. Basis: `due_date` & `payment_status !== "paid"`, ≤7 hari = jatuh tempo.
- **Trash nota** (soft-delete + restore):
  - Backend `GET /sales/trash` (is_deleted=TRUE) + `PUT /sales/:id/restore`.
  - Restore **memotong ulang stok** dari batch yang sama (delete nota me-reverse stok). Hitungan pakai **net outstanding** = Σ(`nota-cancelled` in) − Σ(`nota-restored` out) → aman untuk siklus delete→restore berulang. Mutasi restore pakai `reference_type='nota-restored'` agar delete berikutnya tak dobel-reverse.
  - **Guard**: kalau stok batch sudah terpakai (kurang), restore **ditolak** (jangan korup inventory) — arahkan koreksi via Stok Opname.
  - `salesAPI.getTrash/restore`; UI tombol Trash + modal (skeleton loading + tombol Pulihkan per nota).

### Changed
- **`notaDaysDiff`** diperkuat: tangani `due_date` ISO penuh maupun date-only (cegah `NaN`).
- **Banner draft nota**: tombol **"Hapus Draft"** kini danger-soft (kontras jelas di light & dark) + ikon trash.

## [v1.51.4-stable] - 2026-06-19

### Changed (Optimistic UI — create/edit nota & faktur)
- Simpan nota/faktur kini **optimistic**: daftar langsung memperlihatkan baris baru/perubahan tanpa menunggu refetch.
  - `SalesOrderList`: `+useQueryClient`, `upsertOrderCache(res.data)` patch `qk.salesList` (nota POST/PUT return full row).
  - `InvoiceList`: `upsertInvoiceCache(res.data / res.data.invoice)` patch `qk.invoicesList` (faktur PUT return row, POST return `{invoice}`).
  - Upsert by `id` (create → prepend bila id baru, edit → merge). `fetchOrders()`/`fetchInvoices()` tetap dipanggil untuk **rekonsiliasi** (items `json_agg` & derived fields yang tidak ada di `RETURNING`).
- Melengkapi optimistic yang sudah ada di Distributor & Daftar Harga.

## [v1.51.3-stable] - 2026-06-19

### Changed (P4 — polish fitur saran otomatis)
- **Branding "Mini AI" dihapus dari UI**. Label `Mini AI: Biasanya beli` di form Nota → `✨ Biasanya dibeli customer`; badge dev `non-blocking` dihapus (tidak perlu dilihat operator).
- **Design language diselaraskan** dengan kartu Dashboard (gaya `✨ Saran`), plus **skeleton loading** saat data insight disiapkan:
  - `SalesOrderList`: skeleton chips di panel riwayat produk customer.
  - `InventoryDashboard`: `insightsLoading` → Saran Restock tampil skeleton dulu (tidak muncul tiba-tiba).
  - `CustomerList`: `churnLoading` → panel radar churn tampil skeleton.
- Komentar kode `mini-AI` dinetralkan jadi `insight rule-based`; docs `SUPERAPP_BRAIN.md` & `docs/UPCOMING_FEATURES_RULES.md` ikut diselaraskan.
- Entri RELEASES/CHANGELOG historis (v1.27/v1.28) **tidak diubah** (catatan rilis tetap akurat).

## [v1.51.2-stable] - 2026-06-19

### Changed
- **Sesi login 15 menit → 4 jam** (permintaan owner). Operator tidak lagi cepat ke-logout saat menginput.
  - `backend/routes/auth.js`: default `expiresIn` `'15m'` → `'4h'` (tetap bisa di-override via env `JWT_EXPIRE`).
  - `.env` / `.env.example`: `JWT_EXPIRE=4h`.
  - Catatan deploy: bila prod masih 15m setelah rilis, berarti env `JWT_EXPIRE` di Vercel backend masih di-set `15m` — perlu diubah/dihapus manual dari dashboard Vercel.

## [v1.51.1-stable] - 2026-06-18

### Fixed
- **Dashboard crash setelah login** (hotfix): akar masalah = menu Distributor di Sidebar memakai `Icons.Truck`, tetapi ikon `Truck` belum diekspor dari registry `common/Icon`. React merender komponen `undefined` dan jatuh ke fallback "Terjadi gangguan".
  - `common/Icon` sekarang mengekspos wrapper `Truck`.
  - Test harness komponen yang memakai TanStack Query diperbaiki dengan `QueryClientProvider`.

## [v1.51.0-stable] - 2026-06-18

### Fixed
- **Layar putih kosong setelah login** (hotfix): akar masalah = `ChunkLoadError` — browser/tab masih memegang `index.html` lama yang menunjuk chunk JS yang sudah terhapus pasca redeploy (umum setelah banyak deploy beruntun). Bukan crash kode (render Dashboard terbukti bersih lewat test dengan `QueryClientProvider`).
  - `+common/ErrorBoundary` di root (bungkus `AppRoutes`): `ChunkLoadError` → `window.location.reload()` sekali (guard `sessionStorage` anti-loop, di-reset saat konten sukses mount); error render lain → fallback "Muat Ulang" (bukan layar putih).
- **Workaround langsung** untuk yang sudah kena: hard refresh (Cmd/Ctrl+Shift+R).

## [v1.50.0-stable] - 2026-06-18

### Added
- **Pagination di semua halaman daftar** (P3 selesai): komponen `common/Pagination.jsx` reusable (pilih jumlah/halaman + opsi "Semua" + prev/next + ringkasan "1–N dari total").
  - Nota Penjualan (default **20**), Customer (**20**), Surat Pesanan (default **10**), Daftar Harga (**20**). Inventory (**20** + Semua) & Faktur sudah ada sebelumnya.
  - Daftar Harga: slice flat dulu lalu di-group per kategori; reset ke halaman 1 saat filter/sort berubah.

## [v1.49.0-stable] - 2026-06-18

### Added
- **Tandai Lunas massal (Nota)**: centang beberapa nota → modal pilih tanggal → semua ditandai LUNAS serentak (`salesAPI.updatePaymentStatus` per nota non-paid + refetch).
- **Detail nota tampilkan batch + ED** per produk (dari `batch_no_snapshot` / `expired_date_snapshot`).

### Changed
- **Label jatuh tempo** Nota diperjelas: "JT" → "Jatuh Tempo Pembayaran" / "Jatuh tempo X hari lagi" / "Terlambat bayar X hari".
- **Nota PDF + preview**: hapus prefix "No. HP:" dan "Alamat:" — tampil nilainya langsung.
- **Tombol pulihkan draft** (Nota & Faktur) disamakan gaya tombol utama (`btn-primary`).

> Filter sudah/belum bayar + badge terlambat/jatuh tempo sudah ada dari rilis sebelumnya. Pagination Nota/Customer/SP/Daftar Harga & P4 (mini-AI polish) menyusul.

## [v1.48.0-stable] - 2026-06-18

### Changed
- **Inventory pagination**: default baris per halaman 10 → **20**, + opsi **"Semua"** (tampilkan semua produk tanpa paging).
- **Pengaturan profitabilitas**: tombol "Simpan Ambang" → "Simpan" (P5 #12).

> Pagination Nota Penjualan, Customer, Surat Pesanan, dan Daftar Harga menyusul.

## [v1.47.0-stable] - 2026-06-18

### Added
- **Menu Master Distributor** (sidebar, ikon truk, setelah Customer). Halaman kelola distributor: nama, kode singkat, nama sales, no HP sales (klik → WhatsApp). CRUD penuh seperti Master Customer.
  - `DistributorList.jsx` (TanStack `useDistributors`, cache dibagi dengan Faktur & Surat Pesanan); route `/distributors`; entri Sidebar (`Truck`).
  - `distributorsAPI.update` baru (PATCH rename + field salesman/short_code; `rename` lama hanya kirim nama sehingga meng-null-kan field).

## [v1.46.0-stable] - 2026-06-18

### Performance
- **Migrasi TanStack Query (fase 2 — P1 SELESAI): Daftar Harga, Faktur, Nota, Dashboard**. Keempat halaman ini kini load instan saat dikunjungi ulang (cache + stale-while-revalidate). Seluruh halaman utama + data master (produk/customer/distributor) kini berbagi cache.
  - `PriceListPage`: `rows`+`feeProfiles` → useQuery; optimistic harga via `setQueryData`; buffer `vals` di-seed sekali (ref) agar tak menimpa ketikan.
  - `InvoiceList` (Faktur): `invoices`/`distributors` → hook; `products`/`purchaseOrders` via `useMemo` transform (option shape / filter draft); optimistic distributor add/remove/rename + invoice rename via `setQueryData`.
  - `SalesOrderList` (Nota): `orders`/`customers`/`products` → hook; `products` buang ONGKIR via `useMemo`.
  - `Dashboard`: `stats` (normalisasi array via `useMemo` dari `useDashboardStats`) + `weekly` (`useWeeklySummary`); heatmap & daily-notas tetap param-driven.
  - Pola seragam: `fetchX()` dialias ke `refetch`; mount-fetch dihapus (otomatis via hook). Tidak ada perubahan logika bisnis.

## [v1.45.0-stable] - 2026-06-18

### Performance
- **Migrasi TanStack Query (fase 1): Surat Pesanan & Inventory**. Daftar SP & Inventory kini load instan saat dikunjungi ulang (cache + stale-while-revalidate). Data master (produk/customer/distributor) di-fetch sekali & dibagi antar halaman.
  - Fondasi: `qk` diperluas (sales, invoices, purchase-orders, distributors, inventory-alerts, price-list, fee-profiles, weekly-summary, dll); `useMasterData` ditambah hook per-domain (`useDistributors`, `usePurchaseOrders`, `useInventoryAlerts`, `useInvoices`, `useSalesOrders`, `usePriceList`, `useFeeProfiles`, `useWeeklySummary`, `useDashboardStats`); `fetchProductsList` limit 2000; `dashboardAPI` ditambah di `api.js`.
  - `PurchaseOrderList` & `InventoryDashboard`: mount-fetch (orders/products/distributors/alerts) → hook useQuery; `fetchX()` di handler mutasi dialias ke `refetch` (perilaku refresh tetap).
  - Fase berikutnya: Daftar Harga, Faktur, Nota Penjualan, Dashboard (+ optimistic UI).

## [v1.44.0-stable] - 2026-06-18

### Fixed
- **HPP nota dibekukan (snapshot) + sinkron manual**: HPP per item nota kini memakai harga beli **saat barang terjual** dan **tidak lagi otomatis berubah** ketika nota dibuka di menu Edit. Sebelumnya (v1.23.1) edit-load menarik ulang `unit_hpp` dari batch terkini → HPP terasa "berubah-ubah" dan bisa salah saat HNA batch dikoreksi. Sekarang laba historis stabil.
  - Koreksi HPP: di Edit nota tersedia tombol **"↻ Perbarui HPP dari batch terkini"** (opt-in, per item, berdasarkan batch yang sama dengan snapshot; batch legacy di-skip). Operator yang memutuskan kapan sinkron, lalu Simpan.
  - Memilih batch lain dari dropdown tetap memperbarui HPP (memang disengaja).
  - Kebijakan dikonfirmasi: **snapshot beku + sinkron manual** (bukan auto-refresh / live).

## [v1.43.0-stable] - 2026-06-17

### Fixed
- **PPN per-faktur/per-batch (FLEKSIBEL, bukan global)**: setiap stok kini menyimpan tarif PPN-nya sendiri. Default **11%** (kita tidak tahu faktur berikutnya 11% atau 12% — default aman = norma historis); tiap faktur bisa dipilih **11% atau 12%** secara manual di form (mis. kasus Nescafe yang dibeli @12%). Tarif menjalar konsisten ke Inventory → HPP → laba kotor nota: stok 11% tetap 11%, stok 12% tetap 12%. **Tidak ada lagi pukul rata 12%** (mengakhiri akar masalah regresi v1.40).
  - Kolom baru: `inventory_batches.ppn_rate` (DEF 0.11), `invoices.ppn_rate` (DEF 0.11), `sales_items.unit_hpp_ppn_rate` (NULL→fallback 0.11).
  - Derivasi: `fefo-hna` & `rupiah.hppForBatch` pakai `COALESCE(ppn_rate, 0.11)`; agregat dashboard/reports/insights via `tax.hppSqlForSalesItem` (rate per-baris, bukan param global); nota snapshot rate batch saat jual.
  - Form faktur: selektor 11%/12% (default **11%**), threaded ke kalkulasi item/total/payload + load/draft/PO.
  - Data prod: batch 110 (Nescafe Classic 90 g) + faktur `SI2606389526` di-set 0.12; 106 batch lain tetap 0.11.
- **Alert Inventory "Harus Dikeluarkan"**: jendela diperluas dari 90 → **120 hari (≤4 bulan)** dan kini **menyertakan stok yang sudah lewat ED** (paling urgent). Filter & badge ED ikut menyesuaikan.

## [v1.42.0-stable] - 2026-06-17

### Fixed
- **Regresi HPP Inventory 12%**: revert PPN_RATE global 0.12→0.11. Update PPN sebelumnya (v1.40) membuat derivasi HPP semua stok jadi ×1,12 padahal stok lama dibeli @11%. Tidak ada data stored yang berubah — hanya rate turunan. PPN 12% untuk pembelian baru akan ditangani per-faktur/per-batch (kolom `ppn_rate`) menyusul.
- **Customer**: migrasi ke TanStack Query (useCustomers) → load instan dari cache; teks alamat/no HP di light mode diubah dari border-strong → text (hitam, readable).

## [v1.41.0-stable] - 2026-06-17

### Added
- **Fondasi caching TanStack Query**: `QueryClientProvider` + `lib/queryClient` (stale-while-revalidate) + `hooks/useMasterData` (useProducts/useCustomers) + prefetch data master saat idle setelah login. Tujuan: kunjungan halaman berikutnya tampil instan dari cache. Migrasi konsumer per-halaman + optimistic UI + keep-warm cold-start menyusul.

## [v1.40.0-stable] - 2026-06-17

### Changed
- **PPN 11% → 12%** (tarif pajak terbaru) di semua perhitungan HNA↔HPP, nota, dan faktur. Konstanta tunggal (`tax.js` backend + `rupiah.js` frontend); `generateNotaPDF` & rekap CSV faktur memakai rate dinamis. PPN faktur tersimpan per-faktur (`ppn_masukan`) sehingga **faktur lama tidak berubah** — hanya derivasi HPP/HNA live & transaksi baru yang memakai 12%.
- **Dashboard Aktivitas Nota**: kalender di-tengah saat panel detail ditutup (hapus ruang kosong kanan).
- **Manajemen Tugas**: saat dibuka, kolom kanban melebar penuh (flex-1) — tidak lagi sempit di kiri.

## [v1.39.0-stable] - 2026-06-16

### Added
- **Riwayat (audit-log) perubahan batch**: tabel `batch_audit_log` mencatat perubahan nomor batch / tanggal kadaluarsa / HNA tiap kali batch diedit (`PUT /inventory/batches/:id`), dapat dibaca via `GET /inventory/batches/:id/audit`. Berguna melacak kasus "batch dulu kosong lalu diisi". Mulai mencatat sejak rilis ini (perubahan lampau tidak terekam).

### Fixed
- **Konsistensi nama nota → produk**: 25 alias ditambahkan untuk nama-nama lama di nota yang sebelumnya tidak cocok dengan master (mis. ENTRAMIX 555, DIANERAL, PEPTISOL, TS SWEET DIABTX, DUS NASI/SNACK, dll), sehingga batch-nya muncul konsisten. Sisa belum dipetakan: OMELA 1 CTN (ambigu 2 produk Omela), MIKA NASI (belum ada di master), LAIN-LAIN (generik).

## [v1.38.0-stable] - 2026-06-16

### Changed
- **Aktivitas Nota Harian (heatmap) dipoles**: tile kalender simetris (kotak, tidak kelebaran) dengan lebar kalender dibatasi + panel detail mengisi sisa ruang; saat dibuka langsung menampilkan detail tanggal hari ini; legend warna diberi keterangan (Sepi → Ramai, makin ungu = makin banyak nota); panah bulan berikutnya tampil abu-abu + non-aktif saat sudah di bulan berjalan (tidak lagi tak terlihat).

## [v1.37.0-stable] - 2026-06-16

### Fixed
- **Konsistensi batch di Nota Penjualan**: saat buat nota baru, dropdown batch kini menampilkan SEMUA batch produk (termasuk stok 0, expired, atau tanpa nomor batch) — konsisten dengan mode edit — sehingga batch + ED selalu bisa dipilih dan tampil di nota. Default tetap FEFO (batch in-stock, ED terdekat). Catatan: nama produk yang tidak terdaftar di master (mis. "ENTRAMIX 555" vs "Entramix Vanila 555 g") tetap tidak menarik batch — perlu disamakan namanya / ditambah alias.

## [v1.36.0-stable] - 2026-06-16

### Changed
- **Aktivitas Nota Harian (heatmap) dirombak**: tile kalender lebih ringkas (h-12/md:h-14); panel detail nota muncul di sebelah kanan saat tile diklik (bukan di bawah). Setiap nota pada detail dapat diklik untuk langsung membuka edit nota tersebut (navigate ke Nota Penjualan + auto-open edit via order_number).

## [v1.35.0-stable] - 2026-06-16

### Changed
- **Breadcrumb tidak dobel + Dashboard clickable**: Nota, Faktur, Customer, Surat Pesanan, dan Inventory kini pakai satu komponen breadcrumb (count badge + tombol aksi sejajar). "Dashboard" bisa diklik untuk kembali.
- **Inventory**: tombol aksi (Produk/Stok Masuk/Stok Keluar/Opname/Cetak Template) dipindah sejajar tab Produk/Alert.
- **Dashboard**: jarak antar-bagian dirapatkan (mb-6→mb-4); posisi Catatan Developer & Version Release Notes ditukar; popup Catatan Developer kini center (createPortal) dan baris "Ekspektasi Performa" dihapus.
- **Faktur**: kotak Terlambat/Jatuh Tempo dibuat warna penuh agar terbaca; banner draft dipindah ringkas ke baris tombol (antara Trash dan Terlambat).

## [v1.34.0-stable] - 2026-06-15

### Changed
- **Daftar Harga ikut Inventory untuk sel kosong**: harga channel (Offline/Shopee/Tokopedia) yang belum di-set kini menampilkan harga jual Inventory sebagai acuan (ghost + label "ikut inventory"). Mengisi harga menyimpannya terpisah di Daftar Harga tanpa mengubah harga di Inventory.

## [v1.33.0-stable] - 2026-06-15

### Changed
- **Header semua halaman dirapikan**: Nota Penjualan, Faktur Pembelian, Master Customer, Surat Pesanan, dan Inventory kini memakai breadcrumb ringkas ("Dashboard › Halaman · N tercatat") menggantikan judul besar 2rem — hemat ruang, daftar/isi langsung terlihat. Tombol Buat Nota dipindah ke antara filter dan daftar nota.

## [v1.32.0-stable] - 2026-06-15

### Changed
- **Dashboard ditata ulang**: metrik utama (Total Penjualan, Laba Kotor, Surat Pesanan Aktif, Stok Low/Expired) digabung jadi satu kotak ringkas dibagi 4 di bagian atas agar langsung terbaca. Akses Cepat dipindah ke bawah ringkasan/KPI. Manajemen Tugas kini collapsible dengan animasi dan default tertutup (jarang dipakai → hemat ruang).

## [v1.31.0-stable] - 2026-06-15

### Added
- **Estimasi berat paket Nota Penjualan**: berat produk disimpan per satuan eceran di Inventory, berat kemasan bisa diisi per nota, total berat tersimpan sebagai snapshot, tampil live di form nota, dan ikut tercetak di PDF nota customer bila nilainya tersedia.

## [v1.30.0-stable] - 2026-06-15

### Added
- **Akses Cepat dipindah ke atas** (antara Ringkasan Minggu Ini & Manajemen Tugas) + tombol baru **Buat Faktur Pembelian**. Tombol Buat Nota/SP/Faktur sekarang langsung membuka form create di tab terkait (navigate + auto-open modal), bukan cuma pindah halaman.

### Changed
- Cache master data (customer/produk/distributor) dipersingkat dari 5 menit → **60 detik**, supaya perubahan data antar perangkat operator (Harun/Fivin/Ferry) lebih cepat sinkron.

### Fixed
- **Ringkasan Mingguan**: produk yang pernah di-rename (mis. Tropicana Slim Classic 160) tidak lagi kebaca 2x (naik + turun) karena beda penulisan nama snapshot lama vs master. Movers sekarang grup by nama canonical (master + alias); 7 alias produk lama yang kelewat saat rename Fase 0 sudah di-seed.
- **Customer CATUR LIMAS** yang hanya ada sebagai teks di 1 nota lama kini ditambahkan ke master + nota lama di-link, jadi muncul di dropdown Buat Nota.

## [v1.29.0-stable] - 2026-06-14

### Added
- **Halaman Finance**: hutang ke distributor & piutang dari customer dalam satu tampilan. Faktur belum lunas bisa ditandai lunas langsung dari sini. Khusus role direktur.
- **Export Excel laporan bulanan**: unduh Ringkasan + Nota Penjualan + Faktur Pembelian dalam satu file `.xlsx` langsung dari halaman Finance.
- **Heatmap kalender bulan penuh**: Aktivitas Nota Harian sekarang tampil per bulan dengan navigasi prev/next. Klik tile untuk lihat daftar nota lengkap hari itu beserta customer dan status bayar.

### Fixed
- Grafik Pergerakan Stok 30 Hari tidak lagi meledak oleh data outlier ONGKIR (qty 999.999) — query sekarang hanya hitung produk yang punya KODE.

## [v1.28.4-stable] - 2026-06-13

### Changed
- Saran Harga sekarang pakai pembulatan psikologis yang lebih halus untuk rentang harga kecil, jadi BEP/Laba Tipis/Laba Sehat/Aman Promo tidak lagi jatuh ke angka yang sama terus.
- Tiap kartu saran harga kini bisa diklik langsung untuk memakai tier itu, bukan cuma tombol bawah.

## [v1.28.3-stable] - 2026-06-13

### Changed
- Row Inventory dan detail drawer sekarang baca HNA/HPP dari batch aktif terbaru, jadi batch baru langsung kelihatan di list walau `product_master.hna` masih kosong.
- Refresh inventory setelah batch mutasi juga ikut narik insight stack, supaya Saran Restock tidak stale.

## [v1.28.2-stable] - 2026-06-13

### Changed
- Daftar Harga tidak lagi menutup backdrop Vanta dengan lapisan abu-abu; halaman jadi transparan saat mode backdrop aktif, jadi UI belakangnya lebih menyatu.

## [v1.28.1-stable] - 2026-06-13

### Changed
- Ringkasan Minggu Ini sekarang menyatu ke stack header Dashboard, jadi bukan card terpisah lagi di bawah board tugas.

## [v1.28.0-stable] - 2026-06-13

### Added — Mini AI (rule-based, tanpa API eksternal)
- **#7 Ringkasan Minggu Ini (Dashboard)**: kartu omzet & margin 7 hari terakhir vs minggu sebelumnya + produk naik-daun/melambat, dirangkai jadi kalimat. Endpoint `GET /api/insights/weekly-summary`.
- **#2 Saran Restock (Stok)**: prediksi habis stok dari kecepatan jual (blend 30d/90d base-pcs) → "habis ±N hari · biasa order M". Endpoint `GET /api/insights/restock`.
- **#9 Skor Kesehatan Produk A–E (Stok)**: bobot perputaran 30 + margin 30 + tren 20 + risiko ED 20. Badge + tooltip rincian. Endpoint `GET /api/insights/product-health`.
- **#5 Radar Customer Hilang (Customer)**: customer yang lewat 2× interval order normal (median interval via LAG + PERCENTILE_CONT) + tombol WA follow-up. Endpoint `GET /api/insights/churn`.
- **#10 Sering Dibeli Bersama (Nota)**: market-basket self-join 180 hari → chip "+ produk (confidence%)" 1-klik tambah. Endpoint `GET /api/insights/copurchase`.
- **#3 Deteksi Anomali Input**: qty nota tak biasa (z-score, `GET /api/insights/baselines/sales`) & HNA faktur menyimpang >40% dari median (`GET /api/insights/baselines/purchase`) — warning non-blocking.
- **#1 Penjaga Harga Rugi (Nota)**: konfirmasi modal sebelum simpan kalau ada item dijual di bawah HPP.

### Backend
- Route baru `routes/insights.js` (auth, parameterized, satu query efisien/endpoint, formula HPP `unitHppCostSql` konsisten dashboard.js).
- `sales_orders.settlement_amount` (idempotent ALTER) sebagai fondasi #6 Fee Marketplace Belajar — endpoint `GET /api/insights/effective-fees` siap; UI input settlement + saran fee ditunda (nota belum per-platform).

### Safety
- Semua fitur non-blocking, read-only kecuali kolom baru idempotent. Tidak menyentuh stok, batch, FEFO, HNA/HPP/PPN, payload simpan inti, atau generator PDF.

## [v1.27.0-stable] - 2026-06-13

### Added
- **Mini AI awal di Nota Penjualan**: form Nota sekarang punya warning non-blocking kalau harga jual berada di bawah HPP atau margin terlalu tipis, sehingga operator bisa koreksi sebelum simpan tanpa mengubah flow lama.
- **Insight customer “Biasanya Beli”**: ketika customer dipilih, form menampilkan produk yang sering dibeli berdasarkan riwayat penjualan. Chip bisa diklik untuk prefill baris produk lewat jalur batch/HPP existing.
- **Draft pesan WhatsApp**: form Nota menyediakan tombol salin draft WA dan buka WhatsApp dari ringkasan nota saat ini.
- **Endpoint insight read-only**: tambah `GET /api/insights/customer/:id` yang auth-protected dan parameterized untuk riwayat pembelian customer.

### Safety
- Semua fitur Mini AI v1.27.0 bersifat non-blocking dan tidak mengubah payload simpan Nota, stok, batch, FEFO, HNA/HPP/PPN, atau generator PDF.

## [v1.26.2-stable] - 2026-06-13

### Changed
- **Upcoming Features audit**: item roadmap di popup Changelog & Roadmap dibuat lebih spesifik. Export PDF/Excel tidak lagi ditulis generik karena sebagian export sudah ada; gap yang tersisa sekarang disebut sebagai **Export Excel laporan bulanan profesional**.
- **Roadmap rules untuk agent berikutnya**: tambah `docs/UPCOMING_FEATURES_RULES.md` agar setiap AI yang bump versi wajib mengecek `upcoming`, memindahkan fitur shipped ke `RELEASES`, dan tidak meninggalkan roadmap yang misleading.

## [v1.26.1-stable] - 2026-06-13

### Changed
- **Daftar Harga UI recovery**: tabel desktop dibuat lebih lega dan scannable, input harga per saluran minimal 44px, tombol ✨ saran harga dan 🕘 riwayat lebih konsisten, header/toolbar dibuat surface solid agar light/dark tetap terbaca.
- **Modal Biaya Admin lebih usable**: modal sekarang centered, tinggi dibatasi `calc(100dvh - 32px)`, isi scroll sendiri, profil fee tampil sebagai kartu 2 kolom di desktop / 1 kolom di mobile, field fee lebih besar, dan status "belum disimpan" terlihat jelas per profil.

## [v1.26.0-stable] - 2026-06-13

### Added
- **Harga per saluran di Daftar Harga**: `price_list_entries` +kolom `channel` (offline/shopee/tokopedia_tiktok, default offline — data lama otomatis jadi offline) + index `(product_id, channel, effective_date DESC, id DESC)`. GET `/api/price-list` mengembalikan harga terkini per 3 saluran (window function rn=1 per channel); PUT menerima `channel` dan idempoten per saluran; history menyertakan channel.
- **UI 3 kolom harga inline**: tiap saluran = kotak isian langsung di tabel (Enter = simpan, efektif otomatis hari ini; Escape = batal; border biru = belum disimpan). Hint di bawah harga online: perkiraan **bersih setelah fee efektif** marketplace + margin vs HPP (hijau/merah). Tombol ✨ per saluran membuka SuggestDrawer dengan platform preset, "Pakai harga" langsung tersimpan ke saluran itu. Tombol 🕘 per produk = modal riwayat harga semua saluran.
- **✨ Harga Pintar (form nota)**: pilih produk → harga jual auto-isi dari Daftar Harga sesuai saluran nota (offline→offline; online→shopee, fallback tokopedia_tiktok) + toast sumber harga; fallback tetap `sell_price` master.

### Changed
- Daftar Harga dirapikan mengikuti design language halaman Nota/Faktur: pill status berwarna di header (✓ hijau sudah di-set, ⏳ amber belum), kode produk monospace biru, header kategori pakai `--color-primary-soft`, tombol Cetak A4 bergaya pill + shadow, toolbar hint "Enter untuk simpan". Update harga tanpa refetch penuh (state lokal).

## [v1.25.1-stable] - 2026-06-13

### Added
- **Metode pembayaran "Kartu Kredit" + fee EDC di nota**: kolom baru `sales_orders.payment_fee_rate/payment_fee_mode/payment_fee`. Dua mode: **absorb** (harga customer tetap; `fee = total × r` dipotong dari `gross_profit` payload + snapshot AUDIT-LS-06; TIDAK tampil di nota) dan **pass_on** (tagihan di-gross-up `fee = total × r/(1−r)` supaya net yang diterima tetap = total — margin utuh; baris "Biaya Kartu Kredit" tercetak di PDF & preview, TANPA PPN, `productTotal = total − ongkir − ccFee`).
- Form nota: opsi "Kartu Kredit" → panel fee (persen prefill dari fee profile `offline/credit_card` di Biaya Admin, bisa diubah per nota) + toggle "Potong margin"/"Bebankan ke customer" + kalkulasi live "customer bayar X / margin terpotong Y".
- Breakdown margin expand & `computeNotaMargin` ikut motong fee absorb (pass_on netral); Dashboard `qTotalLaba`/`qPrevLaba` minus fee absorb (konsisten snapshot).
- NotaPreview: blok total kini menampilkan baris **Ongkir** (dulu preview hanya total produk) + baris Biaya Kartu Kredit saat pass_on; terbilang pakai total bayar penuh.

## [v1.25.0-stable] - 2026-06-13

### Added
- **Pricing engine — Saran Harga per marketplace** (`backend/utils/pricingEngine.js`, pure + 36 unit test `scripts/test-pricing-engine.js`): rumus `recommended = (hpp_total + packing_fee + target_profit + fixed_order_fee) / (1 − total_variable_fee_rate)`; mode fee **effective** (pakai `safe_effective_fee_rate` dari riwayat, `fixed_order_fee` dipaksa 0 — anti double-count) vs **official** (admin_rate + service_rate + fixed); output: harga BEP / laba tipis (+5%) / laba sehat (+15%) / aman promo, pembulatan psikologis selalu ke atas (…900: 49.900, 54.900, 129.900), estimasi penghasilan bersih + laba + margin %, warning laba negatif & warning rugi saat campaign/voucher boost (Tokopedia/TikTok dihitung pakai rate boost 32%).
- **Tabel `marketplace_fee_profiles`** (seed 8 profil: Shopee F&B 18,5% / Shopee Kesehatan 19,5% / Shopee umum 20% / Tokopedia-TikTok 19% / voucher boost 32% / offline tunai 0% / QRIS 0,7% / kartu kredit EDC 2,5%): fee bisa diedit dari dashboard (tombol **⚙️ Biaya Admin** di Daftar Harga), kolom `source` menyimpan asal angka (official / historical_order / manual_override) dengan prioritas resolve historical > manual > official; seed `ON CONFLICT DO NOTHING` supaya edit admin tidak ketimpa cold start.
- **Drawer "✨ Saran"** di Daftar Harga: pilih marketplace, isi bundle + biaya packing + biaya promo opsional (diskon toko/affiliate/campaign %), hasil real-time (debounce 350ms), tombol "Pakai harga" langsung mengisi form Set Harga. Endpoint `POST /api/price-list/recommend` + `GET/PUT /api/price-list/fee-profiles`.
- `utils/pricingEngine.applyPaymentFee()`: helper fee metode bayar (kartu kredit dkk) mode `absorb` (margin dipotong) vs `pass_on` (tagihan di-gross-up supaya net utuh) — disiapkan untuk integrasi pembayaran berikutnya.

### Changed
- **Daftar Harga revamp**: produk dikelompokkan per kategori (header section + jumlah), header tabel sticky, kolom kosong tidak lagi penuh "—" ("belum ada pembelian"/"belum di-set"), badge margin Rp + %, filter cepat "X belum di-set", tombol aksi per baris dirapikan (Set Harga + ✨ Saran). Mobile: tampil sebagai kartu per produk, drawer full-screen.
- **Mobile Buat Nota**: Form dan Preview jadi 2 tab di layar < 768px — preview tidak lagi menutupi/menggencet kolom isian saat keyboard muncul; preview non-sticky di mobile.
- **Mobile daftar nota**: 5 dropdown filter dilipat ke tombol "⚙ Filter" (badge jumlah filter aktif) → grid 2 kolom full-width; desktop tidak berubah (`display: contents`).

### Performance
- `useIsMobile` debounce 150ms (iOS Safari fire `resize` puluhan kali saat scroll/zoom → re-render seluruh app per fire).
- `@keyframes ui-field-error-in` ganti `max-height` → `clip-path` (animasi GPU-only, hilangkan layout thrash).
- `GET /api/price-list` ditulis ulang: 3 LATERAL subquery per produk → CTE `DISTINCT ON` + window function `ROW_NUMBER()` (satu pass).
- Pool PG `max: 5` saat berjalan di Vercel (per-instance; cegah total koneksi semua instance warm melewati limit Neon); lokal tetap 20.
- Index baru: `sales_orders(is_deleted, status, sale_date DESC)`, `invoice_items(invoice_id)`, `inventory_mutations(product_id, created_at DESC)`.
- `generatePriceListPDF` jadi dynamic import — jsPDF tidak ikut bundle awal halaman Daftar Harga.

## [v1.24.0-stable] - 2026-06-12

### Added
- **Menu "Daftar Harga"** (sidebar, ikon Tags, route `/price-list`): semua produk aktif dari Inventory dengan **HPP pembelian terakhir** (batch terbaru by `created_at`, tax-aware via `hppForBatch`) sebagai acuan, **harga jual bisa di-set inline** per produk + **tanggal berlaku** (`effective_date`), margin live (harga − HPP). Riwayat perubahan harga tersimpan append-only di tabel baru `price_list_entries` — harga sebelumnya tampil di bawah harga aktif; endpoint `GET /api/price-list/:id/history` tersedia.
- **Cetak A4**: tombol "Cetak A4" → PDF portrait (`generatePriceListPDF`) siap print: header CV + NPWP + alamat + "Berlaku per <tanggal efektif terbaru>", kolom No/Kode/Nama/Harga Eceran/Harga Karton (dari `sell_price_pack`). **Tanpa HPP/margin** — dokumen customer-facing. Produk tanpa harga otomatis dilewati; mengikuti filter pencarian aktif.
- Backend: route baru `/api/price-list` (`backend/routes/priceList.js`), PUT idempotent (harga+tanggal sama → tidak menambah baris riwayat).

## [v1.23.2-stable] - 2026-06-12

### Fixed
- **Edit Nota karton mental jadi pcs**: form Edit Nota sekarang memuat jumlah dari `qty_in_unit` (qty yang user input), bukan `qty` basis pcs. Contoh Omela: 3 karton tersimpan sebagai 36 pcs di stok, tapi saat edit ulang tetap tampil 3 karton — bukan 36 karton. Helper margin list juga distandardkan agar uang dihitung dengan qty satuan jual.

## [v1.23.1-stable] - 2026-06-12

### Fixed
- **HPP karton ketimpa per-pcs saat Edit Nota**: re-match batch di `openEdit` menimpa `unit_hpp` dengan `batch.hna` (per pcs) tanpa mengalikan `pack_size` saat unit nota karton → HPP Omela 1 L tampil 15.486 padahal per karton 185.832; kalau disimpan, gross_profit ikut korup. Sekarang dikali `pack_size`; synthetic legacy batch disimpan per-pcs (dibagi `pack_size`) supaya re-pilih dari dropdown tidak double-scale.
- **Dashboard omzet/margin item karton melenceng 12×**: semua query revenue/margin di `dashboard.js` mengalikan `si.qty` (basis pcs) × `si.unit_price` (per satuan jual). Sekarang `COALESCE(si.qty_in_unit, si.qty)`. Berlaku ke Laba Kotor bln ini, Margin per Channel, Top Kategori.
- **Margin di daftar nota (expand)**: per-item & total pakai `qty_in_unit` (dulu qty basis pcs × harga per karton).
- **Data repair**: 4 sales_items FRISIAN FLAG OMELA karton lama menyimpan `unit_hpp` = 185.832 (nilai inc-PPN) → dibetulkan ke HNA 167.416,20 (batch.hna × 12) + `gross_profit` nota terkait dihitung ulang (2605026: 26.168; 2606005: 181.680; 2606006: 14.168; 2606018: 52.336).

## [v1.23.0-stable] - 2026-06-12

### Added
- **Draft otomatis form Buat Nota** (mirror draft faktur): autosave debounced ke tabel baru `form_drafts` (UNIQUE `doc_type+owner_id`, upsert tunggal), banner "Pulihkan Draft / Hapus Draft" di halaman Nota. Draft = form WIP murni — tanpa nomor nota, tanpa potong stok, tak tampil di list/Dashboard.
- **No. HP customer di nota**: field baru di form (atas Alamat, prefill dari master), tampil berlabel `No. HP:` + `Alamat:` di preview & PDF nota. Nomor/alamat yang diisi di nota **auto-sync balik ke master Customer** (`syncCustomerContact` post-COMMIT; field kosong tidak menimpa data lama).
- **NPWP CV (93.813.949.0-609.000)** di bawah nama perusahaan pada semua dokumen keluar: preview nota, PDF nota/tanda terima, preview SP, PDF SP. Bisa dioverride via `settings.npwp`.

### Fixed
- **Nota LUNAS hilang dari Dashboard**: status dokumen 'draft' lama bersifat accidental (default DB; 'final' cuma ke-set saat nota diedit) sementara Dashboard memfilter `paid AND final`. Sekarang nota tersimpan = dokumen sah: POST INSERT `status='final'` eksplisit, PUT default `'final'`, kolom default diganti, backfill one-time `sales_orders_status_final_v1`. Kolom "Status Doc" dihapus dari list (selalu Final = noise).
- **Selisih misterius Total Margin Nota**: baris ongkir di breakdown margin dulu hanya muncul kalau ongkir ditagih > 0 — padahal biaya kurir tanpa ongkir ditagih tetap memotong margin. Sekarang muncul kalau salah satunya > 0, format "Ongkir (ditagih X − biaya Y)".
- **PDF nota — alamat panjang**: alamat di-wrap (`splitTextToSize`) dan `tableStartY` dinamis mengikuti tinggi blok customer, tidak lagi berisiko ketumpuk tabel.

### Changed
- **Optimasi draft faktur**: penyimpanan pindah dari baris palsu `is_draft=TRUE` di tabel `invoices` (transaksi FOR UPDATE tiap save) ke `form_drafts` upsert tunggal; draft lama dimigrasi + dibersihkan (runOnce `form_drafts_migrate_v1`). Autosave kini skip mode edit (dulu Edit Faktur ikut menimpa draft form baru!), skip form kosong, dan skip kalau isi tidak berubah.
- Label Dashboard "paid/final" → "nota lunas"; hint kartu Customer kondisional ("Lengkapi no. HP" / "Lengkapi alamat" / keduanya); icon sidebar: Faktur Pembelian = ReceiptText, Surat Pesanan = ClipboardList, Inventory = Boxes, Pengaturan = Settings (gear).

## [v1.22.4-stable] - 2026-06-12

### Fixed
- **Form Buat Nota — kolom Harga ketutupan preview**: nama produk panjang (nowrap di MasterSelect) memaksa kolom Nama melar melebihi pane form, mendorong kolom Harga ke bawah panel Preview Live. Root fix: wrapper MasterSelect `minWidth: 0` (berlaku semua call site: nota, SP, faktur, dashboard, inventory) + grid baris produk Nota & SP pakai `minmax(0, 2fr)` supaya kolom nama menyusut dan teks terpotong ellipsis.
- **Header kolom form Nota misaligned**: header pakai lebar Unit 45px sementara baris input 70px — disinkronkan 70px.

## [v1.22.3-stable] - 2026-06-12

### Fixed (audit menyeluruh — 3 auditor paralel: Code/Arch, Logic/Security, UI/UX)
- **🔴 LS-01**: overwrite faktur via POST (re-submit/double-click) tidak lagi memposting stok dobel — guard `alreadyPosted` mirror PUT; item berubah pada faktur posted → 400.
- **🔴 LS-02**: HNA batch tidak lagi menggelembung saat qty faktur di-clamp room SP — pembagi `effectiveHna` selalu qty penuh baris.
- **🔴 UX-01**: HPP batch asal pembelian Nota di Inventory/ProductDrawer tampil tanpa ×1,11 (`hppForBatch` tax-aware) + label dinamis.
- **🟠**: tax_type menjalar ke `invoice_items` + `inventory_batches` saat diubah di edit faktur (LS-03); faktur Nota linked SP backfill harga beli + tax_type ke batch purchase (LS-04); permanent delete faktur mengembalikan room SP & ditolak bila batch sudah dipakai nota (LS-05); `gross_profit` nota dihitung dari tax_type batch aktual (LS-06); validasi sales/PUT pindah sebelum BEGIN — tidak ada lagi koneksi idle-in-transaction (CA-01); Dashboard `/stats` 13 query paralel `Promise.all` (CA-02); backfill ensureSchema jadi one-time via `schema_meta` (CA-03); stock-out manual FEFO pakai `FOR UPDATE` (CA-04); toast error kini merah + `role=alert` di semua halaman (UX-02/09); hapus permanen faktur & hapus batch ber-stok pakai ConfirmModal (UX-03); MasterSelect bisa keyboard (UX-04); label HPP form faktur mode Nota + badge NOTA di list (UX-05); fetch gagal menampilkan error, bukan empty-state palsu (UX-06).
- **🟡**: validasi qty/harga backend semua jalur tulis (LS-09); nama produk kembar diblokir 409 (LS-10); `trust proxy` Vercel (LS-11); fefo-hna & selected-batch filter `is_active` + tax_type (LS-07/08); JWT default 15m (LS-13); `received_qty` SP carry-over server-side saat edit (CA-09); limit produk 2000 & LIMIT GET SP (CA-10/12); dedup ALTER tax_type + CREATE document_counters (CA-08); dedup blok stock-in identik (CA-06); input uang `min=0` (UX-08); toast PO clearTimeout (UX-13).

## [v1.22.2-stable] - 2026-06-11

### Added
- **Alias produk otomatis (invisible)**: tabel `product_aliases` dengan unique index pada nama ternormalisasi (1 alias = tepat 1 produk). Resolver faktur (lookup batch + by-id-or-name), nota penjualan, dan SP sekarang ikut mengecek alias setelah nama master.
- **Auto-seed alias**: (a) rename produk di Inventory / katalog faktur → nama lama tersimpan sebagai alias; (b) faktur tersimpan dengan nama item ≠ nama master (match via id/alias) → nama versi distributor tersimpan sebagai alias (post-commit, gagal seed tidak mengganggu faktur). Guard: alias ditolak jika bentrok dengan nama master aktif.

## [v1.22.1-stable] - 2026-06-11

### Changed
- Surat Pesanan: picker produk di form SP menampilkan `KODE — Nama` dan menyimpan `product_id` saat dipilih dari master (konsisten dengan Faktur Pembelian).
- Faktur linked SP: fallback pencocokan by-nama di `pickPurchaseOrderItem` difilter — hanya untuk PO item legacy tanpa `product_id` atau yang `product_id`-nya sama, mencegah qty SP produk lain yang kebetulan senama ikut terpotong.

## [v1.22.0-stable] - 2026-06-11

### Added
- Pembelian kini dibedakan **Faktur** (ada PPN masukan 11%) vs **Nota** (tanpa PPN) via toggle di form Faktur Pembelian. Mode Nota: PPN masukan `0`, HPP = harga beli apa adanya (tanpa ×1,11), batch inventory menyimpan harga beli riil dengan `tax_type='nota'`, dan `product_master.hna` tidak di-overwrite. Mode Faktur: perilaku lama tidak berubah.
- Jalur cost end-to-end ikut sadar `tax_type`: `sales_items.unit_hpp_tax_type` di-snapshot dari batch terpilih/FEFO saat nota penjualan dibuat, Dashboard (Total Laba, margin per channel/kategori) menghitung cost per item sesuai tipe pajaknya, dan UI nota penjualan (margin, kolom HPP, dropdown batch) menampilkan HPP nota tanpa ×1,11. Data lama default `faktur` — tidak ada perubahan angka untuk transaksi existing.

## [v1.21.20-stable] - 2026-06-11

### Fixed
- Faktur Pembelian: produk yang belum dikenali master Inventory sekarang ditolak dengan HTTP `422` sebelum invoice/items/stok disimpan. UI menampilkan daftar produk bermasalah dan tidak lagi memberi pesan "tersimpan" ketika stok akan skip diam-diam.

## [v1.21.19-stable] - 2026-06-11

### Changed
- Faktur Pembelian: picker produk sekarang mengambil data dari master Inventory (`id`, `code`, `name`) dan menampilkan `KODE — Nama`. Saat operator memilih produk master, payload faktur mengirim `product_id` sehingga stok/HPP masuk ke produk yang benar. Input nama bebas tetap tersedia sementara untuk data distributor yang belum dipetakan.

## [v1.21.18-stable] - 2026-06-11

### Changed
- Produk (tambah/edit): **KODE wajib & unik** (Fase 1a fondasi identitas by-KODE). `inventory.js` POST/PUT memvalidasi `code` non-kosong + cek duplikat `UPPER(TRIM(code))` (exclude self saat PUT) → balas 409 bila bentrok; kode dinormalisasi uppercase saat simpan. Form `InventoryDashboard`: field Kode ditandai wajib (*), auto-uppercase, validasi sisi klien sebelum submit. Mencegah produk tanpa identitas → prasyarat matching by-KODE/ID, gate anti stok-hilang, dan alias di fase berikutnya.

## [v1.21.17-stable] - 2026-06-11

### Added
- Inventory: **pagination** pada daftar produk. Pemilih ukuran halaman 10 / 20 / 50 (default 10) + kontrol Prev/Next dan info "X–Y dari Z" di bawah tabel. `InventoryDashboard`: state `pageSize`/`currentPage`, `paged = filtered.slice(...)`, `useEffect` reset ke halaman 1 saat `debouncedSearch`/`statusFilter`/`pageSize` berubah. "Pilih semua" tetap mengacu seluruh hasil filter.

### Changed
- Data (Fase 0 — fondasi identitas by-KODE): seluruh produk inventory dirapikan namanya + diberi **KODE unik** (skema `BRAND-VARIAN-UKURAN`, mis. `ENTMX-VAN-555G`). 50 produk di-rename + diberi kode (sinkron `product_master` + `product_catalog` + `invoice_items`), 1 produk (TS Strawberry Jam) diaktifkan kembali, dan 27 produk baru ditambahkan (stok 0, `sell_price` 0, satuan `pcs` — harga menyusul). Produk ONGKIR legacy tidak disentuh. Total 79 produk, semua aktif ber-KODE (kecuali ONGKIR). Menyiapkan fase berikutnya: matching by-KODE/ID, gate anti stok-hilang, toggle Faktur/Nota (PPN vs non-PPN), SP by-ID, dan alias nama distributor.

## [v1.21.16-stable] - 2026-06-10

### Fixed
- Dashboard "Total Laba": kini menyertakan untung/rugi ongkir (`SUM(ongkir − ongkir_cost)`) agar konsisten dengan "Total Penjualan" yang sudah memuat ongkir. Sebelumnya laba hanya dari margin produk (`sales_items`) sehingga ongkir menaikkan pemasukan tapi tidak laba. `total_laba` + `prev_total_laba` di `dashboard.js` ditambah subquery ongkir yang di-scope per-order (tidak terkali jumlah item). Breakdown channel/kategori tetap product-level (ongkir tidak punya kategori).

## [v1.21.15-stable] - 2026-06-10

### Fixed
- Nota Penjualan: "Total Margin Nota" di list sekarang menyertakan untung ongkir (`ongkir − ongkir_cost`), sebelumnya hanya margin produk (inline `items.reduce` tidak ikut ongkir). Ditambah baris ongkir terpisah pada footer margin.
- Data: sinkron semua batch DIANERAL 180G aktif ke HNA 30.096,57 (HPP 33.407,19). Batch dari invoice-122 (faktur 29.05) tersimpan 30.324 (HPP 33.659,64) karena tidak menerapkan diskon COD 0,75% → menyebabkan HPP tidak konsisten antar batch + nota mengambil HPP terlalu tinggi via FEFO. Snapshot HPP & gross_profit nota terdampak (HSB-NOTA-2606019) ikut dikoreksi.

## [v1.21.14-stable] - 2026-06-10

### Added
- Nota Penjualan: fitur **ongkir nota-level**. Dua kolom baru di `sales_orders`: `ongkir` (ditagih ke customer, masuk total + muncul di PDF nota) dan `ongkir_cost` (biaya kurir asli, internal, untuk hitung untung — TIDAK muncul di nota). `total += ongkir`; `gross_profit += (ongkir − ongkir_cost)` → mendukung kirim sendiri (untung), pihak ketiga (impas), dan subsidi ongkir (motong margin). PDF: ongkir baris terpisah, TIDAK kena PPN (DPP/PPN tetap dihitung dari nilai produk saja). Produk "ONGKIR" lama disembunyikan dari pemilih produk nota; nota lama yang masih memakai produk ONGKIR dibiarkan utuh (non-destruktif).

## [v1.21.13-stable] - 2026-06-10

### Fixed
- Faktur Pembelian: update status pembayaran (Sudah/Belum Bayar) untuk faktur yang sudah jadi stok tidak lagi tertolak. Root cause: `invoiceItemsChanged` membandingkan nilai uang dengan 4 desimal padahal kolom DB `DECIMAL(15,2)` membulatkan ke 2 desimal (mis. hna_baru 314176.875 vs tersimpan 314176.88) → false-positive "items changed". Sekarang field uang (hna/hna_baru/unit_price) dibandingkan pada 2 desimal, dan `toDateOnly` memakai komponen tanggal lokal (TZ-safe) bukan `toISOString`.

## [v1.21.12-stable] - 2026-06-10

### Fixed
- Data integrity: koreksi `product_master.hna` untuk 7 produk yang tersimpan sebagai HPP (inc PPN 11%) bukan HNA (exc PPN) — ENTRAMIX 555, ENTRASOY ALMOND SOYA 200G, PEPTIBREN VANILA, PEPTISOL COKLAT, PEPTISOL VANILA, TS NFDM 1000G, TS SWEET DIABTX 150'S. Root cause: nama produk di faktur distributor tidak cocok dengan product_master → syncProductHna tidak berjalan → produk diedit manual dengan nilai HPP.
- Data integrity: koreksi `inventory_batches.hna` untuk PEPTISOL COKLAT dan PEPTISOL VANILA (batch HNA sebelumnya 0 → 67.500 sesuai HNA after diskon 10%).
- UX: warning toast otomatis muncul saat faktur disimpan dengan nama produk yang tidak cocok di master produk, sehingga silent bug "stok tidak masuk" tidak terjadi diam-diam.

## [v1.21.11-stable] - 2026-06-08

### Fixed
- Faktur table: distributor column no longer collapses/vanishes on narrow viewports (e.g. Arc with sidebar open). Added minmax(160px,1fr) + grid min-width 1080px so the table scrolls horizontally instead of squishing.

## [v1.21.10-stable] - 2026-06-08

### Changed
- Template opname cetak sekarang lebih rapi untuk input manual: kolom Batch/ED kosong tidak lagi menampilkan teks `(kosong)`, area tulis dibuat lebih lega, dan instruksi pengisian ditambahkan di header.

## [v1.21.9-stable] - 2026-06-08

### Fixed
- Faktur Pembelian: update status lunas untuk faktur posted tidak lagi tertolak karena mismatch normalisasi tanggal expired item.
- Faktur Pembelian: teks distributor di rekap/list light mode kembali memakai token teks, bukan token surface.

## [v1.21.8-stable] - 2026-06-08

### Added
- Operator smoke checklist dirapikan untuk flow login/logout, modal open-close, sidebar parity, table actions, contrast, dan mobile 375 overflow.
- Shell smoke test ditambahkan untuk memastikan sidebar navigation parity dan logout kembali ke `/login` tanpa DB write path.

## [v1.21.7-stable] - 2026-06-08

### Added
- Fresh visual QA follow-up tetap clean; tidak ada frontend fix baru yang perlu dipaksa untuk inventory/customers/dashboard shell.

## [v1.21.6-stable] - 2026-06-08

### Added
- Visual QA baseline report v1.21.6: audit light/dark pada login, dashboard, sales, invoices, orders, inventory, customers, tasks section, dan print settings menemukan tidak ada P0/P1/P2.

### Fixed
- Fresh dashboard session still shows the release modal and onboarding tour in a dismissable way; overlay behavior stays intentional and non-blocking after CTA close/skip.

## [v1.21.5-stable] - 2026-06-08

### Fixed
- Runtime env lokal/dev sekarang lebih aman: backend prefer `backend/.env.dev`, remote DB wajib jelas lewat `HABIL_DB_TARGET`, dan target `prod` lokal diblokir tanpa override eksplisit.

### Changed
- Frontend API fallback lokal diseragamkan ke `http://localhost:5001/api`, selaras dengan backend port canonical baru.

## [v1.21.4-stable] - 2026-06-08

### Fixed
- Login transition respects reduced-motion: navigate immediately (no 300ms delay) when prefers-reduced-motion; exit timer cleaned up on unmount

### Added
- docs/ENV_SETUP.md — local/dev/prod DB SOP (dev branch, dry-run audit rule, local login)

## [v1.21.3-stable] - 2026-06-08

### Added
- Login → dashboard and logout → login zoom transition (route-fade scale + fade; login submit zoom-out exit). Respects reduced-motion.

## [v1.21.2-stable] - 2026-06-07

### Fixed
- Faktur: distributor name visible in light mode (was using surface token as text color → invisible)
- Changelog release notes readable in light mode (border-strong → text-muted)
- Table action buttons always visible, no hover required (.ui-row-action) — Faktur, Nota, Inventory
- Login copyright centered
### Added
- Login page entrance zoom animation (ui-auth-enter), respects reduced-motion

## [v1.21.1-stable] - 2026-06-07

### Changed
- Inventory & Stok mendapat readability pass: header, tabs, filter, product table, alert cards, dan batch rows dibuat solid dan token-driven.
- Tint selected row yang invalid diperbaiki ke `color-mix`, sementara flow stok masuk/keluar/opname/batch tetap tidak berubah.

## [v1.21.0-stable] - 2026-06-07

### Changed
- Faktur Pembelian dan Surat Pesanan dipulihkan ke surface solid: KPI, filter, tabel, modal shell, dan action icon lebih readable di light/dark mode.
- Sisa efek glass pada Surat Pesanan dihapus dari live surface tanpa mengubah flow terima barang, edit SP, invoice stock-in, atau formula finansial.

## [v1.20.9-stable] - 2026-06-07

### Changed
- Halaman Pengaturan/Print Settings dibuat lebih solid dan readable: form panel, preview, input, dan header tidak lagi bergantung pada surface transparan.
- Live Preview tetap customer-facing white preview, tetapi wrapper-nya lebih stabil dan tidak sticky di mobile.

## [v1.20.8-stable] - 2026-06-07

### Changed
- Nota Penjualan memakai surface yang lebih solid untuk header, filter, dan table shell agar teks/filter/status lebih readable di light dan dark mode.
- Root Nota Penjualan disamakan ke `ui-motion-page` supaya transisi klik sidebar terasa konsisten dengan Dashboard/Customer.

## [v1.20.7-stable] - 2026-06-07

### Fixed
- Angka KPI Dashboard dibuat stabil di card sempit memakai utility container-aware, sehingga nominal panjang tidak crop saat sidebar terbuka atau di Arc default.

## [v1.20.6-stable] - 2026-06-07

### Changed
- Login, mode toggle, dan surface di atas background animasi diberi readability guard agar teks tidak lagi bergantung pada gradient/Vanta.
- Dashboard header benar-benar memakai `ui-toolbar`, selaras dengan release note sebelumnya.

## [v1.20.5-stable] - 2026-06-07

### Fixed
- Frontend lokal sekarang menghormati `REACT_APP_API_URL` sebelum fallback localhost, jadi audit bisa diarahkan eksplisit ke local/dev/staging/prod read-only.
- Dokumentasi environment safety diperjelas dengan contoh API target non-secret agar login smoke lokal tidak salah endpoint.

## [v1.20.4-stable] - 2026-06-07

### Changed
- Header dan strip kontrol di Dashboard serta Tasks diseragamkan ke `ui-toolbar` agar shell terasa lebih rapat tanpa mengubah data, drag/drop, atau alur modal.

## [v1.20.3-stable] - 2026-06-07

### Fixed
- Dashboard mobile dan desktop sekarang tetap rapat di viewport: root page tidak melebar, drawer sidebar tetap fixed overlay, dan TasksKanban tetap scroll internal tanpa mendorong root ke samping.

## [v1.20.2-stable] - 2026-06-07

### Changed
- Sidebar sekarang lebih rapat dan operasional: active state lebih jelas, touch target footer tetap aman, dan drawer mobile tetap fixed tanpa backdrop-close.

## [v1.20.1-stable] - 2026-06-06

### Changed
- Login polish: panel, input, error state, dan tombol masuk diselaraskan dengan design foundation v1.20 tanpa mengubah auth flow

## [v1.20.0-stable] - 2026-06-06

### Added
- Utility design foundation tervalidasi dari pilot Customers, Tasks, dan Dashboard: `ui-page`, `ui-panel`, `ui-toolbar`, `ui-action-button`, `ui-density-compact`, `ui-stat-card`, dan `ui-dialog-shell`
- Dokumentasi design system v1.20 diperbarui agar rollout tema berikutnya tetap additive dan per halaman

## [v1.19.7-stable] - 2026-06-06

### Changed
- Pilot theme Dashboard: KPI card, panel data, quick actions, dan popup rilis diselaraskan dengan surface premium operational console
- Touch target tombol popup Dashboard dirapikan tanpa mengubah fetch, chart, onboarding, atau urutan release history

## [v1.19.6-stable] - 2026-06-06

### Changed
- Pilot theme Tasks: header, toolbar, kanban columns, task cards, trash, dan modal dibuat lebih konsisten dengan pola Customers
- Touch target tombol Tasks dirapikan agar lebih nyaman di mobile/tablet tanpa mengubah drag/drop atau status logic

## [v1.19.5-stable] - 2026-06-06

### Changed
- Compact nominal di halaman Customers memakai format Indonesia (`rb`/`jt`) agar lebih natural untuk operator lokal

## [v1.19.4-stable] - 2026-06-06

### Added
- Dokumentasi design system v1.20 dari hasil pilot Customers: surface, toolbar, card/table, modal/form, mobile, dan rollout rules

## [v1.19.3-stable] - 2026-06-06

### Changed
- Pilot theme Customers: header, search toolbar, customer cards, modal shell, dan action buttons dibuat lebih konsisten dengan gaya premium operational console
- Touch target tombol aksi customer diperbesar agar lebih nyaman di tablet/mobile

## [v1.19.2-stable] - 2026-06-06

### Added
- SOP environment safety untuk memisahkan prod, dev/staging, dan audit read-only sebelum theme pilot atau repair data
- Guardrail audit/repair: default dry-run/read-only, `--apply` hanya untuk repair eksplisit, dan seed login lokal wajib stabil

## [v1.19.1-stable] - 2026-06-05

### Fixed
- Kotak petunjuk SP di form Faktur sekarang memakai border color-mix yang valid, jadi garis tepinya tampil tipis seperti yang diharapkan
- Komentar placeholder nudge SP diselaraskan ke versi rilis terbaru

## [v1.19.0-stable] - 2026-06-04

### Changed
- Invoice SP dropdown sorts matching SPs (same distributor + product overlap) to top
- Added inline hint with "Sambungkan" button when matching SP found but not linked
- Hint is non-blocking, disappears once SP is linked

## [v1.18.8-stable] - 2026-06-04

### Changed
- Schema init in route modules guarded by NODE_ENV!=='test' (13 routes); test-route-http.js runs in test mode → smoke test no longer writes schema to prod DB on import. Prod behavior unchanged.

## [v1.18.7-stable] - 2026-06-04

### Changed
- DB connection: strip sslmode from connstring, SSL controlled via ssl object (silences pg v9 deprecation warning, TLS behavior unchanged)

## [v1.18.6-stable] - 2026-06-04

### Fixed
- Health check PO status: accept legitimate draft/sent before receive (no more false FAIL on new SP)
- Health check 8b HPP: COD-aware — compare vs effective HNA after COD discount (clears 16 false positives)
- RELEASES v1.18.1 entries rewritten in operator-friendly language (changelog convention)

## [v1.18.5-stable] - 2026-06-04

### Fixed
- SP preview number now includes YYMM prefix (fixes v1.18.4 regression)

## [v1.18.4-stable] - 2026-06-04

### Fixed
- SP preview number now matches backend generator: per-month, 3-digit format
- PurchaseOrderList autoSPNumber helper replaces spCounter.last_number + 1

## [v1.18.3-stable] - 2026-06-04

### Fixed
- SP auto-number now resets monthly instead of sticking on previous month
- REPLACE month prefix instead of REGEXP_REPLACE all-digits
- NULLIF('') guard prevents CAST empty string crash
- Sets last_yymm for future monthly reset detection

## [v1.18.1-stable] - 2026-06-03

### Fixed
- Health check HPP false positive: removed incorrect division by qty, check8 is now REPORT only
- Null batch duplicates: repair script with --dry-run/--apply
- Distributor API validation: trims name, requires non-empty, rejects short_code-only
- HTTP route test: assertions now validate exact 401 + error body, reject 500 as pass

## [v1.18.0-stable] - 2026-06-03

### Changed
- MasterSelect: added non-breaking onSelect(optionObject) prop (existing onChange unchanged)
### Added
- docs/AUDIT_TECH_DEBT_v1.18.0.md with refactor roadmap

## [v1.17.6-stable] - 2026-06-03

### Added
- backend/scripts/health-check-prod.js: 8 proactive health checks (read-only)
- npm run health command
- Backend health reports: PO over-receive, negative stock, batch integrity, PO status sync, HPP mismatch

## [v1.17.5-stable] - 2026-06-03

### Fixed
- TasksKanban save button now disabled while saving (missing guard)
- Audited all 6 major component groups: all save buttons properly guarded

## [v1.17.4-stable] - 2026-06-03

### Changed
- API cache keys now include query params so pagination/search doesn't hit stale cache
- distributors/products/customers getAll accept optional params argument

## [v1.17.3-stable] - 2026-06-03

### Changed
- Cross-platform UX stability sweep: touch targets 40px across all close buttons (10 files)
- Created docs/SMOKE_CHECKLIST_CROSS_PLATFORM.md for manual QA

## [v1.17.2-stable] - 2026-06-03

### Added
- HTTP integration smoke tests (11 tests): health, auth guard, route mounting, response shape
- app.js extracted from server.js for testability
- supertest devDependency for route testing

### Changed
- npm test now runs DB health (18) + route helper (18) + HTTP smoke (11) = 47 total

## [v1.17.1-stable] - 2026-06-03

### Fixed
- distributorsAPI.add now accepts string OR object (short_code, salesman_name no longer lost)
- productsAPI.add same fix
- Cache properly invalidated on distributor/product mutations
- API error now logs to console.error instead of silent catch

## [v1.17.0-stable] - 2026-06-03

### Added
- Master data cache: products/distributors/customers cached in sessionStorage (TTL 5 min), invalidated on mutation
- Removed duplicate frontend/.env.local

### Changed
- Confirmed recharts lazy-loaded (65.chunk.js 353KB only loaded for dashboard charts)
- Confirmed PDF utilities dynamically imported (795.chunk.js 396KB only loaded on print)
- Total bundle neutral (+1KB for cache layer in main.js)

## [v1.16.9-stable] - 2026-06-03

### Fixed
- Save buttons now properly disabled while submitting across all major forms
- Silent catch blocks replaced with console.error in user-facing flows
- Loading/empty states clarified in CustomerList, InventoryDashboard

### Changed
- API error handling more robust: errors now show user-readable messages

## [v1.16.8-stable] - 2026-06-03

### Added
- Pagination/search safety: 8 list endpoints now have LIMIT + optional ?q= search
- Customers/products/distributors cap 1000-2000 to preserve dropdown UX

### Fixed
- Missing index idx_customers_name_lc for customer search
- Inventory/tasks/bugs list queries bounded

## [v1.16.7-stable] - 2026-06-03

### Added
- Route-level regression tests: 18 tests for batch resolution, PO room logic, faktur stock-in, sales PUT preservation
- npm test now runs both DB health (18 tests) + route regression (18 tests) = 36 total

### Changed
- Sales helper priority behavior locked by tests (selected_batch_id > batch_id_snapshot > batch_no+expired > batch_no only)

## [v1.16.6-stable] - 2026-06-03

### Added
- Backend regression test suite (18 tests) for stock/batch critical flows
- npm test now runs regression tests instead of placeholder

### Fixed
- Duplicate batch detection now includes expired_date in GROUP BY (legitimate different deliveries)

## [v1.16.5-stable] - 2026-06-03

### Fixed
- Data-integrity repair script for PO item 54 duplicate SP receive, missing batch_id_snapshot backfill, and PO status sync
- Sales create/update now returns 400 for ambiguous batch snapshots (was 500)
- Added FOR UPDATE locking to batch_no snapshot lookups in sales route

## [v1.16.4-stable] - 2026-06-03

### Fixed
- Sales edit batch dropdown now resolves legacy batch_no_snapshot when batch_id_snapshot is null
- Backend resolveSelectedBatchForSale helper with priority: id > name+date > name-only
- Safe backfill of batch_id_snapshot for unique snapshot matches

## [v1.16.3-stable] - 2026-06-03

### Fixed
- Partial SP faktur no longer duplicates stock: remaining room logic, no existing batch iteration
- Batch cost sync narrowed to matching batch_number, not blanket PO batch update
- Sales edit respects selected batch; edit modal shows snapshot batches even if stock 0

## [v1.16.2-stable] - 2026-06-03

### Changed
- Faktur stock-in: batch HNA now uses effective cost after discount/COD (effectiveHna helper)
- Faktur linked SP: existing received batches are now respected, no duplicate batch creation

### Added
- GET /purchase-orders/:id now returns received_batches per item
- effectiveHna() helper for consistent discount-aware cost calculation

### Fixed
- Invoice items HNA prorata bug: now uses per-unit values consistently

## [v1.16.1-stable] - 2026-06-03

### Fixed
- Invoice list ordering now deterministic: ORDER BY purchase_date DESC, id DESC
- Login rate limiter no longer double-counted by general API limiter
- Release change type metadata consistency (fixed → fix)
- Added composite index idx_invoices_purchase_date_id

## [v1.16.0-stable] - 2026-06-03

### Changed
- Backend: DB pool config explicit (max:20, idleTimeout:30s, connectionTimeout:5s)
- Backend: General API rate limiter (300 req/15min), JSON body size limit (1mb)

### Fixed
- Invoices, Sales, Ledger list endpoints now have safe LIMIT (default 100/200, max 500/1000)
- Invoices DELETE operations wrapped in transactions
- Added missing indexes: idx_invoices_purchase_date, idx_inventory_mutations_ref

## [v1.15.9-stable] - 2026-06-03

### Fixed
- resolveProductByIdOrName fallback name lookup now also filters is_active = TRUE (was only filtering by ID)

## [v1.15.8-stable] - 2026-06-03

### Fixed
- Release modal center viewport + portal. Escape close + X button added.
- Dashboard test timeout: mock useOnboarding + sessionStorage, fake timers flush.
- InvoiceList SP prefill qty: now uses ordered qty (it.qty), not received_qty.
- Active product filter: resolveProductByIdOrName now only matches active products. Backfill also from active unique only.

### Changed
- Backend: product_id + name lookups filter is_active = TRUE.

### Security
- Inactive products cannot be used for new stock-in operations.

## [v1.15.7-stable] - 2026-06-03

### Added
- product_id column di purchase_order_items dan invoice_items (nullable, backward-compatible)

### Changed
- Backend matching Faktur linked SP prioritas product_id, fallback normalized product_name
- Frontend SP/Faktur form state dan payload sekarang mengirim product_id

### Fixed
- Duplicate product name tidak lagi menyebabkan salah stok saat linked faktur

## [v1.15.6-stable] - 2026-06-03

### Changed

- `AuthContext` sekarang memakai `useCallback` dan `useMemo` supaya consumer tidak re-render karena value object baru di setiap render provider.
- Timer toast di Nota Penjualan, Faktur Pembelian, dan Inventory sekarang disimpan di `useRef` dan dibersihkan saat komponen unmount.
- Tooltip action Surat Pesanan dipindah ke module scope agar tidak dibuat ulang di setiap render list.

### Notes

- Tidak ada perubahan API, logika finansial, HNA/HPP SSOT, atau `generateNotaPDF.js`.
- Format ulang file one-liner besar dan automated stock regression test masih deferred karena membutuhkan diff/test harness terpisah.

## [v1.15.5-stable] - 2026-06-03

### Security

- Backend sekarang memakai `helmet` untuk security headers dasar tanpa mengaktifkan CSP yang berisiko mematahkan aset legacy.
- Login punya lockout tambahan berbasis username setelah percobaan gagal berulang, selain rate-limit IP yang sudah ada.
- Default masa berlaku JWT dipendekkan dari 7 hari menjadi 8 jam bila `JWT_EXPIRE` tidak diset.

### Fixed

- Buku Besar menolak input debit/kredit non-angka, negatif, kosong dua-duanya, atau sama-sama terisi saat membuat entry baru.
- Error backend auth/ledger tidak lagi mengirim detail internal mentah di production.

### Notes

- Rotasi kredensial Neon/JWT secret tetap perlu dilakukan manual di provider karena secret lama sudah pernah tracked.
- `generateNotaPDF.js`, HNA/HPP SSOT, dan flow bisnis frontend tidak disentuh.

## [v1.15.4-stable] - 2026-06-03

### Fixed

- Stock-in dari Terima Barang SP dan Faktur linked sekarang granular memakai `purchase_order_items.received_qty` sebagai source of truth.
- Faktur linked hanya menambah stok sebesar sisa qty SP, sehingga kombinasi receive partial/full dan faktur partial/full tidak dobel atau menghilangkan stok.
- `PUT /invoices/:id` sekarang transactional dan menolak perubahan item/qty faktur yang sudah pernah membuat mutasi stok.

### Notes

- `stock_received` dipertahankan sebagai status display/derived, bukan gate utama stock-in.
- `generateNotaPDF.js` dan HNA/HPP SSOT tidak disentuh.

## [v1.15.3-stable] - 2026-06-03

### Changed

- Route-level code splitting: halaman besar sekarang lazy-loaded dari `App.js`.
- Vanta/Three dan generator PDF tidak lagi masuk main chunk; modul dimuat saat benar-benar dipakai.
- Dead dependency frontend `socket.io-client` dan `xlsx` dihapus karena tidak dipakai di `frontend/src`.

### Fixed

- Test frontend kembali hijau: mock Dashboard diperbarui untuk icon/tasks/chart env terbaru, Skeleton test mengikuti class shimmer baru, dan nesting invalid `<p><div>` di Nota diperbaiki.

### Notes

- Main chunk turun dari sekitar `579.36 kB` ke `102.99 kB` gzip pada build lokal.
- `generateNotaPDF.js`, backend route, dan HNA/HPP SSOT tidak disentuh.

## [v1.15.2-stable] - 2026-06-02

### Fixed

- Terima Barang Surat Pesanan sekarang bisa split satu produk menjadi beberapa batch dalam satu submit.
- Memperbaiki error PostgreSQL `inconsistent types deduced for parameter $1` saat update status/stock_received SP.

### Notes

- `generateNotaPDF.js`, backend route selain `purchaseOrders.js`, dan HNA/HPP SSOT tidak disentuh.

## [v1.15.1-stable] - 2026-06-02

### Changed

- Print Settings dipoles menjadi layout dua kolom responsif dengan section header, label/input konsisten, tombol simpan loading state, dan live preview elevated card.
- `PrintSettings.jsx` diformat di commit terpisah sebelum polish agar diff mudah direview.

### Notes

- API call, state shape, load logic, `generateNotaPDF.js`, backend route, dan HNA/HPP SSOT tidak disentuh.

## [v1.15.0-stable] - 2026-06-02

### Added

- Shared `FieldError`, `SearchBox`, `ToastNotice`, dan onboarding tour Dashboard untuk polish UI user-facing.
- Search/filter utama sekarang punya debounce 300ms, clear button, dan empty state yang lebih spesifik saat hasil filter kosong.

### Changed

- Toast notification dipoles menjadi token-based dengan posisi desktop/mobile yang lebih rapi.
- Skeleton wave memakai gradient token 135deg yang lebih lembut.
- Form error di Login, Nota, Batch, dan ProductDrawer memakai animasi inline yang konsisten.

### Notes

- `generateNotaPDF.js`, HNA/HPP SSOT, dan backend route tidak disentuh.

## [v1.14.4-stable] - 2026-06-01

### Fixed

- Micro-hotfix row hover regression: row Nota Penjualan mendapat highlight table-friendly khusus `<tr>` karena transform table row tidak reliable di browser.
- Card Customer sekarang memakai `ui-hover-delight` penuh sehingga hover lift + soft glow terasa jelas.
- `Dashboard.jsx`, `Login.jsx`, `Sidebar.jsx`, `index.js`, dan `SUPERAPP_BRAIN.md` disinkronkan ke `v1.14.4-stable`.
- `generateNotaPDF.js` tetap tidak disentuh.

## [v1.14.3-stable] - 2026-06-01

### Fixed

- Hover row di Sales Order dan Purchase Order sekarang konsisten dengan lift + glow `ui-hover-delight`, sementara row utama Faktur tetap memakai pola yang sama.
- ESC close untuk modal page-level diseragamkan di halaman transaksi utama supaya pengguna bisa keluar dengan satu tombol tanpa menyentuh modal child yang sudah punya handler sendiri.
- `Dashboard.jsx`, `Login.jsx`, `Sidebar.jsx`, `index.js`, dan `SUPERAPP_BRAIN.md` disinkronkan ke `v1.14.3-stable`.
- `generateNotaPDF.js` tetap tidak disentuh.

## [v1.14.2-stable] - 2026-06-01

### Fixed

- Micro-hotfix readability untuk modal dan nota: HNA/HPP field lebih terbaca, nota preview lebih legible, nota PDF customer address lebih gelap dan compact paper A5/A6 tetap fit satu halaman untuk nota pendek.
- Body scroll lock diterapkan ke modal portal utama supaya background page tetap statis saat modal aktif.
- `Dashboard.jsx`, `Login.jsx`, `Sidebar.jsx`, `index.js`, dan `SUPERAPP_BRAIN.md` disinkronkan ke `v1.14.2-stable`.
- `generateNotaPDF.js` tetap disentuh secara hati-hati tanpa ubah business logic DPP/PPN/Grand Total.

## [v1.14.1-stable] - 2026-06-01

### Fixed

- Close gap v1.14.0 diselesaikan: modal shared punya ESC handler, empty state pakai ilustrasi inline SVG, dark mode lebih dalam, form surface lebih konsisten, dan wrapper icon dipakai di kontrol yang paling sering disentuh.
- `Dashboard.jsx`, `Login.jsx`, `Sidebar.jsx`, `index.js`, dan `SUPERAPP_BRAIN.md` disinkronkan ke `v1.14.1-stable`.
- `generateNotaPDF.js` tetap tidak disentuh.

## [v1.14.0-stable] - 2026-06-01

### Changed

- Purge Liquid Glass dan stabilisasi modal selesai: route fade tidak lagi membawa transform yang bikin fixed overlay meleset, shared modal utama diportal ke `document.body`, dan release modal tetap center.
- Dashboard dapat KPI empty-state yang jelas, delta vs bulan lalu, heatmap nota harian, dan tooltip chart yang lebih rapi.
- Shared input dan login form dapat focus/disabled polish token-driven; `RupiahInput` dipakai sebagai base field yang lebih konsisten.
- `CLAUDE.md` dan `SUPERAPP_BRAIN.md` di-refresh untuk mencerminkan design language Stripe Modern premium SaaS dan versi canonical terbaru.

## [v1.13.3-stable] - 2026-06-01

### Fixed

- HOTFIX: lima page kritikal yang sempat ter-mash oleh sweep otomatis di v1.13.2 dipulihkan, lalu glass-target dibersihkan manual lewat edit proper tanpa merusak JSX.
- Label versi canonical di Login, Sidebar, index.js, Dashboard, CHANGELOG, dan SUPERAPP_BRAIN disinkronkan ke `v1.13.3-stable`.
- `generateNotaPDF.js` tetap tidak disentuh.

## [v1.13.1-stable] - 2026-06-01

### Changed

- Wiring polish lintas surface: icon-only controls yang masih pakai `title` digeser ke tooltip component, `ui-hover-delight` dipasang di card/list/kanban surface yang relevan, dan CTA utama diselaraskan ke `btn-primary` + `data-magnetic="true"`.
- `Dashboard.jsx` kini memakai hook count-up bersama untuk nilai statistik, sementara release metadata dan label versi disinkronkan ke `v1.13.1-stable`.
- `generateNotaPDF.js` tetap tidak disentuh.

## [v1.13.0-stable] - 2026-06-01

### Changed

- Visual identity refresh ke palette Stripe Modern: Inter dan JetBrains Mono self-hosted, token warna/spacing/elevation baru, surface lebih border-first, dan hover-reveal actions di tabel utama.
- Version badge, sidebar label, login footer, dashboard release history, dan header brain doc disinkronkan ke `v1.13.0-stable`.

## [v1.12.9-stable] - 2026-06-01

### Fixed

- Cleanup polish: residual transition hardcoded disatukan ke `UI_MOTION`, dan icon-only controls yang lolos audit diberi `aria-label` yang jelas.
- Version badge, sidebar label, login footer, dan dashboard release history disinkronkan ke `v1.12.9-stable`.

## [v1.12.8-stable] - 2026-05-31

### Fixed

- Stabilitas backend diperketat: draft invoice tetap per-user, settings counter auth-gated, rollback/release error tidak silent, dan lookup produk di hot path tetap pakai indeks yang aman.
- DB check dan schema bootstrap yang tadinya diam-diam sekarang memberi log yang jelas kalau ada masalah, jadi audit lebih enak dibaca.

## [v1.12.7-stable] - 2026-05-31

### Added

- Surface daftar dan dashboard sekarang lebih konsisten: Customer, Invoice, Tasks, Online Store, dan Ledger share motion, loading, empty state, dan error feedback yang sama.
- Range chart, counter, dan aksi icon button di surface ini tetap mengikuti token motion yang sama dari `frontend/src/constants/ui.js`.

## [v1.12.6-stable] - 2026-05-31

### Added

- Inventory surface jadi lebih rapi: drawer produk, batch actions, opname per-batch, dan modal print barcode sekarang lebih konsisten dengan motion / focus / hover yang sama.
- Nilai inventaris di drawer tetap pakai HPP inc PPN, jadi angka yang muncul di tabel dan detail tetap satu bahasa.

## [v1.12.5-stable] - 2026-05-31

### Added

- Form dan navigasi utama sekarang lebih mulus: Login, Sidebar, Purchase Order, Sales Order, dan Bulk Edit punya timing motion yang konsisten, focus state yang jelas, dan affordance icon button yang lebih rapi.
- `frontend/src/index.js`, `Login.jsx`, `Sidebar.jsx`, dan `Dashboard.jsx` disinkronkan ke label versi terbaru supaya release badge dan title browser tetap akurat.

## [v1.12.4-stable] - 2026-05-31

### Added

- Fondasi motion ringan: modal entrance, toast slide-in, hover/press feedback, focus ring halus, dan skeleton shimmer yang konsisten.
- `frontend/src/constants/ui.js` jadi SSOT timing UI supaya delay kecil tidak nyebar sebagai magic number.
- Aksesibilitas dan affordance tombol diperbaiki di surface utama, termasuk cleanup silent catch dan label untuk icon button yang sempat bocor.

## [v1.12.3-stable] - 2026-05-31

### Fixed

- **Audit/Stability Pass v1.12.3**: draft invoice sekarang per-user, endpoint settings/counters diproteksi auth, lookup nama produk di hot path diindeks, dan note audit overwrite disimpan dengan benar.
  - _Detail teknis_: `backend/routes/invoices.js` tagging draft via `draft_data.__meta.owner_id` + fallback legacy draft ter-claim sekali, `backend/routes/settings.js` now auth-gated + validasi payload counter, `backend/routes/inventory.js` tambah functional index `LOWER(TRIM(name))`, dan `backend/routes/sales.js`/`purchaseOrders.js`/`invoices.js` samakan lookup ke predicate yang ter-normalisasi.

## [v1.12.2-stable] - 2026-05-31

### Added

- **⚡ Quick Wins Bundle v1.12.2**: ambang profitabilitas sekarang configurable dari Pengaturan dan dipakai langsung oleh filter profit di Nota Penjualan; Dashboard menambah widget Top 5 Customer bulan ini + mini chart pergerakan stok 30 hari; dan Faktur Draft punya autosave 2 detik dengan restore prompt yang jelas.
  - _Detail teknis_: `backend/routes/settings.js` tambah setting `profit_thresholds` (`high`, `normal`, `thin`) dan `frontend/src/components/PrintSettings.jsx` section baru untuk simpan ambang. `SalesOrderList.jsx` baca threshold dari backend dan update label filter secara dinamis. `backend/routes/dashboard.js` extend `/dashboard/stats` dengan `topCustomers` dan `stockMovement30d`; `Dashboard.jsx` render dua widget baru. `InvoiceList.jsx` autosave draft debounce 2s + restore prompt menampilkan umur draft.

## [v1.12.1-stable] - 2026-05-31

### Added

- **🏷️ Print Stiker Barcode Batch**: dari Inventory, sekarang bisa pilih beberapa produk lalu generate PDF stiker barcode siap cetak. Setiap produk bisa diatur jumlah stikernya, layout bisa 21 per A4, 33 per A4, atau custom. Produk tanpa kode akan otomatis dilewati.
  - _Detail teknis_: `frontend/src/components/inventory/PrintBarcodeModal.jsx` (BARU) + `frontend/src/utils/generateBarcodePDF.js` (BARU). `InventoryDashboard.jsx`: sticky multi-select bar tambah tombol `Cetak Stiker Barcode`. Generator PDF lazy-load `jsbarcode`, render Code128 per stiker, support page break, dan skip item tanpa `code`.

## [v1.12.0-stable] - 2026-05-31

### Added

- **📷 Barcode/QR Scanner Kamera untuk Inventory**: Stok Masuk, Stok Keluar, dan Opname sekarang punya tombol **Scan**. Scan kode produk lewat kamera HP/laptop → produk otomatis terpilih. Kalau kode tidak ditemukan, sistem menampilkan error yang jelas.
  - _Detail teknis_: install `html5-qrcode`; tambah `frontend/src/components/common/BarcodeScanner.jsx` dengan cleanup kamera saat unmount, guard multi-scan, permission denied/error state, beep success, dan retry. `InventoryDashboard.jsx`: integrasi scan ke `siForm` dan `soForm` + auto-load batch Stok Keluar. `inventory/OpnameModal.jsx`: scan produk, select row, scroll, dan highlight sementara.

## [v1.11.15-stable] - 2026-05-31

### Added

- **📈 Dashboard Profitability Snapshot**: Dashboard sekarang menampilkan dua insight laba bulan ini setelah kartu statistik: **Margin per Channel** dan **Top Kategori Margin**. Angka hanya memakai nota `paid` + `final` + belum dihapus, jadi lebih cocok untuk monitoring laba real.
  - _Detail teknis_: `backend/routes/dashboard.js`: extend `GET /dashboard/stats` dengan `marginByChannel` dan `topCategoryMargins`. Formula margin tetap `qty × (unit_price − unit_hpp × (1 + PPN_RATE))` memakai `tax.PPN_RATE`, bukan hardcode. `Dashboard.jsx`: tambah panel responsive dengan omzet, margin, margin %, jumlah nota, dan empty/loading state.

## [v1.11.14-stable] - 2026-05-31

### Added

- **📊 Filter Nota by Profitabilitas**: Nota Penjualan sekarang bisa difilter berdasarkan margin: Untung tinggi (>20%), Untung normal (5–20%), Tipis (0–5%), atau Rugi (<0%). Ini membantu operator/direktur cepat menemukan nota yang perlu ditinjau tanpa buka satu-satu.
  - _Detail teknis_: `SalesOrderList.jsx`: tambah `filterProfit`, helper `computeNotaMargin()` berbasis `items`, dropdown toolbar, dan empty-state aware filter aktif. Formula margin tetap pakai `hppFromHna(unit_hpp)` sehingga storage `unit_hpp` tetap HNA exc PPN.

## [v1.11.13-stable] - 2026-05-31

### Added

- **🗃️ Inventory — Bulk Edit Kode & Kategori**: di list Inventory, sekarang ada checkbox di kiri tiap baris produk (+ select-all di header). Centang ≥1 produk → sticky bar muncul di bawah dgn tombol "Edit Massal" → modal kasih tabel mapping per-produk (input Kode Baru + Kategori Baru, kategori auto-suggest dari yg sudah ada). Mode selector: `[Kode saja] [Kategori saja] [Kode + Kategori]`. Validasi: duplicate kode di-block dgn warning merah. Progress indicator "Menyimpan x/N". Hemat waktu standardize kode/kategori banyak produk sekaligus.
  - _Detail teknis_: `frontend/src/components/inventory/BulkEditModal.jsx` (BARU). `InventoryDashboard.jsx`: +`selectedProductIds` Set state, checkbox column (header indeterminate + select-all `filtered`, per-row toggle), sticky bottom bar `position:fixed`. Sequential save loop pakai `inventoryAPI.updateProduct` (backend butuh full body — spread dari product object existing). colSpan adjustments: tfoot 8→9, expanded 10→11, empty 11→12.

## [v1.11.12-stable] - 2026-05-31

### Fixed

- **🚨 KRITIS — Dashboard "Laba Kotor bln ini" OVERSTATE ~11% PPN masukan**: kartu stat Dashboard sebelumnya pakai field `sales_orders.gross_profit` yang dihitung dgn formula `(unit_price − unit_hpp) × qty` — padahal `unit_hpp` = HNA exc PPN (SSOT). PPN masukan (= 11% × harga modal) tidak ke-account sebagai cost → margin overstate. Contoh: HNA 100rb jual 130rb, sebelumnya tampil margin 30rb, sekarang benar Rp 19rb. Skala bulanan beda jutaan.
  - _Detail teknis_: `backend/routes/dashboard.js` query `total_laba` di-rewrite → JOIN `sales_items`, `SUM(qty × (unit_price − unit_hpp × 1.11))` langsung. Bypass field `sales_orders.gross_profit` (jadi legacy unused di Dashboard). `backend/routes/sales.js:194,315` fix formula `gross_profit` INSERT + UPDATE pakai `× (1 + PPN_RATE)` utk konsistensi data baru. Data lama gak di-backfill — Dashboard skrg gak baca field itu lagi.
- **🪟 Modal stacking: Edit Batch tidak numpuk lagi di atas Edit Produk**: kalau buka tab Batch di Edit Produk → klik pensil di batch → modal Edit Produk auto-hide selama Edit Batch/Adjust kebuka. Tutup Edit Batch → Edit Produk balik dgn state utuh.
  - _Detail teknis_: `ModalShell` (`InventoryDashboard.jsx:1090`) tambah prop `hidden` → set `display:none` kalau `batchModal || adjustBatch` aktif. Backdrop juga di-disable saat hidden.

### Changed

- **🎨 Tombol Simpan warna konsistensi**: Stok Masuk dulu hijau `#34C759`, sekarang biru `#007AFF` — konsisten dgn Simpan Edit Produk + Edit Batch. Hijau dipertahankan utk badge LUNAS/sukses status, bukan tombol aksi.

## [v1.11.11-stable] - 2026-05-31

### Added

- **💵 List Nota — kolom Margin per produk + Total Margin Nota (UI-ONLY)**: expand baris nota → sekarang tampil kolom **Margin** di kanan (per produk: `(harga jual − HPP inc PPN) × qty`) + footer **Total Margin Nota**. Hijau = untung, merah = rugi. Kalau ada produk HPP=0, hint kuning "margin mungkin overstate".
  - _Detail teknis_: `SalesOrderList.jsx` expanded row (`:745`): tambah `th` Margin + `td` per item dgn warna (`#34C759` ≥0 / `#FF3B30` <0) + `tfoot` Total Margin (`colSpan={6}`). **PDF cetak nota TIDAK berubah** — `generateNotaPDF.js` unchanged. Pembeli gak boleh lihat modal/keuntungan.

## [v1.11.10-stable] - 2026-05-31

### Added

- **🧾 Faktur Pembelian — Diskon per produk: toggle persen (%) atau nominal (Rp)**: kotak Disc per produk di form Faktur sekarang punya toggle `[% | Rp]` di pojok kanan atas. Pilih `%` untuk input persentase (mis. 20%), atau `Rp` untuk input nominal langsung (mis. Rp 758.100). Sesuai faktur fisik yg sering nulis disc nominal langsung. Helper text otomatis tampil konversi balik.
  - _Detail teknis_: `InvoiceList.jsx` — `blankItem` +`disc_mode` (`percent`|`nominal`) +`disc_input` (raw string). `calcItem` switch by mode: nominal → ambil `disc_input` langsung, derive `disc_percent`; percent → derive `disc_nominal`. Keduanya tetap disimpan ke DB (kolom `disc_percent` + `disc_nominal` existing, no migration). UI: card terpisah dgn segmented toggle + helper conversion. Grid disc-col `0.7fr`→`1fr`. Backward compat: old data dgn `disc_percent` → mode `percent` auto.

## [v1.11.9-stable] - 2026-05-31

### Added

- **💰 HnaHppInput — dual-input HNA + HPP locked sync di Inventory**: input harga produk sekarang tampil DUA kotak bersebelahan (HNA exc PPN + HPP inc PPN 11%). Edit salah satu → yg lain otomatis ikut. User bisa input HPP langsung kalau ketemu kulak dgn harga inc PPN (gak perlu bagi 1,11 manual).
  - _Detail teknis_: Komponen baru `frontend/src/components/common/HnaHppInput.jsx` (2-kolom grid `RupiahInput` HNA + HPP, locked sync via `hppFromHna`/`hnaFromHpp`). Replace di 3 lokasi: `InventoryDashboard` Stok Masuk (`:754`), Edit Produk (`:621`), `inventory/BatchFormModal` (`:146`). Storage tetap HNA exc PPN (SSOT, backend unchanged). Round-trip stabil: `HPP → hnaFromHpp(HPP) = HNA → hppFromHna(HNA) = HPP`.

### Changed

- **🔢 Angka kartu Dashboard nominal penuh (revert compact)**: kartu stat sekarang tampil "Rp 22.100.000" (bukan "Rp 22,1 Jt") — user mau desain spesifik dgn angka penuh. `Dashboard.formatRupiah` (`:866`) di-strip branch compact → langsung Intl id-ID currency penuh.

## [v1.11.8-stable] - 2026-05-31

### Fixed

- **🔢 Angka kartu Dashboard pakai istilah Indonesia**: "Jt" (Juta) & "M" (Miliar) — sebelumnya semua angka ≥1 juta tampil pakai "M" (Million ala Inggris) yang rancu. Contoh: Rp 20,6 Jt.
  - _Detail teknis_: `Dashboard.formatRupiah` (`:856`) — ≥1M→"Rp X,XX M" (Miliar), ≥1jt→"Rp X,X Jt", else format Rupiah penuh. (Catatan: ini perbaikan yang di v1.11.7 sempat tercatat di changelog tapi gagal ke-apply ke kode karena string-mismatch.)

## [v1.11.7-stable] - 2026-05-30

### Fixed

- **💰 Kolom HPP di Buat Nota benar (inc PPN 11%)**: kolom HPP pada baris produk dulu menampilkan harga sebelum PPN (mis. 30.096 padahal HPP batch 33.407). Sekarang konsisten inc PPN, sama dengan dropdown batch. Input manual = ketik HPP final (inc PPN), disimpan otomatis sebagai HNA.
  - _Detail teknis_: `SalesOrderList.jsx` field HPP item row (`:980`) `value=Math.round(hppFromHna(it.unit_hpp))`, `onChange=hnaFromHpp(input)` → storage `unit_hpp` tetap HNA exc PPN (round-trip `hppFromHna(hnaFromHpp(x))=x`). Detail expand (`:758`) `fmtRp(hppFromHna)`. Import `+hnaFromHpp`.
- **📦 Fix error "stock_received does not exist" saat simpan Faktur Pembelian** (commit Codex `13600b6`): `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS stock_received` (purchaseOrders.js + guard invoices.js) + patch Neon prod.
- **🔢 Angka kartu Dashboard pakai istilah Indonesia**: "Jt" (Juta) & "M" (Miliar) — sebelumnya "M" ala Inggris (Million) yang rancu, dan nominal <1 juta pun salah tampil "M". `Dashboard.formatRupiah`: ≥1M→"Rp X,XX M", ≥1jt→"Rp X,X Jt", else format Rupiah penuh.

### Added

- **🗂️ Polish Inventory & Opname** (Codex `13600b6`): expanded batch row punya aksi edit/adjust/hapus; Edit Produk tab Profil & Batch; Opname tombol Samakan & Clear + footer summary; ProductDrawer nilai inventaris pakai HPP inc PPN; BatchFormModal z-index fix.
- **🧾 Input Faktur mode HNA/HPP** (Codex `13600b6`): field harga unit faktur bisa pilih HNA (exc PPN) atau HPP (inc PPN); mode HPP otomatis konversi balik ke HNA untuk storage.

> Catatan: v1.11.7 menggabungkan fix HPP Nota (Claude) + 3 perubahan Codex commit `13600b6` yang sebelumnya belum tercatat di changelog/RELEASES.

## [v1.11.6-stable] - 2026-05-30

### Fixed

- **💰 Label harga modal diperjelas (HNA→HPP)**: di dropdown batch saat Buat Nota, label "HNA" diganti "HPP (inc PPN)" — biar gak rancu, itu harga modal yang sudah termasuk PPN 11%.
- **🧹 Hapus "Harga per Produk" rata-rata yang menyesatkan di Faktur**: field itu = (HNA+PPN) ÷ total qty, jadi ngawur kalau 1 faktur isi beberapa produk beda harga. HPP per produk tetap akurat di tiap baris produk.
  - _Detail teknis_: `SalesOrderList.jsx` label batch dropdown pakai `hppFromHna(b.hna)` (`b.hna` = raw exc PPN, single source of truth). `InvoiceList.jsx` hapus display field `harga_per_produk`. Storage HNA tidak berubah — tidak ada perubahan kalkulasi tersimpan.

## [v1.11.5-stable] - 2026-05-29

### Changed

- **🎨 Sidebar floating**: sidebar desktop kini panel mengambang (jarak 14px dari tepi, sudut membulat 20px, bayangan halus) — tampilan lebih modern. Lebar tetap (256 buka / 80 kecil); margin konten disinkronkan (284 / 108) supaya tidak ketabrak.
  - _Detail teknis_: `Sidebar.jsx` desktop branch `position:fixed top/left:14px height:calc(100vh-28px) borderRadius:20px boxShadow overflow:hidden border penuh`. `App.js` `marginLeft` konten 256→284 / 80→108. Mobile branch tidak diubah.

## [v1.11.4-stable] - 2026-05-29

### Fixed

- **🎨 Badge daftar Nota Penjualan tidak wrap 2 baris**: label BAYAR (LUNAS/BELUM BAYAR), STATUS DOC (Final/Draft), dan saluran (Offline/Online) sebelumnya turun baris & terlihat berantakan saat sidebar dibuka (kolom sempit). Ditambah `whiteSpace: nowrap` + `display: inline-block`.

## [v1.11.3-stable] - 2026-05-29

### Fixed

- **🧾 CSV Rekap PPN jadi 1 baris per produk**: dulu produk dalam 1 faktur digabung jadi 1 sel (cth "Tropicana Skim, Tropicana Slim" jadi satu). Sekarang tiap produk = 1 baris sendiri, No Faktur diulang, dengan DPP/PPN/Total per-produk.
  - _Detail teknis_: `InvoiceList.jsx` `handleExportCSV` → async, `Promise.all(invoicesAPI.getById)` ambil items tiap faktur; 1 baris per `invoice_item` (kolom: Tgl·No Faktur·Distributor·Produk·Qty·Satuan·DPP·PPN 11%·Total). DPP per-item = `hna_baru` (fallback `hna×quantity`), PPN = DPP×0.11, Total = DPP×1.11. Baris TOTAL = sum semua. Toast loading saat fetch.

## [v1.11.2-stable] - 2026-05-29

### Changed

- **🧾 CSV Rekap PPN ikut kolom Produk & Total Qty**: export faktur kini menyertakan daftar produk + total qty per faktur (tetap 1 baris/faktur, rekap PPN tetap akurat).
- **👤 Customer lebih mudah dibaca**: nomor HP & alamat dinaikkan ukuran/ketebalan + warna teks utama (sebelumnya abu-abu kecil).
- **🎯 Sidebar & dropdown polish**: ikon sidebar pas mode kecil lebih center; panah dropdown filter (rekap bulan, sort customer) tidak mepet teks lagi.
  - _Detail teknis_: `InvoiceList.jsx` `handleExportCSV` (+`product_names`,+`total_qty`); `CustomerList.jsx` phone/address `fontSize 13.5 / weight 500 / warna utama` + select sort `paddingRight 32`; `Sidebar.jsx` nav button `justifyContent center` + padding simetris saat collapsed; rekap month select `paddingRight 28`.

## [v1.11.1-stable] - 2026-05-29

### Fixed

- **✅ Centang faktur satu-satu sekarang berfungsi** (sebelumnya hanya "pilih semua" yang jalan): checkbox per baris `onChange` kosong + `onClick stopPropagation` membuat klik mati.
- **🔽 Urutan default Faktur kembali ke terbaru di atas**: sebelumnya default mengurutkan berdasarkan jatuh tempo sehingga terlihat acak. Sekarang murni tanggal faktur terbaru dulu.
- **🎨 Tampilan distributor dirapikan**: chip warna-warni di kolom tabel diganti dot + nama (1 baris, ellipsis); kartu "Rekap per Distributor" jadi grid compact (dot + nama + Nx + nominal dalam 1 baris).
  - _Detail teknis_: `InvoiceList.jsx` — `InvoiceRow` checkbox `onChange={onToggleSelect}`; `applyFilters` else-branch → `sort((a,b)=> new Date(b.purchase_date)-new Date(a.purchase_date))`; distributor cell & `distSummary` rekap di-redesign (grid `auto-fill minmax(280px,1fr)`).

## [v1.11.0-stable] - 2026-05-29

### Added

- **🧾 Faktur multi-select + Export CSV Rekap PPN**: centang beberapa faktur di tabel → muncul bar "N faktur dipilih" → tombol **Export CSV Rekap PPN**. File CSV (kebuka di Excel) berisi kolom Tanggal, No Faktur, Distributor, DPP, PPN 11%, Total + baris TOTAL — untuk rekap/lapor pajak masukan.
  - _Detail teknis_: `InvoiceList.jsx` — state `selectedIds` (Set); kolom checkbox di header (select-all scope `filteredInvoices`), `InvoiceRow`, dan skeleton (grid 8→9 kolom di 3 tempat); sticky action bar saat `selectedIds.size>0`; `handleExportCSV` (delimiter `;`, BOM UTF-8 untuk Excel-ID, angka `toFixed(2)` tanpa pemisah ribuan, baris TOTAL, download via Blob — tanpa library). `selectedIds` di-reset saat filter berubah. NPWP tidak tersedia di data → tidak dimasukkan.

## [v1.10.5-stable] - 2026-05-29

### Added

- **📝 Edit kode produk langsung saat Stok Opname**: di panel produk terpilih, klik ikon pensil di sebelah kode → ubah kode → simpan (Enter), langsung tersimpan ke produk.
- **🧾 Export PDF "Berita Acara Stok Opname"**: tombol Export PDF di footer modal opname mencetak daftar batch yang berubah (Stok Sistem vs Fisik + Selisih + Catatan) untuk arsip/bukti. Aktif saat ada perubahan.
  - _Detail teknis_: `OpnameModal.jsx` — state `editingCode`/`codeInput`/`codeMap`, `handleSaveCode` → `inventoryAPI.updateProduct` (prop `onProductsChanged` → parent `fetchProducts`). `handleExportPDF` memakai util baru `generateOpnamePDF.js` (landscape A4, jsPDF + autotable, helvetica **no-emoji**, kolom No·Kode·Produk·No.Batch·ED·Sistem·Fisik·Selisih·Catatan), data dari `inputs` difilter seperti `changedItems`.

## [v1.10.4-stable] - 2026-05-29

### Changed

- **🖨️ Template Opname jadi per-batch (kolom No. Batch + ED)**: dulu template cetak 1 baris per produk (cuma "ED Terdekat"). Sekarang tiap batch = 1 baris dengan kolom **No. Batch** dan **ED**. Batch/ED yang belum ada tampil **"(kosong)"** supaya petugas mengisinya manual saat opname fisik lalu input ke sistem.
  - _Detail teknis_: endpoint baru `GET /inventory/opname-template` (LEFT JOIN `inventory_batches` aktif & `qty_current>0`; produk tanpa batch tetap 1 baris null). `inventoryAPI.getOpnameTemplate`. `generateInventoryPDF.js` di-rewrite menerima rows per-batch: kolom No.Batch + ED (`fmtDate` default "(kosong)"), header Total Produk + Total Baris Batch + Total Stok. `handleExportOpnameTemplate` fetch endpoint baru.

## [v1.10.3-stable] - 2026-05-29

### Changed

- **🗑️ Hapus batch tanpa harus adjust ke 0 dulu**: dulu batch yang masih ada stoknya tidak bisa dihapus (harus di-adjust 0 manual). Sekarang langsung bisa dihapus — sisa stok otomatis di-nol-kan (tetap tercatat di riwayat mutasi) lalu batch dihapus.
  - _Detail teknis_: `inventory.js` `deleteBatch` — guard `qty_current>0` dibuang; bila ada stok → `INSERT inventory_mutations` (type `out`, reference `adjust`, "Hapus batch: stok N → 0") → `qty_current=0` → `is_active=FALSE`, semua dalam 1 transaksi (`BEGIN/COMMIT`). `OpnameModal.jsx` teks konfirmasi diperbarui. Catatan: edit No.Batch & ED saat opname sudah tersedia via ikon pensil per batch.

## [v1.10.2-stable] - 2026-05-29

### Added

- **📊 Kolom "Nilai" + Total Nilai Inventaris di halaman Inventory**: tiap produk menampilkan nilai persediaan (HPP inc PPN × stok), dan di bawah tabel ada Total Nilai Inventaris keseluruhan. Total mengikuti filter/pencarian yang sedang aktif.
  - _Detail teknis_: `InventoryDashboard.jsx` — `<th>` Nilai setelah Stok, `<td>{fmtRp(hppFromHna(p.hna) * stock)}` per baris, `useMemo totalNilai` (reduce atas `filtered`), `<tfoot>` grand total. `colSpan` baris expanded (8→9) & empty-state (9→10) disesuaikan untuk kolom baru.

## [v1.10.1-stable] - 2026-05-29

### Fixed

- **💰 Harga HNA di Stok Masuk tampil benar (tidak ×100 lagi)**: dulu saat buka Stok Masuk, kolom HNA menampilkan angka 100× lipat (produk Rp 76.000 tampil "Rp 7.600.000") padahal HPP-nya benar dan saat diklik kembali normal. Sekarang langsung tampil benar.
  - _Detail teknis_: nilai numeric dari Postgres datang sebagai string `"76000.00"`. `formatRupiah`→`parseRupiah` menganggap titik sebagai pemisah ribuan lalu menghapusnya → `7600000`. Fix di `RupiahInput.jsx`: `formatRupiah(parseFloat(value), decimals)` (memperbaiki semua field RupiahInput sekaligus). Tambahan defensif: `siForm.hna` di `InventoryDashboard.jsx` di-`parseFloat` saat `openStockIn` dan saat memilih produk.

## [v1.10.0-stable] - 2026-05-29

### Fixed

- **📦 Stok tidak lagi dobel saat Faktur Pembelian dibuat dari Surat Pesanan**: dulu Terima Barang SP dan Faktur Pembelian dua-duanya menambah stok tanpa saling tahu → stok masuk 2×. Sekarang di Buat Faktur ada pilihan **"Dari Surat Pesanan"** — pilih SP-nya, produk otomatis terisi, dan sistem memastikan stok hanya masuk sekali (entah lewat Terima Barang dulu, atau langsung dari Faktur kalau lupa Terima Barang). Beli tanpa SP tetap menambah stok seperti biasa.
  - _Detail teknis_: kolom baru `invoices.purchase_order_id` + `purchase_orders.stock_received` (ALTER ADD COLUMN IF NOT EXISTS, aman di Neon). `purchaseOrders.js` receive: set `stock_received=TRUE` saat fully received (`CASE WHEN status='received'`) + skip insert batch kalau `alreadyStocked`. `invoices.js` create: kalau faktur ber-`purchase_order_id` & SP `stock_received` → SKIP stock-in, cuma backfill HNA ke batch `source_type='purchase'`; kalau belum → stock-in + set flag; tanpa SP → stock-in normal (legacy). Frontend `InvoiceList.jsx`: dropdown "Dari SP" (`purchaseOrdersAPI`) prefill items+distributor; `purchase_order_id` ikut `...form` ke payload. Faktur lama (legacy) `purchase_order_id` NULL — tetap normal, tanpa dedup retroaktif.

## [v1.9.0-stable] - 2026-05-28

### Added

- **📄 Preview Live di Buat SP**: dokumen Surat Pesanan tampil real-time di samping form sambil diisi (distributor, produk, tanggal langsung kebaca di preview), persis seperti di Buat Nota. Bisa cek tampilan dokumen sebelum cetak.
  - _Detail teknis_: komponen baru `common/SPPreview.jsx` (mirror `NotaPreview`, render dokumen SP HTML real-time, **tanpa harga/total** sesuai SP price-free). `PurchaseOrderList.jsx`: state `layoutSettings` (fetch `printSettingsAPI.get().nota_layout` on-mount), modal Buat SP jadi 2-kolom (form kiri + `SPPreview` sticky kanan, `gridTemplateColumns: 1.2fr 1fr`), `maxWidth` diperlebar ke `min(1100px, calc(100vw - 32px))`, preview disembunyikan di mobile.

## [v1.8.9-stable] - 2026-05-28

### Changed

- **🔽 Dropdown produk di "Buat SP" sekarang sama persis seperti di Nota**: bisa cari, pilih dari daftar, atau tambah produk baru langsung dari dropdown. Sebelumnya SP satu-satunya yang masih pakai input ketik-bebas (datalist), beda sendiri dari picker produk lain di app.
  - _Detail teknis_: `PurchaseOrderList.jsx` ganti `<input list="inv-product-list">` (datalist free-text) → komponen `MasterSelect` (creatable dropdown, sama yg dipakai Nota `SalesOrderList.jsx:965` + Distributor di modal yg sama). Hapus `<datalist>`. `updateItem` dibikin atomik: autofill `unit` dari `base_unit` saat produk dipilih (sekalian fix latent double-`updateItem` bug di onChange lama). SP sisi pembelian → harga **tidak** auto-fill dari `sell_price` (beda dgn Nota), tetap manual.
- **🧾 SP tanpa kolom Harga & Total**: Surat Pesanan murni daftar pesanan barang (produk + qty). Harga/nominal sengaja dibuang karena saat memesan belum tentu tahu harga — nominal baru relevan di **Faktur Pembelian** setelah barang + faktur dari distributor datang.
  - _Detail teknis_: `PurchaseOrderList.jsx` hapus input `unit_price` di baris produk + blok Total di modal + kolom Total di tabel list + kolom Harga/Subtotal di detail expand (colSpan 6→5). Hapus helper `fmtRp` + `grandTotal` yg jadi unused. SP PDF (`generateSPPDF.js`) memang sudah tanpa harga. Backend `purchase_orders` tetap simpan `unit_price`/`total` default 0 — tanpa migrasi/perubahan schema.

### Fixed

- **📦 Tambah produk baru dari SP otomatis mendaftarkannya ke Inventory**: sebelumnya nama produk yang diketik bebas di SP jadi "hantu" — tidak terdaftar di inventory, dan stoknya **hilang diam-diam** saat barang diterima. Sekarang setiap produk SP dijamin masuk inventory.
  - _Detail teknis_: Handler `handleAddProduct/Remove/Rename` diport dari Nota — `onAdd` panggil `inventoryAPI.createProduct({ name, unit:'pcs', hna:0, ... })` → `product_master` langsung muncul di Inventory (stok 0, LEFT JOIN di `getProducts`). Hardening backend `purchaseOrders.js` receive handler: produk yg belum terdaftar (SP lama / produk dinonaktifkan) di-auto-create dulu (`INSERT INTO product_master`) sebelum stock-in, jadi `if (product)` tidak pernah di-skip diam-diam.

## [v1.8.8-stable] - 2026-05-27

### Fixed

- **🪟 Kanban Manajemen Tugas BENAR-benar glass**: wrapper container gak lagi solid putih override class. Sebelumnya v1.8.7 cuma fix token internal Kanban, tapi outer wrapper di Dashboard masih punya inline bg yang menang spec vs CSS glass-target.
  - _Detail teknis_: Root cause Dashboard.jsx:672 punya `<div className="glass-target" style={{ backgroundColor: cardBg, ... }}>`. CSS `.liquid-glass-active .glass-target { background-color: var(...) !important }` kalah specificity vs inline style. Fix: hapus inline `backgroundColor` property total dari Kanban container + stats cards (line 684) + Version badge button (line 663). Plus TasksKanban root wrapper (line 210) hapus inline `backgroundColor: bg` dan biarkan parent glass.
- **🎨 Modal "Apa Yang Baru" content area gak hardcoded white lagi**: card per-item changelog sebelumnya `bg-white dark:bg-gray-800` Tailwind hardcoded yang override glass.
  - _Detail teknis_: Dashboard.jsx:754 ganti dari `<div className="bg-white dark:bg-gray-800 ...">` ke `<div className="glass-target glass-target--ultra ...">`. CSS var theme-aware tint apply, gak perlu Tailwind class hardcoded.

### Changed

- **🌫️ Liquid Glass akhirnya konsisten di seluruh UI**: Faktur Pembelian, Surat Pesanan, Buku Besar, Toko Online, Pengaturan Cetak, Bug Reports — semua sekarang translucent dgn backdrop blur. Sebelumnya 0% glass adoption (solid putih).
  - _Detail teknis_: 6 page components audit ulang. Strategi: (1) translucent `cardBg = isDarkMode ? 'rgba(28,28,30,0.7)' : 'rgba(255,255,255,0.7)'` di setiap file, (2) inject inline `backdropFilter: 'blur(12px)'` + `-webkit-backdrop-filter` ke semua card consumer (4-7 per file). InvoiceList khusus: hapus solid bg dari `S.card` style object def line 549, tambah `className="glass-target"` ke 6 consumer JSX wrappers via batch sed. Total 24+ surface translucent + blur effect.
- **🧱 Sidebar translucent saat Vanta + Glass nyala**: sebelumnya solid `#FBFBFD` light / `#000` dark override glass tint walaupun ada class `glass-target`.
  - _Detail teknis_: Sidebar.jsx:250-255 inline bg ganti jadi `rgba(255,255,255,0.7)` / `rgba(0,0,0,0.7)` + inject `backdropFilter: blur(16px)` inline. Compose dgn glass-target class dari CSS = layered glass effect dgn stronger blur (16px > default 18px).

## [v1.8.7-stable] - 2026-05-27

### Added

- **🌫️ Vanta fog tembus di semua halaman**: sebelumnya cuma Dashboard yang punya background fog visible. Sekarang Nota Penjualan, Customer, Faktur Pembelian, Surat Pesanan, Inventory, Toko Online, Buku Besar, Pengaturan, Login, Bug Reports — semua halaman fog visible behind content.
  - _Detail teknis_: Plumb prop `isVantaMode` dari `App.js` → `ProtectedRoute` → `AppRoutes` → 11 page component. Setiap wrapper div: `backgroundColor: isVantaMode ? 'transparent' : bg`. Pendekatan prop-based dipilih karena inline style menang specificity vs CSS `!important`. Hapus CSS rule `body.vanta-active div.min-h-screen { background: transparent !important }` (v1.8.6.1) yang gak match pages tanpa class `min-h-screen` (mayoritas pages pakai `minHeight: '100vh'` inline). Pattern repeat di SalesOrderList:550, CustomerList:109, PurchaseOrderList:244, PrintSettings:77/103, InventoryDashboard:277, OnlineStoreDashboard:73, LedgerPage:63, BugReports:144, InvoiceList:564 (variant dgn inline `isDarkMode ? '#000' : '#F5F5F7'`), Dashboard:624, Login:74.
- **🪟 Liquid Glass enable by default**: sebelumnya OFF default, user perlu toggle manual. Sekarang Glass ON for fresh visitor — text tetap readable walaupun Vanta nyala karena backdrop-blur shield di cards/surfaces.
  - _Detail teknis_: `useGlassMode.js` line 31 fallback flip dari `localStorage === '1'` jadi `stored === null ? true : stored === '1'`. Backward compat: user yang sebelumnya toggle OFF (localStorage `"0"`) tetap OFF respected. User ON (`"1"`) tetap ON. Cuma `localStorage === null` (never toggled) dapat default `true`.

### Changed

- **🎨 Kanban Manajemen Tugas translucent**: gak ada blok putih solid besar lagi. Column + task card sekarang translucent dgn backdrop blur effect — Vanta visible behind, text contrast tetep tinggi (WCAG AA passed).
  - _Detail teknis_: TasksKanban.jsx tokens: `cardBg` `rgba(255,255,255,0.85)` light / `rgba(28,28,30,0.85)` dark, `columnBg` `rgba(...,0.45)`, `surface` `rgba(...,0.7)`. Column container tambah `backdropFilter: blur(14px)`, card `backdropFilter: blur(10px)` + `-webkit-backdrop-filter` fallback Safari. Contrast `#1D1D1F` text di `rgba(255,255,255,0.85)` ≈ 14:1 ✅.
- **🌗 Dark mode layering depth**: sebelumnya card `#1C1C1E` di atas bg `#000` = kontras 1.08:1 (flat). Sekarang bg `#0A0A0C` + cardBg translucent `rgba(28,28,30,0.85)` + border softer `rgba(60,60,67,0.6)` — kasih depth + Vanta-friendly.
  - _Detail teknis_: Dashboard.jsx color tokens line 563-566 update. Translucent cardBg otomatis benefit dari Liquid Glass mode backdrop-blur.

## [v1.8.6-stable] - 2026-05-27

### Added

- **🌫️ Animated background fog di seluruh app**: efek fog animasi (Vanta.js WebGL) di belakang konten seluruh halaman — bisa di-toggle on/off via tombol angin (Wind icon) di sidebar bawah atau di pojok kanan atas halaman Login. Default ON tapi otomatis OFF kalau device low-spec atau OS user prefer reduced motion.
  - _Detail teknis_: Integrasi `vanta@latest` + `three@latest` via custom hook `frontend/src/hooks/useVantaBackground.js`. Resolution order: (1) URL kill switch `?vanta=off|on`, (2) `prefers-reduced-motion: reduce`, (3) `navigator.deviceMemory < 4` low-spec auto-disable, (4) localStorage `habil_vanta_mode` (default ON). Theme-aware color scheme — light: highlightColor `#5AC8FA` midtone `#007AFF` lowlight `#FFFFFF` base `#F5F5F7` blurFactor 0.6 speed 0.5; dark: lowlight `#1C1C1E` base `#000000` blurFactor 0.75. Re-init effect saat isDarkMode change. Container `<div id="vanta-bg">` di `App.js` root dgn CSS `position:fixed inset:0 z-index:0 pointer-events:none` — canvas tidak intercept klik UI. App content `.app-content` `position:relative z-index:1`. Body `vanta-active` class drive `background:transparent` agar canvas tembus. Cards/sidebar/topbar tetap solid bg → readability terjaga. Compose well dgn Liquid Glass mode (translucent surface tembus ke Vanta). Toggle UI: `<Wind>` icon button — Login top-right (sebelah Glass + Dark mode), Sidebar bottom (sebelah Dark Mode). Cleanup `effectRef.destroy()` di unmount + saat enabled→false.

## [v1.8.5-stable] - 2026-05-26

### Fixed

- **📄 Nota PDF gak split halaman lagi kalau cuma sedikit item**: nota Albert (1 item DIANERAL 180G) yang sebelumnya split jadi 2 halaman (page 1 stop di Terbilang, page 2 cuma NOTE + signatures dgn ~150mm whitespace) sekarang muat di 1 halaman sesuai expected.
  - _Detail teknis_: Refactor pre-calc page-break di `frontend/src/utils/generateNotaPDF.js`. Hapus single-decision bundle (`totalNeeded = ketentuanH + bankH + sigBlockH + footerReserve + safetyBuffer`) yg false-positive trigger split. Ganti dengan adaptive per-block: ketentuan render per wrapped line dgn helper `ensureSpace()`, bank+sig+footer dijaga together via 1 conditional addPage check sebelum bank. SigBlockH recalibrate 30→26 (A4/A5) — actual sigGap(7)+sigNameOffset(19)=26 footprint. Debug log behind `localStorage.pdfDebug` flag.
- **🎨 Tabel nota sekarang punya border rounded**: match preview Dokumen di halaman Pengaturan.
  - _Detail teknis_: jspdf-autotable v5 gak support border-radius native. Approach: `theme: 'plain'` + headStyles `lineWidth: 0` + bodyStyles `lineColor [229,229,234] lineWidth 0.1` untuk inner separator halus. Manual `doc.roundedRect(margin, startY, w, h, 2, 2, 'S')` post-autoTable untuk outer border 2mm radius. Sweet-spot tradeoff: outer-only rounded vs full per-cell rounded (~100+ baris complex via didDrawCell hook).

### Added

- **👁️ Live preview di modal Buat Nota Baru**: split modal jadi 2 kolom — form di kiri, preview real-time di kanan. Bisa lihat hasil nota saat ngetik customer/produk/harga/tempo sebelum klik Simpan. Mirror pattern preview di halaman Pengaturan.
  - _Detail teknis_: Component baru `frontend/src/components/common/NotaPreview.jsx` — pure JSX presentational. Mirror layout `PrintSettings.jsx:194-284` tapi terima props live (form/items/settings). Extract `angkaKeTerbilang` ke `utils/angkaKeTerbilang.js` untuk shared use. Modal `SalesOrderList.jsx`: width `640px` → `min(1200px, calc(100vw - 32px))`, content layout `flex-col` → `grid 1.1fr 1fr` (form kiri + preview sticky kanan). Order number auto-compute dgn `notaCounter.next_preview` fallback. Preview update via React re-render (single source of truth: form/items state).
- **🖨️ Cetak Template Opname dari halaman Inventory**: tombol baru di header Inventory "Cetak Template" → generate PDF list produk dgn kolom Stok Fisik/Selisih/Catatan kosong untuk dicetak A4 → operator coret-coret di kertas saat opname → balik input ke app. Unblock workflow opname offline.
  - _Detail teknis_: File baru `frontend/src/utils/generateInventoryPDF.js` — jsPDF landscape A4, autoTable theme grid 9 kolom (No/Kode/Nama/Satuan/StokSistem/EDTerdekat/StokFisik/Selisih/Catatan). MinCellHeight 8mm cukup untuk tulisan tangan. Fill greybox di kolom kosong untuk highlight area input manual. Footer per page: page N of M + signature lines "Diperiksa/Disetujui oleh" di last page. Tombol di `InventoryDashboard.jsx` header pakai `headerBtn` helper existing + handler `handleExportOpnameTemplate` fetch printSettings + save PDF dgn filename timestamp.

### Migration safety

- Git tag rollback: `v1.8.4-pre-pdf-fix`
- No schema changes (frontend-only release).

---

## [v1.8.3-stable] - 2026-05-26

### Fixed

- **🔢 Nomor nota di Buat Nota Baru sekarang akurat**: sebelumnya preview nyangkut di nomor lama (mis. tampil `2605015` padahal latest `HSB-NOTA-2605025`).
  - _Detail teknis_: PostgreSQL `SUBSTRING(text FROM $param)` ternyata treat parameter sebagai **REGEX pattern** (bukan numeric position). Param `14` → match literal "14" di string → MAX kebaca `14` dari `HSB-NOTA-2605014`. Fix: ganti ke `REPLACE(order_number, $prefix, '')` parameter-safe. Affect: `backend/routes/settings.js` + `backend/routes/sales.js`.
- **🔄 Habis hapus nota, nomor baru auto-update**: gak perlu refresh manual lagi.
  - _Detail teknis_: FE refetch `notaCounter` di `openAdd()` (klik Buat Nota) + `confirmDelete()` success branch. Sebelumnya state fetch sekali di mount.
- **♻️ Nomor nota yang udah dihapus bisa dipakai ulang**: sebelumnya muncul error "Nomor Nota sudah digunakan" padahal nota udah didelete.
  - _Detail teknis_: Soft-delete tetap leave `order_number` di table → UNIQUE constraint full-table block re-use. Fix: DROP `sales_orders_order_number_key`, CREATE partial unique index `ON sales_orders(order_number) WHERE is_deleted = FALSE`. Migration idempotent di `ensureSchema()`, auto-apply saat backend start.

### Changed (UX)

- **📝 Changelog modal sekarang dual-language**: tiap baris perubahan tampil bahasa user-friendly default, dengan toggle "▶ Detail teknis (developer)" untuk expand penjelasan code-level. Goal: Fivin/Ferry/Ayah baca tanpa pusing istilah dev, tim dev tetap punya context lengkap.

---

## [v1.8.2-stable] - 2026-05-26

### Fixed (Hotfix)

- **🔢 Counter preview Auto field**: modal "Buat Nota Baru" Auto field sebelumnya tampil format lama (mis. `HSB-NOTA-26030003`) karena baca `last_number` raw dari `document_counters` (stale dari pattern lama). Sekarang backend `GET /api/settings/counters` (settings.js) enrich response dengan `next_preview` per doc_type — apply YYMM dynamic logic + MAX active nota per current month. Frontend `SalesOrderList` pakai `notaCounter.next_preview` untuk display.
- **🔄 product_master.hna auto-sync ke RAW HNA**: drift bug — `product_master.hna` stale (nilai lama dari user input manual di Edit Produk sebelum v1.8.0 label fix). Saat ini batch.hna = 288.289 (raw, benar) tapi product.hna = 301.720 (HPP lama). Fix forward: `backend/routes/invoices.js` POST + PUT sekarang auto-UPDATE `product_master.hna = item.hna` (RAW HNA per pcs) tiap kali faktur create/edit. Source of truth = faktur terbaru.

### Backfill instruction (existing data)

Untuk fix product.hna stale di data existing tanpa menunggu faktur baru:

- **Option A** (per produk): buka faktur existing untuk produk tsb → klik "Update Faktur" tanpa edit apa-apa → trigger auto-sync.
- **Option B** (bulk): jalanin sekali `node backend/scripts/backfill-hna-raw.js` dari `backend/` dir dengan DATABASE_URL pointing ke prod. Script log report perubahan per produk.

---

## [v1.8.1-stable] - 2026-05-26

### Fixed (Critical Bugs)

- **🔢 Counter nomor nota dynamic per bulan**: sebelumnya nyantol di YYMM bulan lama (mis. nota Mei tapi format `2603xxx`). Sekarang `generateOrderNumber()` di `backend/routes/sales.js` deteksi current YYMM, reset counter ke 001 tiap bulan baru via `last_yymm` column. Sync to MAX active nota per current month untuk handle delete + re-use. Schema additive: `ALTER TABLE document_counters ADD COLUMN IF NOT EXISTS last_yymm VARCHAR(4)`.
- **🔄 Edit Nota stock sync (PUT /sales)**: sebelumnya PUT cuma DELETE+INSERT sales_items tanpa sentuh inventory → edit qty 5→12, stock di batch gak update. Sekarang implement reverse-old + apply-new pattern (mirror DELETE): fetch old 'out' mutations → reverse qty ke batch → DELETE mutations lama → FEFO re-deduct + INSERT mutations baru. Transactional safe.
- **🎯 Edit Nota batch picker pre-fill**: `openEdit()` di `SalesOrderList.jsx` sekarang include `batch_no_snapshot` + `expired_date_snapshot` di items + re-fetch batches per item via `getAvailableBatches()` + set `_selected_batch` dari snapshot. Dropdown tampil + auto-select batch yang dipilih sebelumnya.
- **📋 PUT /sales re-snapshot batch + ED**: PUT handler peek first FEFO batch + update `batch_no_snapshot` + `expired_date_snapshot` di sales_items (mirror POST). PDF nota print sekarang tampil batch/ED sub-line walaupun nota di-edit.
- **📄 PDF Nota page-split A5/A6 fix**: `generateNotaPDF.js` sigBlockH dihitung lebih akurat dari `sigGap + sigNameOffset + bottomBuffer` (sebelumnya undercount 14mm). Safety buffer 5mm + page-fit check pakai `pageHeight - margin` (sebelumnya cuma `-4`). 5-10 items A5 sekarang fit 1 page tanpa split.

### Added (Nota Tax-Friendly + UX)

- **💰 PDF Nota tax-friendly breakdown**: tampilkan Subtotal (DPP) + PPN 11% + Grand Total decompose dari `order.total` (Grand Total = DPP × 1.11, asumsi harga jual gross/inc PPN). Untuk laporan SPT customer-facing.
- **📅 PDF Nota Jatuh Tempo header**: kalau `due_date` ada AND payment_method non-Tunai → tampil "JT: 09 Jun 2026" di header info kanan (merah, bold).
- **💵 Form nota conditional due_date**: pilih `payment_method='Tunai'` → field Tempo Pembayaran auto-hidden + auto-clear (`due_date=''`, `payment_terms=null`). Tampil hint "Pembayaran Tunai — tidak ada tempo". Switch ke Transfer/QRIS → field muncul kembali.

### Migration safety

- Git tag rollback: `v1.8.0-pre-nota-fix`
- Schema additive only — `ALTER TABLE document_counters ADD COLUMN IF NOT EXISTS last_yymm` safe re-run.

---

## [v1.8.0-stable] - 2026-05-26

### Added (Major Features)

- **🏷️ HNA / HPP Consistency Refactor**: Inventory list split kolom "HNA (exc PPN)" + "HPP (inc PPN)" yang computed `hna × 1.11`. Edit Produk + Edit Batch + Stok Masuk semua tampil chip computed HPP. Bedain mana harga raw vs harga kulak dengan PPN. **Konvensi storage**: `product_master.hna` dan `inventory_batches.hna` = RAW HNA per pcs (exc PPN). HPP dihitung di display layer.
- **💰 Decimal Precision Input (Indo format)**: `frontend/src/utils/rupiah.js` (`formatRupiah`/`parseRupiah`/`hppFromHna`) + `frontend/src/components/common/RupiahInput.jsx` (dual-mode focus=edit/blur=format). Input HNA / Disc COD / Stok Masuk support 2 digit desimal dengan format Indo "Rp 288.288,25" (titik ribuan + koma desimal). Backend `DECIMAL(15,2)` sudah support, frontend kini gak truncate ke integer.
- **✂️ Edit Faktur Simplification**: Per row sembunyikan cascade fields (HNA × QTY, Disc Nominal, HNA Baru, HNA/Item, COD Bagian, HNA After COD) by default. Tampil HPP final highlight (green chip) + tombol "Detail kalkulasi" expandable untuk yang mau verify breakdown.
- **📐 Karton UX Consistency**: Faktur form tambah conversion preview "20 karton (= 240 pcs)" mirror SalesOrderList. SP PDF tambah sub-line `(= X pcs)` konsisten dengan Nota PDF.
- **🧮 Tax Helper Konsolidasi**: `backend/utils/tax.js` (`PPN_RATE`/`hppFromHna`/`hnaFromHpp`) + `frontend/src/utils/rupiah.js` mirror. Replace `* 1.11` hardcoded di 4+ lokasi (backend invoices.js, backend inventory.js, frontend InvoiceList.jsx ×3).

### Fixed

- **Backend `/batches-by-product` HPP formula salah**: sebelumnya `(hna / qty_current) * 1.11` — `hna` di batch sudah per-pcs jadi pembagian salah. Fix ke `hna * 1.11`.
- **PDF Laporan HPP label**: sub-row sebelumnya cuma `HPP Rp X` — sekarang eksplisit `HPP/pcs (inc PPN): Rp X,XX` dengan 2 decimal digit.

### Backfill

- **Script `backend/scripts/backfill-hna-raw.js`**: one-time sync `product_master.hna` → RAW HNA dari latest active batch. Run manual: `node backend/scripts/backfill-hna-raw.js`. Log report perubahan (before/after/delta) per produk. Skip produk tanpa active batch.

### Migration safety

- Git tag rollback: `v1.7.0-pre-hna-hpp-refactor`
- Schema additive only — no DROP, no rename existing column.

---

## [v1.7.0-stable] - 2026-05-25

### Added (Major Features)

- **💰 Tiered Pricing (Grosir Tier)**: Schema `product_price_tiers` (per-unit, per-qty-range). Backend `backend/utils/pricing.js` resolver + endpoints GET + PUT `/products/:id/tiers`. Frontend Product form modal: inline CRUD tier rows. SalesOrderList auto-resolve saat qty/unit/product change + UI tag "🏷️ Harga grosir tier diaplikasikan".
- **📊 Multi-Select Nota Penjualan + Export PDF Laporan**: Checkbox column + sticky action bar. `frontend/src/utils/generateLaporanPDF.js` (landscape A4, tabel ringkasan, Grand Total, breakdown Lunas/Belum Bayar).
- **📦 Stok Keluar Batch Picker**: Dropdown batch di modal Stok Keluar (default FEFO terdekat, bisa override manual). Backend `POST /stock-out` accept `selected_batch_id` → single-batch deduction skip FEFO loop.
- **PDF Nota item: batch_no + ED snapshot**: `sales_items` add `batch_no_snapshot` + `expired_date_snapshot` (additive ALTER). POST `/sales` peek first FEFO batch saat INSERT sales_items. `generateNotaPDF` tampil sub-line "Batch: X · ED: Y" kalau snapshot ada.

### Fixed

- **Filter textbox Nota tidak kepotong**: tambah `textOverflow: ellipsis` + `whiteSpace: nowrap` + `overflow: hidden` + `paddingRight: 32px` (ruang chevron) + minWidth sesuai opsi terpanjang.
- **Footer "Business Management System" di root level dihapus** (`index.js`): gak ikut theme system (dark mode bocor) + redundant dengan version label di Sidebar badge, Login footer, Dashboard footer, document.title.

### Infrastructure

- Git tag `v1.6.0-pre-tier-pricing` di-push sebelum overhaul (rollback aman).
- Neon manual snapshot dibuat user.
- Schema 100% additive (`CREATE TABLE IF NOT EXISTS` + `ALTER TABLE ... IF NOT EXISTS`). Backward-compat: tier resolution return NULL kalau tabel kosong → fallback ke `sell_price`/`sell_price_pack` existing.

---

## [v1.6.0-stable] - 2026-05-25

### Added (Major Feature: Multi-Unit Packaging — Carton ↔ Pcs)

- **product_master Dual-Unit + Dual-Price**: schema additions `base_unit` (canonical pcs/btl/sachet), `pack_unit` (karton/dus/box, optional), `pack_size` (1 pack = N base, default 1 = backward compat), `sell_price_pack` (harga per kemasan independent dari `sell_price` per eceran). Allow user kasih diskon grosir per karton vs eceran.
- **Backend Conversion Utility** (`backend/utils/uom.js`): `toBase()` / `fromBase()` / `pricePerBase()` — single source of truth untuk konversi unit. Dipakai di 4 backend flow.
- **Inflow Backend**: POST `/api/invoices` + POST `/api/purchase-orders` + receive endpoint auto-convert qty input → base unit + snapshot fields (`qty_in_unit`, `pack_size_at_*`, `source_qty_value/unit/pack_size` di inventory_batches) untuk audit trail lengkap.
- **Outflow Backend**: POST `/api/sales` convert qty → base sebelum FEFO deduct + sales_items snapshot. inventory_mutations tambah `qty_unit` + `qty_in_unit` untuk audit context.
- **invoice_items.unit column** (sebelumnya **MISSING** sama sekali): distributor invoice unit kini tersimpan. Kritis untuk multi-unit accuracy.
- **purchase_order_items**: tambah `qty_in_unit` + `pack_size_at_po` + `received_qty_in_unit` snapshot. Receive flow preserve unit (sebelumnya unit di-drop, qty dianggap pcs).

### Added (Frontend)

- **`frontend/src/constants/units.js`**: `BASE_UNITS` + `PACK_UNITS` lists + utility mirrors (`toBase`, `fromBase`, `isPackUnit`, `getProductUnits`, `formatQtyWithConversion`).
- **Product Form Modal** (InventoryDashboard): 4 field baru — Base Unit dropdown, Pack Unit dropdown (optional), Pack Size, Sell Price per Pack. UI hint live preview "1 karton (12 pcs) — Per pcs: Rp 20.833".
- **SalesOrderList**: unit dropdown smart (product-aware) + auto-fill price/HPP saat unit berubah (base ↔ pack) + conversion preview "📐 1 karton = 12 pcs" + auto-pickup `sell_price_pack` saat pack unit dipilih.
- **PurchaseOrderList**: unit dropdown + conversion preview.
- **InvoiceList**: ADD kolom Satuan (sebelumnya MISSING di UI) — dropdown dengan optgroup Eceran vs Kemasan.

### Display Updates

- **InventoryDashboard batch row**: append "240 pcs (= 20 karton)" preview kalau pack_size > 1.
- **PDF Nota Penjualan** (`generateNotaPDF.js`): qty cell display user-friendly form (qty_in_unit + unit), append "(= N pcs)" sub-line di product_name kalau pack dipakai. Audit transparency.
- **PDF Surat Pesanan** (`generateSPPDF.js`): qty cell pakai qty_in_unit snapshot.

### Backward Compatibility

- Schema migrations 100% additive (`ALTER TABLE ... IF NOT EXISTS` dgn sensible defaults `pack_size=1`). Existing data unchanged — `pack_size=1` artinya `qty == qty_in_unit` (no conversion).
- Existing nota/faktur lama tetap behave normal — snapshot fields default NULL = treat as base unit.
- Backfill `base_unit` dari kolom `unit` existing (one-time UPDATE di ensureSchema).

### Infrastructure

- **Git tag** `v1.5.1-pre-multi-unit` di-push sebelum overhaul — rollback aman.
- **Neon snapshot manual** dibuat user sebelum migration (33.51 MB di "production" branch).

---

## [v1.5.1-stable] - 2026-05-25

### Added (UX Enhancement: OpnameModal Inline Batch CRUD)

- **Add Batch dari Modal Opname**: Tombol "+ Batch Baru" di header produk di sisi kanan modal Stok Opname per-Batch. Buka `BatchFormModal` (mode 'add') secara nested (zIndex 2100 > opname 2000). Tidak perlu close modal opname lalu navigate ke ProductDrawer.
- **Edit + Delete + Adjust per Batch**: Setiap batch card kini punya icon row (Sliders/Pencil/Trash2) di pojok kanan atas. Adjust qty inline dengan alasan audit (wajib diisi). Delete soft (`is_active=FALSE`) dengan guard `qty_current = 0` di backend — error message muncul kalau qty > 0.
- **Empty State CTA**: Produk tanpa batch kini tampilkan tombol "+ Tambah Batch Pertama" (CTA inline biru) — bukan pesan static "Lakukan Stok Masuk dulu".

### Fixed (Backend Safety: Deleted Batch Tidak Bocor ke Nota)

- Audit menemukan 4 query backend yang baca `inventory_batches` dengan filter `qty_current > 0` TANPA filter `is_active`. Kalau ada batch soft-deleted dengan qty residual > 0 (race-condition edge case), bisa bocor ke flow stock-out/FEFO.
- **Patches**:
  - `backend/routes/inventory.js:205-207` — `/stock-out` FEFO query
  - `backend/routes/inventory.js:431` — opname legacy fallback FEFO
  - `backend/routes/inventory.js:538-543` — `/batches-by-product/:productId` (dropdown batch di nota)
  - `backend/routes/sales.js:157-163` — POST nota auto-stock-out FEFO
- Semua tambah `AND COALESCE(is_active, TRUE) = TRUE` (fail-safe untuk legacy NULL rows pre-v1.4.0).

### Infrastructure

- **Git tag `v1.5.0-pre-opname-crud`** di-push sebelum rework — rollback aman via `git checkout` atau `git revert`.
- **Reuse `BatchFormModal` & `inventoryAPI`** — zero duplikasi component/method. `stockIn`, `deleteBatch`, `adjustBatch`, `updateBatch`, `getProductBatches` sudah ada.
- **CI build pre-check** per `feedback_cra_ci_build_check.md` — `CI=true npm run build` lulus sebelum push.

---

## [v1.5.0-stable] - 2026-05-25

### Added (Major Feature: Liquid Glass Theme)

- **🪟 Liquid Glass Theme Overlay (Beta)**: Tema visual berbasis Apple Liquid Glass (WWDC25, iOS 26 / macOS 26 design language). Sidebar, modal, drawer, cards (stats Dashboard, Customer cards, welcome modal cards, changelog modal, kanban add/edit/trash modal, ConfirmModal, opname/batch/product modal) berubah jadi semi-transparent dengan backdrop blur + saturate + inner glow + subtle border.
- **Toggle di Login Page**: Tombol Sparkles icon di pojok kanan atas, sebelah Dark Mode toggle. Filled saat ON, outline saat OFF. First-time enable tampil warning modal (sekali aja, persist via `localStorage.habil_glass_warned`). Auto-detect device <4GB RAM via `navigator.deviceMemory` → tampil hint.
- **Animasi 350ms Crossfade**: CSS transition `cubic-bezier(0.4, 0, 0.2, 1)` untuk `backdrop-filter` + `background-color` + `box-shadow` + `border-color`. Icon Glass micro-animation: scale 1.08 saat aktif, scale 0.88 saat click (ripple). Body bg auto-transition.
- **3 Glass Tier (Apple HIG)**: Regular (frost 18px) untuk sidebar, Clear (24px) untuk modal/drawer/sheet, Ultra (12px) untuk toast/chip. Saturate 180% sesuai Apple guideline.
- **4 Tint Variants**: `glass-target--tint-blue/green/orange/purple` untuk accent overlay. Diterapkan ke 4 stats cards Dashboard sesuai metrik.

### Safety (Triple Layer)

- **Git Tag Backup**: `v1.4.2-pre-glass-stable` di-push sebelum mulai overhaul. Rollback via `git checkout` atau `git revert`.
- **URL Kill Switch**: `?glass=off` di URL force-disable walau localStorage ON. `?glass=on` force enable untuk demo.
- **Try-catch Wrapper**: `useGlassMode` hook wrap `localStorage` access + `body.classList.toggle()` → auto-disable + console.warn kalau gagal.
- **OS Preference Respect**: `@media (prefers-reduced-transparency: reduce)` → auto-disable glass walau toggle ON. `prefers-reduced-motion: reduce` → animasi jadi instant.
- **Browser Fallback**: `@supports not (backdrop-filter)` → fallback ke solid 92% opacity bg.

### Added (Infrastructure)

- **`frontend/src/styles/liquid-glass.css`**: Single source of truth untuk glass styling, scoped via `body.liquid-glass-active` class. Zero impact saat toggle OFF (specificity tidak match).
- **`frontend/src/hooks/useGlassMode.js`**: Centralized state hook dengan 3-tier resolution (URL > OS pref > localStorage).
- **Skill `frontend-design`** dari Anthropic terinstall di `~/.claude/skills/frontend-design/` untuk bantu Tailwind/CSS animation pattern.

### Excluded from Glass (Intentional)

Tabel rows (Inventory/Nota/Customer) — readability critical, tetap solid bg.
Form input fields — focus state harus crisp.
Severity badges (expired, low stock) — contrast critical.
TasksKanban container — terlalu banyak nested element, hanya modal-nya yang glass.
Toast notifications — durasi terlalu singkat, glass effect kurang impactful.

## [v1.4.2-stable] - 2026-05-25

### Fixed

- **Dashboard Dark Mode (Kanban)**: Section Manajemen Tugas + task cards + DRAG HERE TO DELETE zone + modal add/edit kini ikut dark mode. Root cause: `TasksKanban` di-render tanpa prop `isDarkMode` plus banyak hardcoded `bg-white/[0.x]` di komponen. Fix: pass props + ganti semua color jadi inline conditional + tambah dark variants `PRIORITY_COLORS`.
- **Inventory — Mini Stock Bar**: Bar visual di kolom Stok kini disembunyikan untuk produk tanpa `min_stock` (sebelumnya bar full-width nyasar). Tambah aria-label "Stok X dari minimum Y".
- **Inventory — Exp Terdekat Konsistensi**: Produk aman (>90 hari) tampil plain green text (tanpa badge bg), hanya yang mendekati/expired punya badge solid. Dark mode badge bg di-tuning ke tone gelap proper.
- **Nota Penjualan — Empty State Colspan**: Fix `colSpan={6}` → `7` di empty state + expanded item row (tabel jebol di tablet/mobile sebelumnya).

### Added

- **Nota Penjualan — Sort Header**: Klik header No.Nota / Tanggal / Total → toggle sort asc/desc dengan chevron indicator. Default Tanggal terbaru.
- **Nota Penjualan — Filter Empty State Smart**: Pesan empty state otomatis sesuai konteks ("Tidak ada nota yang cocok dengan filter" vs "Belum ada nota penjualan").
- **Customer — Aggregate Metadata**: Setiap card tampil badge `📄 N nota · 💰 Rp X.XM · ⏱ Last: tanggal`. Backend `GET /customers` join `sales_orders` (by customer_id + fallback name) untuk hitung total_orders, total_spent, last_sale_date.
- **Customer — Sort Dropdown**: A→Z / Z→A / Paling Aktif / Top Spender / Terlama Bertransaksi.
- **Customer — Empty Data Callout**: Customer tanpa telepon & alamat tampil banner orange "Lengkapi telepon & alamat →" (clickable → buka edit modal).
- **Customer — Empty State CTA**: Ganti generic "Belum ada customer" dengan ikon Users + CTA primary "Tambah Customer Pertama".
- **Accessibility**: Aria-label untuk semua icon button (Cetak/Edit/Hapus nota, Edit/Hapus customer, Stok in/out/edit/delete inventory). Toast pakai `role="status" aria-live="polite"`.

## [v1.4.1-stable] - 2026-05-24

### Added

- **Dark Mode di Login**: Toggle ☀️/🌙 di pojok kanan atas Login page. Preferensi tersimpan ke `localStorage.habil_dark_mode` dan persist saat lanjut ke main app — tidak perlu login dulu untuk ganti tema.
- **Welcome Modal Auto-Sync**: Popup "APA YANG BARU?" tiap login otomatis render dari `RELEASES[0].changes`. Setiap perubahan punya ikon + badge type (Sparkles/Wrench/Palette/Zap untuk feat/fix/ui/perf). Tidak hardcoded lagi — tinggal tambah RELEASES entry, modal auto-update.

### Changed

- **Roadmap Modal**: Password Hashing dihapus dari Upcoming Features karena sudah ter-implement sejak v1.3.40 (bcrypt dual-mode dengan auto-upgrade plaintext saat login).
- **Upcoming Features baru**: QR/Barcode Scanner, Predictive Restocking Alerts, TypeScript Migration ditambahkan sebagai planning publik.
- **Komentar `upcoming` array**: Tambah dokumentasi inline di `Dashboard.jsx` — fitur yang shipped harus DIHAPUS dari upcoming dan dipindah ke RELEASES[0].changes.

## [v1.4.0-stable] - 2026-05-24

### Added (Inventory Module Revamp)

- **Expandable Row per Produk**: Chevron di kolom pertama list — klik untuk lihat semua batch (No. Batch, ED, Qty, HNA) langsung tanpa pindah halaman. Sudah tidak misteri "ada batch apa di balik nama produk".
- **Detail Drawer (Slide-in dari Kanan)**: Klik nama produk → drawer 520px desktop / fullscreen mobile dengan 3 tab: **Profil** (master + total stok + nilai inventaris), **Batches** (CRUD lengkap: edit, adjust qty, hapus), **Riwayat** (20 mutasi terakhir dengan timeline).
- **Edit Batch Penuh**: Modal edit batch dengan field No. Batch, Tanggal Expired, HNA, Catatan. Untuk ubah qty pakai tombol **Adjust** yang menulis ke audit trail (alasan wajib).
- **Adjust Qty Batch**: Dialog adjust qty manual dengan field alasan wajib — semua adjustment tercatat sebagai mutation `adjust` dengan keterangan jelas.
- **Stok Opname Per Batch**: Modal opname total rombak — 2-pane layout (kiri list produk + search, kanan list batch dengan input fisik per batch). Selisih ke-trace ke batch spesifik di audit trail. Backward-compat dengan opname lama.
- **Tombol Stok Keluar di Header**: Sebelumnya hanya di icon row, sekarang prominent di toolbar (parity dengan Stok Masuk).
- **Filter Status Produk**: Dropdown filter di toolbar — Semua / Stok rendah / Mendekati expired / Sudah expired.
- **Mini Stock Bar**: Visual bar kecil di kolom Stok (qty vs min_stock ratio) dengan color coding hijau/orange/merah.
- **Endpoint Baru**: `GET /inventory/products/:id/full` (single payload product+batches+mutations untuk drawer), `PUT/DELETE /inventory/batches/:id`, `POST /inventory/batches/:id/adjust`, `GET /inventory/products/:id/batches`.

### Changed

- **Schema**: `stock_opname.batch_id` (nullable FK) + `inventory_batches.notes` + `inventory_batches.is_active` untuk soft-delete batch.
- **Opname Adjustment Logic**: Per-batch INSERT mutation type `in`/`out` dengan `reference_id = stock_opname.id` — audit trail lebih granular daripada per-product proportional FIFO lama.
- **Modal UX**: Loading state di tombol Simpan, error inline merah dengan ikon, Esc untuk tutup, click-overlay-to-close konsisten.
- **Realtime Emit**: `inventoryBatchUpdated` event ke Socket.io setelah edit/delete/adjust batch — drawer & list auto-refresh.

### Skills (Design System Bootstrap)

- Install Claude Code skill **ux-designer** (WCAG 2.2 AA, Apple HIG audit) + **design-auditor** (19-rule design review) di `~/.claude/skills/` untuk gating kualitas UI iterasi berikutnya.

## [v1.3.47-stable] - 2026-05-24

### Fixed (Critical)

- **Tambah Produk Gagal — Duplicate Key Constraint**: Error `duplicate key value violates unique constraint "product_master_pkey"` saat tambah produk baru di Inventory. Root cause: sequence `product_master_id_seq` tertinggal di angka lama setelah data migration Supabase → Neon (incident v1.3.11) — saat INSERT baru, sequence return ID yang sudah dipakai → tabrakan dengan baris existing. Fix: tambah `setval()` resync di `ensureSchema()` untuk 4 tabel SERIAL (`product_master`, `inventory_batches`, `inventory_mutations`, `stock_opname`). Idempotent, jalan tiap cold-start.

## [v1.3.46-stable] - 2026-05-11

### Fixed

- **Nota PDF — Layout 2 Halaman**: PDF nota tidak lagi terpecah menjadi 2 halaman. Root cause: fallback `finalY = pageHeight - 80` terlalu besar sehingga bank info check memicu `addPage()`, plus signature fixed di `pageHeight - 28` tanpa mempertimbangkan konten di atasnya. Fix: fallback diperbaiki, space pre-dihitung sebelum render, semua elemen bawah (NOTE, rekening, QRIS, tanda tangan) dipindahkan sekaligus jika tidak cukup ruang, signature kini mengikuti posisi konten (relatif, bukan fixed).

## [v1.3.45-stable] - 2026-05-11

### Fixed

- **Nota PDF Footer Sync**: "Dengan senang hati melayani anda" (dan semua data Pengaturan) kini benar-benar masuk ke PDF. Root cause: mismatch key `shop_name`/`footer` (yang disimpan UI) vs `company_name`/`footer_text` (yang dibaca PDF generator). Semua layer kini pakai key yang konsisten dengan fallback backward-compat.

### Added

- **Pengaturan Cetak — 4 Field Baru**: Nama Penanda Tangan, Info Rekening Bank, Teks QRIS, dan Ketentuan/Notes. Semua field langsung tampil di live preview Pengaturan.
- **Nota PDF — Hormat kami + Nama**: Garis tanda tangan kanan kini menampilkan label "Hormat kami," dan nama penanda tangan dari Pengaturan (sebelumnya hanya garis kosong dengan nama toko).
- **Nota PDF — NOTE/Ketentuan**: Field ketentuan pengembalian barang tampil merah bernomor di PDF (isi per baris di Pengaturan).
- **Nota PDF — Info Rekening & QRIS**: Rekening bank dan teks QRIS tampil di atas tanda tangan pada PDF nota.

## [v1.3.44-stable] - 2026-05-10

### Fixed (Critical)

- **Schema payment_status + paid_at**: Dua kolom ini kini dibuat otomatis via `ALTER TABLE IF NOT EXISTS` — dashboard stats laba kotor dan endpoint update status bayar tidak lagi crash pada fresh DB deployment.
- **Product Rename Sync**: Rename produk kini mengupdate `product_catalog`, `product_master`, dan `invoice_items` secara bersamaan — nama lama tidak lagi muncul di dropdown setelah rename.
- **Opname FOR UPDATE**: Deduction batch stok saat opname kini menggunakan `SELECT ... FOR UPDATE` — mencegah double-deduct jika 2 opname berjalan bersamaan untuk produk yang sama.
- **Batch Picker Expired Filter**: Dropdown pemilih batch di nota penjualan tidak lagi menampilkan batch yang sudah melewati `expired_date`.
- **Soft-delete GET/:id**: Faktur dan Surat Pesanan yang sudah dihapus kini mengembalikan 404 saat diakses via direct URL — sebelumnya masih bisa dibuka.
- **Over-receive Guard**: Penerimaan barang di Surat Pesanan kini divalidasi — tidak bisa menerima lebih dari qty yang dipesan, dengan error jelas dan ROLLBACK otomatis.
- **HPP NaN Fix**: Kolom HPP di daftar faktur tidak lagi menampilkan "NaN" untuk item dengan `hna_per_item = 0` atau undefined.

### Performance

- **API Timeout**: Timeout global Axios naik dari 10s → 30s — operasi besar seperti generate PDF tidak lagi gagal timeout di production.
- **Kanban History**: Hapus wasted API call (`tasksAPI.getAll`) yang terpanggil sia-sia setiap kali membuka history task.

## [v1.3.43-stable] - 2026-05-10

### Fixed (Critical)

- **FEFO Transaction Safety**: Stock deduction saat buat nota penjualan kini berada di dalam DB transaction (sebelum COMMIT) — mencegah race condition yang bisa menyebabkan stok negatif jika 2 user order produk sama bersamaan. Menggunakan `SELECT ... FOR UPDATE` untuk lock batch.
- **FEFO Expired Filter**: Batch yang sudah melewati `expired_date` tidak lagi digunakan untuk FEFO deduction — mencegah penjualan produk kadaluarsa.
- **Stok Kurang → Error + Rollback**: Jika stok tidak cukup untuk memenuhi nota, transaksi dibatalkan seluruhnya (ROLLBACK) dan user mendapat error jelas "Stok X tidak mencukupi (kurang: Y)" — sebelumnya nota tersimpan tapi stok tidak terpotong.
- **Invoice Create Transaction**: Simpan faktur masukan kini fully atomic — jika auto stock-in gagal di salah satu item, seluruh faktur di-rollback. Tidak ada lagi kondisi invoice tersimpan setengah-setengah.
- **Invoice Delete Cleanup**: Hapus permanen faktur kini juga menghapus `inventory_batches` dan `inventory_mutations` terkait — mencegah phantom stock yang menggelembungkan laporan stok.
- **Schema Missing Columns**: Tambah `ALTER TABLE IF NOT EXISTS` untuk `gross_profit` (sales_orders) dan `unit_hpp` (sales_items) — fresh DB deployment tidak lagi crash saat buat nota pertama.
- **Draft Clear Scoped**: Draft delete saat save invoice kini hanya hapus draft milik invoice yang bersangkutan, bukan SEMUA draft — mencegah draft user lain terhapus secara tidak sengaja.

### Performance

- **Invoice List N+1 Fix**: Hapus auto-expand semua baris faktur saat halaman dibuka — menghilangkan 50+ API calls beruntun yang membuat halaman berat. Faktur kini mulai collapsed, expand per-klik.

### UI

- **Filter Tahun Dinamis**: Dropdown filter tahun di Nota Penjualan kini auto-generate ±2 tahun dari tahun berjalan — tidak lagi hardcoded 2024-2026.

## [v1.3.42-stable] - 2026-05-10

### Added

- **Product MasterSelect di Nota Penjualan**: Dropdown produk pada form nota penjualan kini menggunakan komponen MasterSelect — lengkap dengan pencarian, tambah produk baru inline, rename, dan hapus produk (soft-delete). Konsisten dengan pola dropdown Customer.
- **HPP Auto-fill Reliable**: Saat memilih produk via MasterSelect, HPP/HNA otomatis terisi dari batch FEFO dan tetap bisa diedit manual per baris produk.

### Fixed

- **Error Feedback Inventory**: Pesan error saat menambah/mengedit produk di modul Inventory kini tampil dengan benar — toast merah (❌) dan pesan inline di dalam modal. Sebelumnya error ditampilkan sebagai toast hijau (✅) sehingga terkesan berhasil padahal gagal.

## [v1.3.41-stable] - 2026-05-05

### Added

- **Batch Number Faktur**: Field "No. Batch/Lot" per item di faktur masukan. Nilai ini tersimpan ke `invoice_items.batch_number` dan juga digunakan sebagai `batch_no` di `inventory_batches` saat auto stock-in — memungkinkan traceability batch ke level penjualan.
- **Tempo Pembayaran Nota**: Quick-select 7/14/30 hari di form nota penjualan. Klik tombol → `due_date` otomatis dihitung dari `sale_date`. Kolom `due_date` dan `payment_terms` (jumlah hari) kini tersimpan di DB.
- **Quick-Select Jatuh Tempo Faktur**: Tombol +1/+7/+21/+30 hari di form faktur masukan — mengisi `due_date` relatif terhadap `purchase_date` dengan satu klik. Tombol aktif di-highlight biru.
- **Dropdown Batch Harga di Nota**: Saat memilih produk di nota penjualan, sistem menampilkan dropdown semua batch tersedia (batch_no, ED, stok, HNA) dari `inventory_batches`. Pilih batch → HPP otomatis terisi. Endpoint baru: `GET /api/inventory/batches-by-product/:productId`.

### UI/UX

- **Animasi Overdue Faktur & Nota**: Badge "Terlambat Xh" beranimasi pulse (kelap-kelip halus) saat faktur/nota sudah melewati due_date — lebih mudah terlihat tanpa mengganggu keterbacaan.

### Fixed

- **Persistent Login (7 Hari)**: Token JWT diperpanjang dari 15 menit ke 7 hari — user tidak perlu login ulang setiap membuka browser di komputer yang sama.

## [v1.3.40-stable] - 2026-04-26

### Security

- **bcrypt Password Hashing**: Dual-mode migration — password plaintext otomatis di-hash bcrypt saat login pertama kali. Seed user baru langsung ter-hash.
- **Rate Limiting Login**: Endpoint `/api/auth/login` dibatasi 5 percobaan per 15 menit per IP menggunakan express-rate-limit.
- **Auth Middleware Tasks**: Semua endpoint `/api/tasks` kini memerlukan autentikasi JWT.

### Added

- **Validasi Hapus Customer**: Customer yang masih memiliki nota penjualan belum lunas tidak bisa dihapus (return 400 dengan pesan informatif).

### UI/UX

- **Toast Notifications**: Seluruh `alert()` browser (30+ lokasi) diganti dengan toast notification in-app di semua komponen.
- **PDF Loading State**: Tombol cetak di Nota Penjualan dan Surat Pesanan menampilkan "Membuat PDF..." dan di-disable selama proses.
- **Mobile Table Overflow**: Semua tabel (`<table>`) kini dibungkus `overflowX: auto` — dapat di-scroll horizontal di layar kecil.

### Fixed

- **Console.log Production**: Hapus 3 `console.log` debug dari Dashboard.jsx yang tidak diperlukan di production.

## [v1.3.39-stable] - 2026-04-29

### Added

- **Pelunasan Date Picker**: Klik badge "BELUM BAYAR" kini membuka modal konfirmasi dengan date picker — user bisa memilih tanggal pelunasan secara manual (bukan otomatis `NOW()`). Tanggal yang sudah tersimpan di bawah badge "LUNAS" juga bisa diklik (✏️) untuk diedit kapan saja.
- **Batalkan Pelunasan**: Modal edit pelunasan menampilkan tombol "Batalkan Pelunasan" untuk mengembalikan status nota ke Belum Bayar.
- **Channel Online/Offline**: Setiap nota penjualan kini memiliki flag saluran — 🏪 Offline (default) atau 🛒 Online/Marketplace. Berguna sebagai pembeda untuk keperluan laporan pajak (digunggung vs tidak digunggung). Flag ini hanya tampil di sistem, **tidak masuk PDF nota**.
- **Filter Saluran**: Filter bar Nota Penjualan kini memiliki dropdown "Semua Saluran / Offline / Online" untuk menyaring berdasarkan channel.
- **Badge Channel di Tabel**: Kolom Customer menampilkan badge kecil 🏪 OFFLINE / 🛒 ONLINE di bawah nama customer.
- **Field Saluran di Form**: Modal buat/edit nota memiliki dropdown "Saluran Penjualan" untuk memilih Offline atau Online/Marketplace.

### Technical

- Backend: `PATCH /sales/:id/payment-status` menerima `paid_at` opsional di body — jika dikirim dipakai, jika tidak fallback ke `NOW()`.
- Backend: Kolom `channel VARCHAR(10) DEFAULT 'offline'` ditambahkan ke tabel `sales_orders` via `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` (aman, data lama otomatis 'offline').
- Backend: `POST /sales` dan `PUT /sales/:id` menerima dan menyimpan field `channel`.

## [v1.3.38-stable] - 2026-04-23

### Fixed

- **Edit SP Loading State**: Tambah `isSaving` state pada form Edit SP — tombol "Simpan" berubah menjadi "Menyimpan..." dan di-disable saat request berlangsung. Error saat edit kini tampil inline di bawah form (sebelumnya tersembunyi).
- **Auto Counter SP Loncat**: `generatePONumber` kini sync `last_number` ke `MAX(actual non-deleted SP numbers)` sebelum increment — counter tidak loncat setelah SP dihapus.
- **Manual SP Nomor Deleted**: Ganti UNIQUE constraint kolom `po_number` menjadi partial unique index (`WHERE is_deleted = FALSE`) — nomor SP yang sudah dihapus kini bisa dipakai ulang tanpa error "sudah digunakan".
- **Edit SP Date Empty**: Sanitize `expected_date` dan `order_date` ke `null` di backend PUT route saat nilai kosong — mencegah error `invalid input syntax for type date: ""` saat edit SP dengan Estimasi Tiba dikosongkan.

## [v1.3.37-stable] - 2026-04-23

### Fixed

- **Duplicate Key Customer**: Reset sequence `customers_id_seq` otomatis saat server start — mencegah error "duplicate key violates constraint customers_pkey" saat menambah customer baru di form Nota Penjualan. Root cause: sequence tidak tersinkron setelah migrasi data dari Supabase.
- **Duplicate Key Bug Report**: Reset sequence `bug_reports_id_seq` otomatis saat server start — mencegah error saat mengirim laporan bug via form "Kirim Laporan".

### Changed

- **Cleanup Supabase**: Hapus semua referensi aktif Supabase dari kode (database.js, deep_migrate.js, env files). Sistem sepenuhnya berjalan di Neon PostgreSQL.
- **Infra**: Tambah `CREDENTIALS.local.md` (lokal, tidak di-commit) sebagai referensi terpusat untuk semua kredensial akses sistem.

## [v1.3.36-stable] - 2026-03-20

### Fixed

- **Release Notes Sync**: Sinkronisasi konten array `RELEASES` di `Dashboard.jsx` agar benar-benar sesuai dengan entri dari `CHANGELOG.md` terbaru (mulai dari v1.3.29 hingga v1.3.35).
- **Duplicate Document ID Error**: Mengubah error database mentah (kode 23505 constraint unique) saat user memasukkan Nomor SP atau Nota yang sudah ada di mode Manual, menjadi pesan error inline di form pembuatan dokumen.

## [v1.3.35-stable] - 2026-03-20

- **Counter Auto Desync**: Menambahkan logika di backend (`purchaseOrders.js` dan `sales.js`) untuk memverifikasi nomor dokumen saat `mode=Manual`. Jika digit ID dokumen manual lebih besar dari nilai _counter_ auto saat ini, nilai _last_number_ di tabel `document_counters` otomatis diperbarui untuk mencegah collision pada nomor berikutnya.

## [v1.3.34-stable] - 2026-03-20

### Fixed

- **Duplicate Key Error Items**: Me-reset _sequence_ ID pada tabel `purchase_order_items`, `sales_items`, dan `invoice_items` di database karena adanya ketidaksinkronan antara nilai `MAX(id)` dan `last_value` sequence (terutama pada tabel `invoice_items`). Hal ini memperbaiki error "duplicate key value violates unique constraint" saat menyimpan data dengan banyak produk.

## [v1.3.33-stable] - 2026-03-20

### Fixed / UX Polish

- **Counter Increment Refetch**: Memastikan frontend memanggil `fetchCounters()` sesudah pembuatan SP (Purchase Order) maupun Nota Penjualan agar angka Auto UI sinkron dengan _database index_ yang di-increment otomatis oleh backend.
- **Split Number Field UX**: Merombak UI pembuatan SP dan Nota khusus mode Manual. Prefix nomor dokumen (`HSB-SP-` dan `HSB-NOTA-`) kini _readonly_ untuk menghindari kesalahan modifikasi _prefix string_. Hanya blok angka yang bisa disunting, dengan fitur _autofocus_ saat toggle Manual diklik.

## [v1.3.32-stable] - 2026-03-20

### Fixed

- **Duplicate Key Error SP**: Sinkronisasi nilai _counter_ `document_counters` untuk Surat Pesanan menjadi `75` untuk mencegah collision dengan nomor SP manual (`SP26030001`).
- **Document Counters UI**: Memindahkan toggle Lock/Unlock (Auto/Manual) penomoran SP dan Nota langsung ke dalam Modal Create masing-masing. Mode Manual tidak akan meng-increment counter di database, mode Auto akan otomatis di-handle backend.

## [v1.3.31-stable] - 2026-03-20

### UX Polish

- **Konsistensi Bahasa**: Mengubah semua istilah UI ke Bahasa Indonesia (Trash -> Sampah, Invoice -> Faktur, Edit -> Ubah, dsb.)
- **Konsistensi Tombol Create**: Menyamakan format tombol tambah data menjadi "+ Buat/Tambah [Item]"
- **Custom Delete Modal**: Mengganti `window.confirm` bawaan browser dengan custom modal `ConfirmModal` pada aksi hapus (Customer, SP, Nota, Faktur, Transaksi)
- **Breadcrumb Navigation**: Menambahkan komponen `<Breadcrumb />` di semua halaman navigasi utama

## [v1.3.30-stable] - 2026-03-20

### Fixed

- **UX — Mobile Content Full-Width**: Content area sekarang 100% width di mobile (centralized `marginLeft` di `App.js` ProtectedRoute wrapper, removed dari semua 11 komponen). Ditambahkan `isMobile` hook + responsive padding.
- **UX — Alert Count Sync**: Alert counter header sinkron dengan isi tab Alert. Backend query `expiring` batches sekarang exclude batches yang sudah expired (`>= CURRENT_DATE`).
- **UX — Release Modal Per-Login**: `sessionStorage` key `habil_release_seen_*` di-clear saat logout. Modal "Apa yang Baru" sekarang muncul untuk setiap login baru.
- **UX — Form Validation Nota**: Validasi inline menggantikan `window.alert()`. Red border + pesan error Bahasa Indonesia di field Customer. Tombol "Buat Nota" disabled + "Menyimpan..." saat proses simpan.
- **UX — Loading Flicker**: Skeleton loader di header stats (produk, customer, nota, SP counts) mencegah flash "0 records" saat data sedang di-fetch.

## [v1.3.29-stable] - 2026-03-20

### Fixed

- **Bug — Task Creation HTTP 500**: Menambahkan validasi input (judul wajib), null-safe parameter binding (`due_date || null`, `pic || null`), dan error logging detail di endpoint `POST /api/tasks`. Root cause asli: transient error dari cold start Vercel — task terbuat di DB tapi response timeout. Sekarang lebih robust.
- **Bug — HPP Auto-fill = 0 dari FEFO Batch**: FEFO endpoint (`GET /inventory/fefo-hna/:productId`) sekarang menggunakan fallback 3 tier: batch HNA → product master HNA → sell_price. Sebelumnya return `hna: 0.00` karena batch DIANERAL punya `hna=0` di `inventory_batches` dan fallback ke `product_master.hna` juga 0. Sekarang return `hna: 36100` (dari `sell_price`).

## [v1.3.28-stable] - 2026-03-16

### Changed

- **UI/UX — Mobile Sidebar**: Redesign ke pattern **Modal Navigation Drawer** yang lebih premium: lebar 80% (max 300px), scrim/backdrop gelap (0.5) + blur, rounded ending edge, shadow lebih dalam, animasi slide+fade 280ms.
- **UX — Drawer Behavior**: Klik backdrop/klik menu item auto-close, swipe kiri untuk tutup, focus trap + Escape untuk tutup, dan prevent body scroll saat drawer terbuka.

## [v1.3.27-stable] - 2026-03-15

### Fixed

- **Bug — Section "Kepada Yth" hilang total di PDF Nota**: Root cause: tabel PDF punya `startY` fixed `margin+30` sehingga menimpa blok customer. Tabel sekarang mulai setelah blok customer (`addressY + padding`). Nama customer selalu tampil; alamat/telepon tampil hanya jika ada di DB.

## [v1.3.26-stable] - 2026-03-15

### Fixed

- **Bug — Alamat & telepon customer tidak muncul di PDF Nota**: API GET /api/sales sekarang JOIN customers untuk customer_phone; kolom customer_phone ditambah di sales_orders. Form Nota punya field Telepon, auto-fill dari customer terpilih. generateNotaPDF render address/phone hanya bila ada data.

## [v1.3.25-stable] - 2026-03-15

### Fixed

- **Bug — Alamat & telepon CV Habil tampil "-" di PDF Nota**: Normalisasi field mapping (shop_name→company_name, footer→footer_text). Hanya render baris alamat/telepon bila ada data; kosong di DB = baris tidak muncul. Refetch print_settings saat buka modal cetak dan sebelum generate PDF.

## [v1.3.24-stable] - 2026-03-15

### Fixed

- **Bug — Data Pengaturan (print_settings) hilang setelah refresh**: GET endpoint sekarang menormalisasi `setting_value` (parse JSON jika string dari DB/driver). BULK update memastikan nilai di-`JSON.stringify` sebelum INSERT. Data Pengaturan kini persisten setelah refresh, login ulang, atau buka dari device lain.

## [v1.3.23-stable] - 2026-03-15

### Fixed

- **Bug #1 — Header PDF SP**: Tampilkan `settings.address` dan `settings.phone` di bawah nama perusahaan, menggunakan `-` saat kosong.
- **Bug #2 — Audit log Invoice**: Render per-field diff `field: lama → baru` dengan visual `lama` merah strikethrough, `baru` hijau bold; fallback aman jika `snapshot` null/undefined.

## [v1.3.22-stable] - 2026-03-15

### Fixed

- **Bug #1 — Login Version Text**: Perbaiki kontras teks versi di halaman Login dari `text-white/40` menjadi `text-gray-700` agar terbaca jelas tanpa di-highlight.
- **Bug #2 — Release Modal Session**: Modal "Apa yang Baru" kini muncul otomatis setiap login baru menggunakan sessionStorage berbasis versi terbaru. Gunakan `habil_release_seen_v${version}` key untuk memastikan modal muncul ketika ada versi upgrade.

### Added

- **PROTOKOL A — Auto-Versioning**: Dokumentasi yang wajib dicek sebelum commit — include grep-command untuk memastikan versi file sinkron di seluruh frontend.
- **PROTOKOL B — Token Efficiency**: SOP untuk efisiensi token, baca file per range 100 baris, jangan dump seluruh file, dan progress ringkas.

## [v1.3.21-stable] - 2026-03-15

### Added

- **Fitur #1 — HNA/HPP per Batch**: Tambahkan field HNA/HPP di form Stok Masuk. Nilai default diambil dari master produk, bisa diubah manual per batch. Saat pilih produk di Nota Penjualan, HPP auto-fill dari batch FEFO (expired date paling dekat).
  - Kolom `hna` di tabel `inventory_batches` untuk menyimpan HPP per batch
  - Field HNA di form Stok Masuk dengan auto-fill dari product master
  - Endpoint `/inventory/fefo-hna/:productId` untuk get HPP dari batch FEFO
  - Auto-fill HPP di Nota Penjualan saat produk dipilih

- **Fitur #2 — Standarisasi Dropdown ke MasterSelect**: Refactoring semua dropdown master data ke komponen `MasterSelect` yang sama:
  - Dropdown Produk di Stok Masuk (InventoryDashboard): search + edit + hapus + tambah baru
  - Dropdown Distributor di Surat Pesanan (PurchaseOrderList): search + edit + hapus + tambah baru
  - Dropdown Customer di Nota Penjualan (SalesOrderList): sudah menggunakan MasterSelect sejak v1.3.20
  - Semua edit dan hapus dari dropdown langsung update database
  - Konsisten menggunakan 1 shared component MasterSelect

### Changed

- **Database**: Auto-migration menambah kolom `hna` ke `inventory_batches`.
- **API**: Updated `/inventory/stock-in`, Purchase Order receive, dan Invoice create untuk handle HNA per batch.

## [v1.3.20-stable] - 2026-03-15

### Fixed

- **Bug #1 — Header PDF**: Tampilkan alamat & nomor telepon CV Habil di bawah nama perusahaan di header kiri PDF Nota Penjualan. Data diambil dari tabel `print_settings`. Jika kosong, tampilkan placeholder "-".
- **Bug #2 — Label HPP**: Tambahkan label kolom "HPP" yang jelas di form Edit Nota. Perbarui placeholder dari "HPP" menjadi "0" untuk konsistensi dengan field lain.

### Added

- **Fitur #3 — Standarisasi Dropdown Customer**: Refactoring dropdown Customer di form Nota Penjualan menggunakan komponen `MasterSelect` (sama seperti dropdown Produk). Fitur baru:
  - 🔍 Search real-time dengan keyword filtering
  - ✏️ Edit customer inline
  - 🗑️ Delete customer langsung dari dropdown
  - ➕ Tombol "+ Tambah Baru" untuk menambah customer tanpa meninggalkan form
  - Semua perubahan langsung update database via API

## [v1.3.19-stable] - 2026-03-14

### Perubahan

- **Fitur**: Tempat Sampah (Trash) untuk Task Management.
- **Backend**: API `/trash`, `/restore`, dan `/permanent` delete untuk tasks.
- **UI/UX**: Modal interaktif Tempat Sampah di papan Kanban.
- **API**: Centralized `tasksAPI` di layanan frontend.

## [v1.3.18-stable] — 2026-03-14

### Fixed

- **Settings Save Bug**: Perbaikan error "Gagal menyimpan pengaturan" dengan implementasi bulk update API dan sinkronisasi state frontend-backend.

## [v1.3.17-stable] — 2026-03-14

### Added

- **Revenue & Profit Tracking**: Tracking status pembayaran (Paid/Unpaid) pada Nota Penjualan.
- **HPP CRUD**: Input HPP kustom per item di Nota Penjualan (HPP default dari Master Produk).
- **Laba Kotor**: Card statistik baru di Dashboard untuk memantau akumulasi laba kotor dari nota lunas bulan ini.
- **Auto-fill HPP**: Otomatis menarik harga HPP (hna) saat memilih produk di form nota.

### Changed

- **Dashboard Stats**: Reorganisasi card statistik untuk menyertakan Laba Kotor.
- **Sales Order API**: Kalkulasi `gross_profit` dipindahkan ke sisi server untuk integritas data.

## [v1.3.16-stable] — 2026-03-14

### Added

- **Mobile Responsive Sidebar**: Hamburger menu untuk layar kecil dengan overlay slide-in.
- **Prompt 2 — UI/UX Standardization**:
  - **PDF Nota**: Customer address now shown below customer name in Nota Penjualan PDF.
  - **PDF SP**: Distributor address now shown in "Kepada Yth." block of Surat Pesanan PDF.
  - **Pengaturan**: Settings page restored with live split-panel document preview (real-time).
  - **Mobile Sidebar**: Hamburger menu + slide-in sidebar with backdrop overlay for screens <768px.

## [v1.3.15-stable] - 2026-03-14

### Fixed

- **Bug #1 — PDF Print Error**: Added null-safety guards (`String(val || '')`) to all `jsPDF.text()` calls in `generateNotaPDF.js` and `generateSPPDF.js`. Prevents "Invalid arguments passed to jsPDF.text" crash on A5/A6 format.
- **Bug #2 — Blank Release Notes Modal**: Expanded `typeConfig` in `Dashboard.jsx` to include `feat`, `ui`, `docs`, `changed`, `stability` types. Added safe fallback so unknown types no longer crash the modal renderer.
- **Bug #3 — Drag-to-Delete Kanban**: Added `PATCH /api/tasks/:id/soft-delete` backend endpoint. Frontend now calls soft-delete (sets `is_deleted = TRUE`) instead of non-existent DELETE route. Tasks properly disappear from board without data loss.

## [v1.3.14-stable] - 2026-03-14

### Fixed

- **Bug Reports Restoration**: Standardized `bug_reports` schema in Neon.tech by renaming `created_at` to `reported_at` and adding missing columns (`steps`, `contact`, `user_agent`). Data parity is now fully restored in the UI.
- **UI Consistency**: Updated version labels across Dashboard, Login, and Sidebar to `v1.3.14-stable`.

## [v1.3.13-stable] - 2026-03-14

### Fixed

- **Build Failure Hotfix**: Removed unused variables and imports in `PrintSettings.jsx` that were blocking Vercel deployment (CI=true).

## [v1.3.12-stable] - 2026-03-14

### Added

- **Final Parity Audit**: Confirmed 100% data integrity across all migrated tables from Supabase to Neon.tech.
- **System Shutdown**: Finalized deployment and merged to main.

## [v1.3.11-stable] - 2026-03-14

### Added

- **Full Database Parity**: Successfully migrated all operational tables from Supabase to Neon.tech.
- **Premium Skeleton Loading**: Implemented across Bugs, Customers, Ledger, Kanban, and Print Settings.
- **Deep Migration Engine**: New robust script for cross-platform data synchronization.

### Fixed

- **Parsing Errors**: Resolved syntax and import issues in `BugReports.jsx` and `PrintSettings.jsx`.
- **Data Gap**: Fixed missing records in `employees`, `products`, and `custom_orders`.

### Changed

- **UX Refinement**: Replaced all legacy loading indicators with visual placeholders.

## [v1.3.11-stable] - 2026-03-14

### Fixed

- **Deep Data Migration**: Selesai memigrasikan data tabel `invoices`, `invoice_items`, `purchase_orders`, `purchase_order_items`, dan `bug_reports` dengan data parity 100%.
- **Database Schema**: Sinkronisasi kolom `disc_cod_per_item` dan `hna_after_cod` pada tabel `invoice_items` di Neon.

### Changed

- **Versioning**: Global bump ke v1.3.11-stable untuk menandai selesainya migrasi infrastruktur penuh.

## [1.3.10-stable] - 2026-03-14

### Changed

- **Session Shutdown**: Final audit versi global dan sin*Terakhir diupdate berdasarkan prosedur Auto-Versioning v1.3.13-stable*
- **Primary Database**: Neon.tech (PostgreSQL 17)
- **Status**: Stable & Migrated
- **Documentation**: Update [SUPERAPP_BRAIN.md](SUPERAPP_BRAIN.md) dan [FEEDBACK_LOG.md](FEEDBACK_LOG.md) dengan recap migrasi database.

## [1.3.9-stable] - 2026-03-14

### Fixed

- **Database Migration**: Full data migration completion from Supabase to Neon.tech. All tables (Users, Invoices, Products, etc.) are now successfully transferred.
- **Data Consistency**: Resolved schema mismatches between old Supabase data and new Neon table structures.

### Changed

- **Infrastructure**: Officially switched to Neon.tech serverless PostgreSQL as the primary database for improved performance.

## [1.3.8-stable] - 2026-03-14

### Changed

- **Infrastructure**: Migrasi database utama dari Supabase ke Neon.tech untuk performa yang lebih tinggi.
- **Backend**: Update konfigurasi database untuk mendukung koneksi Neon serverless.

## [1.3.7-stable] - 2026-03-14

### Changed

- **SOP Maintenance**: Evaluasi insiden missing DB schema di FEEDBACK_LOG dan penutupan log.

## [1.3.6-stable] - 2026-03-14

### Fixed

- **Database**: Migrasi skema `pic` pada tabel `tasks` untuk mencegah error 500 saat Simpan Tugas.
- **Stability**: Inisialisasi ulang seluruh skema Kanban pada database cloud.

## [1.3.5-stable] - 2026-03-14

### Fixed

- **Kanban Functionality**: Memperbaiki tombol "Simpan Tugas" yang tidak responsif pada modal pembuatan dan pengeditan tugas.
- **Kanban UI Consistency**: Menambahkan opsi prioritas "High" yang sebelumnya hilang pada modal pembuatan tugas.
- **State Integrity**: Sinkronisasi pembersihan state PIC dan form setelah data berhasil disimpan ke database.

## [1.3.4-standard] - 2026-03-14

### Changed

- **Session Shutdown Audit**: Finalisasi audit versi global, sinkronisasi label sistem ke v1.3.4-standard, dan pembaharuan log insiden infrastruktur.

## [1.3.3-standard] - 2026-03-14

### Added

- **Kanban PIC Assignment**: Menambahkan field Penanggung Jawab (PIC) pada modul Manajemen Tugas menggunakan `react-select`.

### Fixed

- **Database Connection Optimization**: Konsolidasi seluruh rute API ke _shared connection pool_ untuk mencegah error "MaxClientsInSessionMode".
- **Kanban Functional Fixes**: Perbaikan tombol "Simpan Tugas" yang tidak responsif dan sinkronisasi modal detail.

### Changed

- **Unified Navigation**: Mengubah label sidebar "Pengaturan Cetak" menjadi "Pengaturan" untuk cakupan fungsi yang lebih luas.
- **Global Version Sync**: Pembersihan total label versi lama (`v1.2.6`) di Dashboard dan sinkronisasi ke format v1.3.3-standard.

## [1.3.2-standard] - 2026-03-14

### Changed

- **Final Shutdown Audit**: Sinkronisasi log insiden, pembersihan dokumentasi, dan audit versi global untuk penutupan sesi yang stabil.

## [1.3.1-standard] - 2026-03-14

### Fixed

- **Invoice Filter Synchronization**: Menyatukan state filter bulan antara panel Rekap dan tabel utama untuk mencegah data yang tidak konsisten saat melakukan audit distributor.

## [1.3.0-standard] - 2026-03-14

### Added

- **Invoice Metadata Transparency**: Sekarang setiap faktur menampilkan informasi waktu input asli (timestamp database) untuk audit operasional yang lebih baik.
- **Robust HPP Engine**: Perbaikan bug HPP "0" melalui logika fallback yang lebih cerdas dan skrip migrasi data otomatis untuk record lama.

## [1.2.9-standard] - 2026-03-14

### Fixed

- **Vercel Build Stability**: Perbaikan lint error (unused variables) di `TasksKanban.jsx` yang menyebabkan build gagal saat deployment ke production.

## [1.2.8-standard] - 2026-03-14

### Changed

- **Formal Session Shutdown**: Finalisasi audit versi global dan sinkronisasi seluruh komponen UI ke state v1.2.8-standard.
- **Auto-Versioning Finalization**: Memastikan konsistensi label versi di Login, Dashboard, dan Walkthrough sebelum penutupan sesi.

## [1.2.7-standard] - 2026-03-14

### Added

- **Advanced Kanban Features**: Implementasi modal **Detail Tugas**, fitur **History Log** per tugas, dan area **Trash (Soft-Delete)**.
- **Improved Task UX**: Scroll internal di setiap kolom Kanban (max 3 kartu terlihat) untuk menjaga kerapian Dashboard.

### Changed

- **Dashboard Priority Layout**: Memindahkan modul **Manajemen Tugas** ke posisi paling atas Dashboard sebagai prioritas utama.
- **Popup Logic Optimization**: "Release Notes" sekarang hanya muncul sekali per sesi (session-based) melalui `sessionStorage`.
- **UI Refinement**: Compact "Akses Cepat" dan pengurangan label versi redundan.
- **Global Audit**: Penyelarasan versi v1.2.7-standard di seluruh sistem.

## [1.2.6-standard] - 2026-03-13

### Changed

- **Kanban Board Integration**: Penyatuan modul tugas langsung ke dalam Dashboard utama.
- **UI Refresh**: Catatan Developer dipindah ke popup dan pembersihan sidebar dari link `/tasks`.

## [1.2.5-hotfix-2] - 2026-03-13

### Changed

- **Global Version Synchronization**: Penyelarasan seluruh label versi menjadi v1.2.5-hotfix-2 di seluruh komponen UI (Login, Dashboard, Footer) dan dokumentasi master.
- **Consistency Fix**: Memastikan riwayat changelog di dashboard sinkron dengan dokumentasi fisik.

## [1.2.4] - 2026-03-13

### Changed

- **Session Shutdown**: Menutup sesi pengembangan v1.2.x dengan auditing menyeluruh.
- **Auto-Versioning Finalization**: Sinkronisasi global versi v1.2.5-hotfix-2 di seluruh komponen UI (Login, Dashboard) dan file dokumentasi master.

## [1.2.3] - 2026-03-13

### Changed

- **Documentation Consolidation**: Meluncurkan `SUPERAPP_BRAIN.md` sebagai file master tunggal yang menggabungkan README, Master Framework, dan Roadmap.
- **Dynamic Versioning SOP**: Menstandarisasi referensi versi secara dinamis ke CHANGELOG.md.
- **Auto-Versioning Protocol**: Menetapkan prosedur wajib kenaikan versi (SemVer) dan audit versi global setiap shutdown sesi.

## [1.2.2] - 2026-03-13

### Fixed

- **Database Schema**: Memperbaiki error `relation document_counters does not exist` di Supabase Production Singapore.
- **Counters Sync**: Melakukan inisialisasi data counter awal sesuai standar spreadsheet: SP (#63), Nota (#235), TT (#235).
- **Migration Script**: Menambahkan runner script `run_production_migration.js` untuk pemeliharaan database di masa depan.

## [1.2.1] - 2026-03-13

### Fixed

- **Lint & Build Fix**: Memperbaiki fungsi `closeReleaseModal` yang tidak terdefinisi di `Dashboard.jsx`, yang sebelumnya mencegah build produksi di Vercel.

### Added

- **Auto-Release Popup**: Menambahkan modal "APA YANG BARU?" yang merangkum fitur v1.1.9 & v1.2.0. Modal ini dikonfigurasi untuk tampil setiap kali user login ke dashboard.

### Optimized

- **Pre-Deployment Audit**: Memastikan konsistensi routing koneksi API menuju domain Vercel/Supabase Production dan menyesuaikan setup CORS.
- **Merge & Deployment**: Branch `dev` resmi digabungkan ke `main` dan deploy otomatis ke Vercel production server.

## [1.2.0] - 2026-03-13

### Added

- **SP Module Mastery**: Enhanced `distributors` table with `short_code`, `salesman_name`, and `salesman_phone`. Added a Many-to-Many pivot table `product_distributors`.
- **Master Distributor UI**: Added an inline edit modal inside the Purchase Orders form to update salesman details directly.
- **SP Editor Enhancements**: Added a PIC Dropdown for "Harun Al Rasyid" and "Fivin Soehaeni". Salesman contacts are dynamically displayed based on the selected Distributor.
- **A6 Print Layout for SP**: Developed a custom "Blue Area" PDF generation module (`generateSPPDF.js`) specifically sized for A6 format, featuring a centered header, tabular item list, and designated stamp/signature footer.

## [1.1.9] - 2026-03-13

### Changed

- **Branding & Identity**: Updated app-wide text references from "CV Habil Business System" to **"HABIL SUPERAPP"**. Implemented dynamic tab titles and replaced the favicon.

### Added

- **Document Counters Engine**: Introduced `document_counters` database table for SP, Nota, and TT to deprecate spreadsheet-based numbering.
- **Migration Protocol UI**: Added a System Controls section in Print Settings to Lock/Unlock automated document numbering, allowing manual input during the transition phase.

## [1.1.8] - 2026-03-13

### Optimized

- **Documentation Consolidation**: Menyatukan seluruh riwayat teknis dari `walkthrough.md` ke dalam `CHANGELOG.md` sebagai _Single Source of Truth_.
- **Database Performance**: Menambahkan index pada `product_master(name)` untuk mempercepat pencarian produk.
- **Security**: Mengamankan log API frontend agar tidak membocorkan URL produksi di konsol browser.

### Fixed

- **Startup Automation**: Integrasi `check-db.js` ke dalam `npm run dev` agar verifikasi database berjalan setiap startup.

## [1.1.7] - 2026-03-13

### Optimized

- **AI Efficiency Rules**: Mengadopsi protokol koding baru (Port 6543, Dynamic API URL, Dev Branch isolation).
- **Dynamic API Endpoint**: Frontend sekarang otomatis mendeteksi apakah berjalan di `localhost` (port 5002) atau production tanpa perlu ganti file `.env` manual.
- **Improved Connection SOP**: Mengutamakan Port 6543 untuk Supabase guna menghindari limitasi IPv4 DNS.

## [1.1.6] - 2026-03-12

### Added

- **Local Data Sync Utility**: Menambahkan `backend/scripts/sync-to-local.sh` untuk melakukan kloning data dari Supabase ke environment lokal MacBook.
- **Auto-Restore from Backup**: Melakukan restorasi data otomatis dari `cloud_migration_backup.sql` untuk memastikan login (`admin` / `<password-lihat-CREDENTIALS.local.md>`) dan data dashboard (37+ produk) langsung aktif di lokal.

## [1.1.5] - 2026-03-12

### Added

- **Cloud Database Bridge**: Memungkinkan environment lokal untuk terhubung langsung ke database Supabase via `DATABASE_URL`.
- **Database Diagnostic Script**: Menambahkan `backend/scripts/check-db.js` untuk memverifikasi koneksi database (Lokal vs Cloud) secara instan.

### Changed

- **Improved DB Logging**: Backend sekarang memberikan log yang jelas saat mencoba connect ke Lokal atau Cloud, dengan tips perbaikan jika koneksi gagal.

## [1.1.4] - 2026-03-12

### Added

- **Testing & QA (Skeleton Loading)**: Implementasi unit testing untuk komponen `Skeleton.jsx` dan integration testing untuk `Dashboard` serta `SalesOrderList`.
- **Test Infrastructure**: Menambahkan `setupTests.js` dengan polyfills untuk JSDOM (`TextEncoder`, `TextDecoder`) agar mendukung library eksternal dalam testing.

### Fixed

- **Dashboard Imports**: Memperbaiki missing React imports di `Dashboard.jsx` yang menyebabkan kegagalan rendering di environment testing.

## [1.1.3] - 2026-03-12

### Added

- **Skeleton Loading**: Implementasi visual skeleton loading di seluruh modul utama (Dashboard, Sales, Inventory, Invoices, Purchase Orders, dan Online Store) untuk meningkatkan UX saat pengambilan data.
- **Reusable Skeleton Component**: Komponen `Skeleton.jsx` baru yang fleksibel untuk berbagai bentuk dan ukuran placeholder.

## [1.1.2] - 2026-03-12

### Added

- **Dashboard Notes**: Menambahkan modul "Catatan Developer" di dashboard untuk memfasilitasi feedback dan laporan bug dari user.
- **Region Migration**: Selesai memindahkan infrastruktur (Vercel & Supabase) ke region **Singapore** untuk akses data instan.

### Changed

- **Version Sync**: Standarisasi versi v1.1.2 di halaman Login, Dashboard, dan Changelog untuk konsistensi sistem.

## [1.1.1] - 2026-03-12

### Added

- **Sales Order Filters**: Added Month and Year intuitive select filters on the `SalesOrderList` page.
- **Payment Method Integration**: Added `QRIS`, `Transfer`, and `Tunai` payment options. Integrated the persistence of these options directly to the database via `payment_method` and `payment_details`.
- **UI/UX Sales Revamp**: Implemented a modern table design for Sales Orders, including dynamic "Draft/Final" and "Metode Pembayaran" badges.

### Fixed

- **PDF Generation Layout**: Forced A5 and A6 paper sizes to render in _Landscape_ across 'Nota Penjualan' and 'Tanda Terima' types. Recalculated coordinates to prevent text overlapping in the header.
- **Save/Update Error 500**: Fixed database schema mismatch on `dashboard_dev` preventing successful saving of the new payment method features.
- **Month Filter Bug**: Fixed an issue where selecting "Semua Bulan" dynamically returned an empty array on the frontend UI.

## [1.1.0] - 2026-03-12

### Added

- **Dynamic Dashboard Stats API**: Implemented `/api/dashboard/stats` to fetch real-time analytics from the database instead of using mocked UI values.
- **Master Data Seeding**: Successfully migrated 76 rows of core data from legacy Excel sheets (`SEED_MIGRATION_HABIL.sql`) encompassing Distributors, Customes, and Product Masters.

## [1.0.1] - 2026-03-12

### Added

- **Dashboard UI Overhaul**: New modern layout with quick stats cards ("Akses Cepat").
- **Release History Modal**: Interactive popup showing changelog and roadmap history.
- **Cache Busting**: Version subtext updated to `v1.0.1` to force browser cache refresh of environment variables.

### Fixed

- **Database Connectivity**: Resolved "Login Failed" timeout issue by aligning frontend API ports with backend `dev` branch ports (5001 -> 5002).
- **React Environment Stubbornness**: Explicitly hardcoded fallback port in `api.js` to prevent stale caching of old server ports.

### Changed

- **Security Enhancements**: Removed 1-click "Direktur" and "Admin" demo login buttons from production/release UI.
- **Session Timeout**: JWT expiration shortened to `15m` for better session security and data collision prevention.

---

## [1.0.0] - 2026-03-12

### Added

- **Inventory Module**: Full FEFO (First Expired First Out) logic, stock opname, and low-stock alerts.
- **Purchase Order (SP)**: CRUD for purchase orders with automated PO numbers and inventory receive integration.
- **Online Store Integration**: CSV importers for Shopee and TikTok orders with profit calculation.
- **General Ledger (Buku Besar)**: Financial journaling with debit/credit and monthly category summaries.
- **Universal Search**: Sidebar search across modules.

---

## [0.6.3] - 2026-03-11

- ESLint fixes, code decluttering, and DB branch isolation.
