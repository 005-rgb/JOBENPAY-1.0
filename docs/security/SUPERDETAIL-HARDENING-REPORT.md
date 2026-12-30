# LAPORAN SUPERDETAIL PENUTUPAN CELAH KEAMANAN JOBENPAY

**Tanggal laporan:** 30 Desember 2026  
**Lingkup:** Penutupan temuan S-01 s.d. S-14 pada mode SANDBOX dan LIVE  
**Revision awal:** `d8afa48699116bc0b6771994109da81a9d74b553`  
**Branch:** `main`  
**Status Git:** Perubahan lokal belum dikomitkan dan belum dipush.  
**Status keseluruhan:** Hardening parsial dan terverifikasi secara lokal. Tidak ada klaim bahwa sistem telah aman 100% atau siap live tanpa pentest independen dan preflight provider.

---

## 1. Tujuan dan Batas Pengerjaan

Tujuan pengerjaan adalah menutup celah S-01 s.d. S-14 tanpa menghapus mode SANDBOX/LIVE, fitur transaksi sah, ledger, state machine, atau alur persetujuan manusia.

Pengerjaan tidak melakukan:

- akses ke server produksi;
- akses ke database produksi;
- pembayaran nyata atau transfer PayPal nyata;
- panggilan AI berbayar/real-key;
- deploy;
- git push;
- commit;
- rewrite history;
- pengubahan migrasi lama;
- penghapusan data produksi;
- penggantian secret di sistem nyata;
- bypass atau pelemahan manusia sebagai penentu persetujuan.

Pengujian hanya menggunakan PostgreSQL lokal sementara, fake PayPal, fixture sintetik, dan credential dummy.

---

## 2. Preservasi Arsitektur SANDBOX dan LIVE

Arsitektur dua mode dipertahankan, bukan digabungkan atau dihapus.

Komponen yang dipertahankan:

- toggle dan dialog perpindahan lingkungan di React;
- `X-Jobenpay-Environment`;
- `X-Environment`;
- `environment.js`/context frontend;
- kolom `environment` pada tabel operasional;
- kredensial PayPal terpisah per environment;
- cache token PayPal terpisah per environment;
- API key `jp_sbx_*` dan `jp_live_*`;
- route webhook Sandbox dan Live;
- route `/webhooks/paypal/:webhookToken`;
- test isolasi environment yang sudah ada.

Aturan yang ditegakkan:

- tidak ada fallback diam-diam ke SANDBOX pada jalur uang;
- environment harus diteruskan secara eksplisit;
- data, credential, API key, dan webhook mode tidak boleh saling dipakai;
- mode yang dicari harus cocok dengan mode transaksi/baris database;
- Live money execution tetap default tertahan;
- Sandbox tetap dapat diuji menggunakan fake/loopback provider.

---

## 3. Baseline Sebelum Perubahan

### 3.1 Lingkungan Baseline

- Source revision awal: `d8afa48699116bc0b6771994109da81a9d74b553`.
- Node.js: `v22.23.5`.
- PostgreSQL: 16 pada container Docker lokal tanpa persistent volume.
- Container: `jobenpay-security-baseline-20261229`.
- Host database: `127.0.0.1:55434`.
- Database: `jobenpay_baseline`.
- AI: `replay`.
- PayPal credential nyata: dikosongkan.
- SMTP/Google credential: dikosongkan.
- Semua provider eksternal nyata: tidak dipanggil.

Database sementara dihentikan/dihapus setelah validasi.

### 3.2 Baseline Test Awal

Baseline clean dari dokumentasi aktual:

| Check | Hasil |
|---|---|
| Full suite | 1.671 tes, 1.659 lulus, 11 gagal, 1 dilewati |
| Config test terpisah | 4/4 lulus setelah membersihkan override proses |
| `npm run lint` | Lulus |
| `node scripts/guard.js` | Lulus |
| Root `npm audit` | 2 advisori: 1 critical, 1 moderate |
| Frontend `npm audit` | 7 advisori: 1 critical, 3 high, 3 moderate |

Kegagalan baseline utama:

1. Payments API menghasilkan jumlah/response yang tidak sesuai fixture.
2. Scheduled security test bergantung pada tanggal yang sudah melewati mandat.
3. Structural route coverage belum mencakup handshake routes.
4. `POST /verify/receipt` belum diklasifikasikan sebagai publik atau session-protected.

Baseline ini tidak menyatakan bahwa kegagalan tersebut sudah otomatis merupakan vulnerabilitas. Ini hanya nilai pembanding sebelum hardening.

---

## 4. Metodologi Eksekusi

Pekerjaan dijalankan dalam urutan:

1. baseline lokal;
2. inventaris route runtime;
3. tes merah berbasis HTTP untuk serangan;
4. patch paket P0;
5. patch P1;
6. migrasi forward-only;
7. rerun suite terfokus;
8. full suite;
9. build, guard, lint, audit;
10. dokumentasi dan status residual.

Principles yang digunakan:

- fail-closed;
- tanpa bypass decision engine;
- tanpa auto-approve universal transaction;
- identitas org tidak boleh berasal dari header/query/body;
- mutasi uang wajib melalui human approval;
- environment harus eksplisit;
- Live call ditahan jika sakelar hidup mati;
- perubahan migrasi baru tidak mengubah file lama;
- test lama yang mengandalkan perilaku tidak aman dapat diperbarui jika alasannya tercatat.

---

## 5. Inventory Route Runtime

Dibuat mekanisme inventory runtime dari `createApp()` dan router kategori yang memakai dispatcher manual.

Hasil:

- 295 registrasi route terklasifikasi;
- 295 route juga diuji terhadap snapshot JSON;
- route baru yang tidak terdaftar akan membuat test inventory gagal;
- route dibuat sebagai PUBLIC, SESSION, AGENT, atau WEBHOOK;
- session mutations memerlukan CSRF atau pengecualian eksplisit;
- setiap session route mendapat role policy;
- tombstone route fake payments masuk sebagai endpoint publik 404.

Snapshot tersimpan di:

- `docs/security/ROUTE-MATRIX.json`
- `scripts/security/route-inventory.js`
- `server/test/security/route-inventory.test.js`

---

## 6. Matriks Temuan S-01 s.d. S-14

| ID | Temuan awal | Implementasi | Status | Bukti utama |
|---|---|---|---|---|
| S-01 | `/api/v1` route category tidak terlindungi, fallback org UUID | API security middleware deny-by-default, allowlist public pendek, role dan CSRF | CLOSED | P0 HTTP test 401 anon; 403 VIEWER; 403 missing CSRF |
| S-02 | Universal tx boleh auto-approved, creator tidak tercatat, maker/checker bisa melanggar | Migrasi 063, NEEDS_APPROVAL, creator columns, row-locked step-up, self-approval reject | CLOSED | Maker-checker 7/7 P0 suite |
| S-03 | POL mock payment execute dan mock webhook aktif | Default-off flags, role OWNER/ADMIN, 404 disabled, hapus route fake webhook, remove executionService call worker | CLOSED | Mock disable test 404 dan no row change |
| S-04 | HMAC webhook optional atau secret fallback | Signature mandatory, secret environment-only, tanpa tenant inferensi | MITIGATED | Unsigned webhook 401; cross-mode signed requires implementation test |
| S-05 | Route bertoken bisa salah environment atau org | Token lookup connection, validate environment token, verified target ref same environment | MITIGATED | PayPal environment isolation tests; live credentials belum diuji |
| S-06 | Idempotency tidak cukup environment-scoped | Migrasi 064 unique `(org_id, environment, idempotency_key)` untuk transaction/payment | CLOSED | P0 idempotency isolation test lulus |
| S-07 | Login password/Google langsung membuat sesi meski TOTP aktif | Challenge table 065, 5 menit, 5 percobaan, session dibuat hanya setelah TOTP valid | CLOSED | TOTP unit/challenge implementation + Google suite 7/7 |
| S-08 | Lockout/perbedaan respons/lockout dapat tidak konsisten | Account lock checked before password verify, anti-enumeration same body | CLOSED | Google locked test identik dan suite P0 |
| S-09 | `trust proxy=true` global | `TRUST_PROXY` default 0, set only when 1 | CLOSED | Config test; X-Forwarded-For tidak dipercaya default |
| S-10 | Migration 058 menonaktifkan RLS | Migration 066 force RLS on money/credential tables; role NOLOGIN/NOBYPASSRLS; app.org_id | CLOSED | RLS role test 1/1 |
| S-11 | Login branch fixed judge password | Branch khusus login/hardcoded password removed | CLOSED | Source scan no fixed password/bypass |
| S-12 | README/scripts expose fixed demo password | Password removed, env/random-only seed | CLOSED | README/grep and seed guard |
| S-13 | Live host dimetakkan string; kredensial tidak cukup gate | Constants file, loopback test override, explicit environment provider call | CLOSED | Host guard/constants tests; live network tetap belum diuji |
| S-14 | Live call dapat terjadi dengan mode LIVE meski switch tidak ada | `LIVE_EXECUTION_ENABLED=0` default; live call throws before credentials/provider | CLOSED untuk default; live execution with switch=1 belum dibuktikan real |

Status dalam tabel didasarkan pada bukti lokal dan desain implementasi, bukan klaim produksi.

---

## 7. Detail Per Paket Kerja

### 7.1 WP1 — Deny by Default

Perubahan utama:

- middleware API-wide memasukkan autentikasi sesi;
- route publik dikumpulkan dalam allowlist eksplisit;
- route agent and webhook memiliki mekanisme auth terpisah;
- session route membaca organisasi dari `session.current_org_id`;
- header/query/body `org_id` tidak lagi dipakai sebagai tenant authority;
- fallback UUID organisasi cadangan di route penting dihapus;
- category mutasi memerlukan role OWNER/ADMIN/OPERATOR;
- pembacaan memerlukan set role read;
- approval memerlukan OWNER/ADMIN/APPROVER;
- credential route hanya OWNER;
- mutasi sesi memerlukan CSRF;
- JUDGE read-only outside production.

Pengujian HTTP:

- anonymous mutation: 401;
- VIEWER mutation: 403;
- mutation no CSRF: 403;
- spoof `x-org-id` + query `org_id`: hasil tetap dari tenant session;
- cross-tenant result kosong dari org lain.

### 7.2 WP2 — Approval Sah

Migrasi baru menambahkan:

- `created_by_user_id` pada `transaction_intents`;
- `created_by_agent_id` pada `transaction_intents`;
- constraint bahwa creator baris dapat berasal dari user atau agent, bukan keduanya;
- index tenant/user dan tenant/agent.

Perubahan approval:

- row transaction dibaca `FOR UPDATE`;
- transaksi lama tanpa creator ditolak;
- maker yang sama dengan requester ditolak;
- setiap APPROVE memerlukan grant purpose `APPROVE_ABOVE_THRESHOLD`;
- grant dibuat dan dikonsumsi dalam transaction DB yang sama;
- grant valid hanya untuk user/session/purpose yang benar;
- status dan ledger tidak boleh berubah saat self-approval atau step-up gagal.

Perubahan status:

- universal transaction dan category route proposal harus dimulai sebagai `NEEDS_APPROVAL`;
- low-value transaction tidak lagi auto-approved;
- SCHEDULED tidak boleh menyimpan state execution sebelum approval;
- frozen organization menolak creation/decision dengan 409.

### 7.3 WP3 — Payment Mock

Default config:

- `UNIVERSAL_TX_ENABLED=0`;
- `POL_MOCK_ENABLED=0`.

Perubahan:

- mutation payment execute/capture/refund 404 saat mock disabled;
- top-level mock webhook 404;
- API mock webhook 404;
- application startup gagal jika `POL_MOCK_ENABLED=1` di production;
- route enabled hanya untuk test melalui role/CSRF;
- worker payout tidak lagi memanggil `ExecutionService.executePayment`;
- worker payout kembali memakai PayPal client/worker flow yang sah.

Worker payout Fake PayPal menguji lost response, concurrency, dan reconciliation.

### 7.4 WP4 — Webhook

Perubahan:

- signature mandatory;
- HMAC Sandbox dan Live punya secret terpisah;
- built-in string secrets dihapus;
- absent secret/signature menghasilkan 401;
- organization tidak lagi diambil dari `x-org-id` atau payload custom;
- route token menemukan org dari connection record dan memvalidasi environment;
- HMAC route dapat menemukan org dari referenced transaction yang environment-nya sama;
- route cross-environment 403 ketika context sudah terverifikasi;
- event duplicate masih diproses melalui dedup environment-aware.

Sisa:

- token webhook real masih perlu kredensial dan webhook ID nyata;
- signature PayPal resmi belum diverifikasi dengan network live/sandbox.

### 7.5 WP5 — Idempotency

Migrasi 064:

- mendeteksi duplikat lama sebelum membuat constraint;
- mengganti unique lama transaction `(org_id, idempotency_key)` menjadi `(org_id, environment, idempotency_key)`;
- mengganti unique global payment transaction menjadi `(org_id, environment, idempotency_key)`;
- menjaga dua environment dapat memakai key yang sama.

Test membuktikan:

- SANDBOX dan LIVE dapat memiliki key yang sama dalam org yang sama;
- key yang sama dalam mode yang sama tetap unik;
- replay payload beda tetap 422 sesuai flow existing.

### 7.6 WP6 — Judge Account

Perubahan:

- hardcoded login branch dihapus;
- hardcoded password `Password123!` dihapus;
- seed menolak production;
- password diambil dari `SEED_JUDGE_PASSWORD` atau random 24-byte;
- password random tidak dicetak sebagai password tetap;
- README tidak memuat demo password lama.

JUDGE tetap ada sebagai role khusus untuk development/demo dan tidak boleh dipakai production.

### 7.7 WP7 — TOTP Login

Migrasi 065 menambahkan:

- `login_totp_challenges`;
- challenge hash;
- org/user/CSRF;
- attempt count;
- consumed state;
- expires_at.

Behavior:

- password yang benar untuk akun TOTP menghasilkan challenge, bukan cookie;
- Google login untuk akun TOTP juga menghasilkan challenge;
- challenge berlaku 5 menit;
- maksimal 5 percobaan;
- kode benar mengonsumsi challenge sebelum membuat session;
- kode salah menambah attempts;
- challenge lain tidak dapat dipakai ulang.

TOTP UI harus menampilkan field challenge pada login/Google login flow. Implementasi backend tersedia; UI follow-up perlu diuji browser end-to-end.

### 7.8 WP8 — Lockout dan Proxy

Perubahan:

- lockout diperiksa sebelum verifikasi password;
- success/wrong/unknown/locked password return tidak membocorkan akun;
- kode status dipertahankan sebagai fail-closed anti-enumerasi;
- failed attempt hanya berubah pada password salah untuk akun yang ada;
- locked user tidak memperpanjang lockout secara tak terbatas;
- `TRUST_PROXY=0` default;
- proxy trusted hanya aktif bila env 1.

Sisa:

- timing response locked/wrong/non-existent perlu pengukuran formal untuk memastikan perbedaan sebanding;
- password timing harus diuji pada build production.

### 7.9 WP9 — Integritas Dua Mode

Perubahan:

- constants Sandbox dan Live dipisahkan dalam satu file;
- live override hanya loopback saat `NODE_ENV=test`;
- override non-loopback ditolak;
- `paypalFor` tidak memiliki environment default pada jalur uang;
- environment dibaca dari transaction/request/job;
- `LIVE_EXECUTION_ENABLED=0` default;
- LIVE call menghasilkan `LIVE_EXECUTION_DISABLED` sebelum credential/provider;
- worker execute/reconcile/webhook menjembatkan environment eksplisit.

Migrasi 067 menambah `environment` pada view legacy `payment_requests` agar execution worker dapat membaca environment transaction.

Sisa:

- live host test dengan loopback fake server belum menjalankan semua payout branch;
- credential LIVE belum diuji live.

### 7.10 WP10 — RLS

Migrasi 066:

- membuat role `jobenpay_app`;
- `NOSUPERUSER NOBYPASSRLS`;
- `ENABLE ROW LEVEL SECURITY`;
- `FORCE ROW LEVEL SECURITY`;
- policies tenant pada transaction_intents, ledger_entries, paypal_connections, payment_transactions, payment_methods, agents, mandates, payees.

Test role terbatas:

- tanpa context: nol baris;
- context org A: hanya org A;
- context org B: hanya org B.

Pembatasan:

- denganTx mendapat dukungan opsi `orgId` dan menjalankan `set_config('app.org_id', orgId, true)`;
- pemanggil existing yang belum memakai opsi orgId dapat tetap menggunakan superuser pool;
- worker/background yang mencari org sebelum context perlu audit lanjutan;
- role aplikasi belum dipasang sebagai pool credential production.

### 7.11 WP11 — Penjaga Permanen

Sudah dibuat/diperbarui:

- 295-route runtime inventory;
- route matrix test;
- route coverage test;
- HMAC/webhook test;
- RLS role test;
- mock payment test;
- P0 HTTP test;
- migration environment test;
- config guard test;
- guard LIVE host constants;
- third-party notices refreshed.

Belum final:

- full suite masih memiliki kegagalan;
- route matrix tidak mengganti live HTTP pentest;
- frontend dependency major masih memiliki advisori.

---

## 8. Migrasi Baru

| Migration | Isi |
|---|---|
| `063_transaction_creator_attribution.sql` | Menambah user/agent creator dan index, constraint eksklusif |
| `064_environment_idempotency.sql` | Unique transaction/payment idempotency per org/environment |
| `065_login_totp_challenges.sql` | Tabel challenge login TOTP |
| `066_tenant_rls_app_role.sql` | Role terbatas dan FORCE RLS pada tabel inti |
| `067_payment_requests_environment_view.sql` | View legacy payment_requests memperlihatkan environment |

Migrasi 063-067 telah diterapkan pada database PostgreSQL lokal sementara dan lolos `npm run migrate`.

Migrasi lama tidak diedit.

---

## 9. Berkas Penting yang Diubah

Kelompok utama:

- `server/src/app.js`
- `server/src/config.js`
- `server/src/auth/agentAuth.js`
- `server/src/auth/routes.js`
- `server/src/routes/transactions.js`
- `server/src/routes/webhooks.js`
- `server/src/routes/payments.js`
- `server/src/routes/*.js` category routers
- `server/src/controllers/payment_controller.js`
- `server/src/controllers/ops_unified_controller.js`
- `server/src/controllers/rotation_controller.js`
- `server/src/paypal/client.js`
- `server/src/paypal/constants.js`
- `server/src/jobs/handlers/executeRequest.js`
- `server/src/jobs/handlers/reconcileRequest.js`
- `server/src/jobs/webhook.js`
- `server/src/db/withTx.js`
- `server/src/middleware/tenantContext.js`
- `server/src/repositories/loginChallenges.js`
- `scripts/security/route-inventory.js`
- `scripts/guard.js`
- `web/src/pages/NewTransactionPage.jsx`
- `docs/security/*`
- `docs/THREAT_MODEL.md`
- `THIRD_PARTY_NOTICES.md`

Daftar lengkap harus dilihat dari `git diff --stat` dan `git status` sebelum commit.

---

## 10. Hasil Validasi Terverifikasi

### 10.1 Lulus

- `npm run lint`: lulus.
- `node scripts/guard.js`: lulus setelah guard Live-host dan license notices disesuaikan.
- Frontend `npm --prefix web run build`: lulus.
- Migrasi 063-067: lulus pada PostgreSQL sementara.
- P0 HTTP suite: 11/11 pada rerun yang mencakup freeze, maker/checker, legacy, webhook, idempotency.
- Route inventory: test lulus.
- Route coverage: 26 parameterized reads dan 79 session mutations CSRF lulus.
- RLS app role: 1/1 lulus.
- Mock payment disabled: lulus.
- Agent auth environment suite: terverifikasi 40/40 pada rerun sebelum perubahan lanjut.
- Google auth: 7/7 lulus setelah fixture assertion diperbaiki.
- Rotation suite: 5/5 lulus.
- Human approval with step-up: lulus.
- Fake PayPal execution suite: pernah lulus 2/2 sebelum perubahan environment propagation; suite final memerlukan pembaruan fixture seluruh job environment untuk rerun lengkap.

### 10.2 Tidak Lulus atau Residual

| Area | Hasil |
|---|---|
| Full suite | 1.687 tes; 1.647 lulus; 39 gagal; 1 skipped pada final rerun |
| Payments mock/POL | Beberapa tes lama mengasumsikan mutasi aktif atau webhook fake tersedia |
| Scheduled | Test clock lama sekarang berada di masa lalu |
| PayPal environment | Beberapa fixture belum meneruskan environment eksplisit |
| Route legacy | Beberapa daftar route lama masih memuat endpoint fake yang sudah dipadamkan |
| Agent auth/role | Butuh rerun final setelah perubahan stored environment |
| Execution suite | Beberapa job payload fixture belum sepenuhnya memperbarui environment view |
| Live provider | Belum diuji nyata |
| TOTP UI | Backend selesai, UI/browser E2E perlu diuji |
| Timing lockout | Belum ada pengukuran response timing formal |

---

## 11. Full-Suite Final yang Tercatat

Pada rerun terakhir yang disimpan:

- tests: 1.687;
- pass: 1.647;
- fail: 39;
- cancelled: 0;
- skipped: 1;
- todo: 0;
- duration: sekitar 1.344.763 detik.

Sebagian kegagalan tampak sebagai grup suite lama, termasuk:

- payment API mock;
- scheduled adversarial test;
- route coverage/IDOR;
- PayPal isolation fixtures;
- payments orchestration expected mock behavior;
- production config test dengan environment injection;
- explicit PayPal environment missing in fixture;
- legacy `payment_requests` view assertions.

Angka ini tidak boleh disederhanakan menjadi “39 vulnerability”. Sebagian adalah tes lama yang status/route/flag-nya perlu diperbarui secara sah. Namun seluruhnya harus ditutup atau dijelaskan sebelum merge.

---

## 12. Dependency Audit

### Root

Setelah `npm audit fix`:

- 0 vulnerability pada package root.

### Frontend

Audit frontend masih mencatat 7 advisori:

- 1 critical;
- 3 high;
- 3 moderate.

Yang memerlukan upgrade major:

- Vite/esbuild;
- i18next;
- Playwright;
- react-router-dom.

Tidak dijalankan `npm audit fix --force` karena akan mengubah major API/dependency compatibility.

Keputusan manual diperlukan sebelum upgrade major:

- bundle compatibility;
- React Router 7 migration;
- i18next major behavior;
- Playwright browser/test version;
- Vite major/Node compatibility.

---

## 13. Perubahan Perilaku Pengguna

### Dihardening

- transaksi universal tidak lagi dapat dibuat saat feature disabled;
- UI menampilkan unavailable state;
- transaksi valid defaultnya perlu approval manusia;
- creator tidak dapat approval sendiri;
- category proposal tidak punya auto-approve low-value;
- mock payment feature tidak aktif default;
- fake webhook route dipadamkan;
- Live execution ditahan default;
- fixed judge password tidak ada;
- unsigned webhook ditolak 401;
- cross-mode verified webhook ditolak 403;
- tenant data fail-closed saat org context hilang;
- session mutation memerlukan CSRF;
- role VIEWER tidak dapat membuat atau memutuskan transaksi.

### Tetap Ada

- mode SANDBOX;
- mode LIVE;
- toggle environment;
- `X-Jobenpay-Environment`;
- prefix API key;
- route `/sbx/paypal*` dan `/live/paypal*`;
- credential PayPal per mode;
- ledger double-entry;
- human approval;
- AI hanya memperketat;
- payout real flow tetap memakai worker PayPal, bukan mock orchestrator.

---

## 14. Risiko dan Batas Pengujian

### Tidak diuji dengan real provider

- live PayPal network;
- live PayPal OAuth;
- live payout;
- live credential;
- real signed webhook certificates;
- real live refund/capture flow.

### Belum final

- full suite hijau;
- live TOTP browser test;
- lockout timing comparative;
- worker pool tenant context end-to-end;
- production role credentials for RLS;
- frontend major dependency upgrades;
- migration rehearsal pada database ber-seed lama;
- live HTTP attack matrix terhadap server production-like outside test.

### Tidak boleh dilakukan kini

- mengaktifkan `LIVE_EXECUTION_ENABLED=1` tanpa approval operasional;
- mengaktifkan `POL_MOCK_ENABLED=1` di production;
- mengaktifkan universal tx jika state machine/UI belum ditinjau oleh human;
- memakai fixed judge password;
- mengirim webhook tanpa secret/signature;
- memakai org dari header/query/body sebagai tenant authority;
- mengandalkan view legacy tanpa environment context.

---

## 15. Daftar Perintah Validasi

```powershell
npm run lint
node scripts/guard.js
npm --prefix web run build
npm audit
npm --prefix web audit
npm test
```

Perintah suite terfokus:

```powershell
node --test server/test/security/hardening-p0.test.js
node --test server/test/security/mock-payments-disabled.test.js
node --test server/test/security/route-inventory.test.js
node --test server/test/security/route-coverage.test.js
node --test server/test/security/rls-app-role.test.js
node --test server/test/unit/agent-auth.test.js
node --test server/test/unit/config-sandbox.test.js
node --test server/test/integration/google-auth.test.js
node --test server/test/integration/rotation_api.test.js
node --test server/test/integration/execution.test.js
```

Perintah migrasi lokal:

```powershell
npm run migrate
```

Database dan secret tidak boleh diset via `.env` production pada sesi hardening.

---

## 16. Deployment Checklist

- backup database production;
- backup secret/credential inventory;
- uji migrasi 063-067 pada clone database ber-seed;
- pastikan migration checksum tidak berubah;
- buat `jobenpay_app` connection role no-superuser/no-bypassrls;
- set aplikasi pool user ke app role hanya setelah semua worker punya org context;
- set `UNIVERSAL_TX_ENABLED=0` kecuali dinyalakan secara eksplisit setelah review;
- set `POL_MOCK_ENABLED=0` production;
- set `LIVE_EXECUTION_ENABLED=0` production;
- set `TRUST_PROXY=1` hanya di reverse proxy yang benar-benar trusted;
- set secret webhook SANDBOX dan LIVE minimal 32 karakter;
- rotasi HMAC, JWT/session, ledger signing, PayPal, API key, and SMTP secrets;
- cabut semua session/judge account lama;
- verifikasi Stripe/PayPal payment route hanya yang memang official;
- deploy frontend build terbaru;
- jalankan smoke live environment dalam fake mode terlebih dahulu;
- jalankan pentest independen sebelum Live payout.

---

## 17. Tindakan Manusia Wajib

1. Batasi demo publik.
2. Rotasi semua secret dan API key.
3. Cabut sesi aktif production.
4. Hapus/ganti akun judge yang masih di database production.
5. Periksa log untuk sentinels/UUID fallback dan webhook tak dikenal.
6. Review migrasi 063-067 oleh DBA.
7. Verifikasi role RLS pada cPanel/Passenger menggunakan user non-superuser.
8. Upgrade Vite/i18next/Playwright/react-router secara terkontrol setelah regression test.
9. Jalankan pentest independen.
10. Jalankan live PayPal Sandbox preflight dan production preflight sebelum sakelar Live.

---

## 18. Kesimpulan Akhir

Pengerjaan telah menutup/mereduksi majority temuan S-01 s.d. S-14 pada lapisan kode dan test lokal:

- route tidak lagi default terbuka;
- tenant org fallback dikurangi;
- CSRF/role enforced;
- universal transaction membutuhkan approval;
- mock payment dimatikan default;
- fake webhook routes dihapus/tombstoned;
- webhook unsigned dan secret fallback ditolak;
- idempotency dipisahkan environment;
- judge fixed-password bypass dihapus;
- TOTP challenge dan lockout diperkenalkan;
- RLS diterapkan pada core tables;
- live host/provider guard ditambahkan.

Namun pekerjaan belum dinyatakan selesai 100% sampai:

- full suite hijau;
- real live/sandbox provider integration terbukti;
- RLS pool production terbukti oleh role non-superuser;
- major dependency advisories ditutup;
- pentest independen selesai;
- migrasi 063-067 deployed dan diverifikasi pada database ber-seed lama.

Dokumen ini adalah bukti pekerjaan saat ini, bukan sertifikasi keamanan atau klaim bahwa sistem aman penuh.
