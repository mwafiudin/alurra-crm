# PRD 1 — Alurra CRM: Instalasi, White-Label & Deployment

**Produk:** Alurra CRM (white-label dari Twenty CRM)
**Vendor:** Coderoach Studio
**Client pertama:** PT Uruzin Solusi Bisnis
**Versi dokumen:** 0.2 (Final draft — keputusan terkunci + temuan teknis)
**Tanggal:** 23 Juni 2026
**Baseline terkunci:** Twenty CRM tag **`twenty/v2.14.0`** (release stabil terbaru, published 15 Jun 2026)
**Target deploy:** Railway (aplikasi) + Neon (PostgreSQL)

> Cakupan: **instalasi sampai aplikasi Alurra berjalan & ter-branding di production.** Konfigurasi workspace, objek, dan implementasi Opsi B ada di **PRD 2 — Initial Workspace**.

---

## 0. Perubahan dari v0.1 (changelog ringkas)

Dokumen ini menggantikan v0.1. Yang berubah karena sudah dieksekusi/diputuskan:

- ✅ **Semua Open Questions terjawab** (lihat §1 Keputusan Terkunci).
- ✅ **Baseline version dipastikan**: `twenty/v2.14.0`. Twenty mengubah konvensi tag jadi prefiks monorepo (`twenty/vX.Y.Z`, `sdk/vX.Y.Z`) — bukan lagi `vX.Y.Z`. Pin selalu ke tag yang punya **GitHub Release resmi**, bukan tag patch/CI lepas.
- ✅ **Repo fork sudah dibuat & disetup** (Fase A selesai — lihat §8 Status Eksekusi).
- ✅ **Peta branding konkret** sudah dipetakan dari source v2.14.0 (lihat §4 Fase C).
- ✅ **Nama env var diverifikasi** dari `.env.example` v2.14.0 (lihat §4 Fase E).
- ✅ **Catatan operasional Docker** (Docker Desktop butuh sudo/GUI → alternatif Colima; kebutuhan disk) ditambahkan.

---

## 1. Keputusan Terkunci (jawaban Open Questions v0.1)

| # | Pertanyaan | Keputusan |
|---|---|---|
| 1 | Domain final & subdomain per client? | Domain produk **`alurra.id`**. **Setiap client dapat subdomain sendiri**, mis. `uruzin.alurra.id`. |
| 2 | "Powered by Coderoach"? | **Dipertahankan.** |
| 3 | Storage: Volume atau R2/S3? | **Railway Volume dulu**; siapkan jalur migrasi ke Cloudflare R2/S3 bila lampiran membesar. |
| 4 | Multi-tenant: satu instance untuk semua, atau per-client? | **Satu instance per client.** Tiap client = deployment terpisah dari codebase fork yang sama. |
| 5 | Redis: plugin Railway atau Upstash? | **Railway Redis (plugin).** Co-located dengan server/worker (latency rendah untuk queue BullMQ), satu vendor, billing tergabung. Upstash hanya menang untuk kebutuhan global/serverless — tidak relevan di model per-client. |
| 6 | Provider email sistem? | **SMTP.** |

### Konsekuensi model "satu instance per client"

- **Satu codebase fork** (`alurra-crm`) = sumber kebenaran branding + kustomisasi.
- **Per client**: satu Railway project + satu database Neon + satu subdomain (`<client>.alurra.id`).
- Onboarding client baru = deploy ulang fork yang sama dengan env/domain berbeda. Branding identik karena dari source yang sama.
- Trade-off: isolasi data & blast-radius per client maksimal; biaya naik linear per client (tiap instance punya server+worker+redis sendiri). Dapat dioptimalkan kemudian (resource limit, evaluasi VPS bila skala besar).

---

## 2. Catatan kejujuran (tetap berlaku)

1. **White-label Twenty belum native.** Mengubah "Twenty" → "Alurra" (nama app, judul tab, favicon, logo, warna, email) **memerlukan modifikasi source.** Kabar baik: dari audit v2.14.0, branding **sangat terisolasi** — terkumpul di ~10–15 file non-core (lihat §4 Fase C), jadi relatif tahan-konflik saat upgrade. `[High Confidence — diverifikasi dari source v2.14.0]`
2. **Twenty bukan app Vercel-style.** Aplikasi Docker stateful multi-proses (server + worker + Redis + storage). Worker **wajib hidup**: server me-*register* cron jobs, worker yang **mengeksekusi**-nya (termasuk deteksi macet di PRD 2).
3. **Strategi fork, bukan clone.** Patch branding + custom app disimpan di fork; update upstream ditarik terkontrol; deploy otomatis dari fork ke Railway.
4. **Hanya 3 paket yang relevan untuk deploy.** Dari monorepo Twenty, yang kita jalankan: **`twenty-server`** (NestJS+GraphQL, juga serve front), **`twenty-front`** (di-build & di-serve oleh server), **`twenty-worker`**. Paket `twenty-website` (situs marketing twenty.com) dan `twenty-docs` **tidak di-deploy** — branding di kedua paket itu boleh diabaikan.

---

## 3. Arsitektur Deployment (per client)

```
┌──────────────────── RAILWAY (project: alurra-<client>) ─────────────────────┐
│                                                                             │
│   ┌──────────────┐     ┌──────────────┐     ┌──────────────┐                │
│   │ alurra-server│     │ alurra-worker│     │   redis      │                │
│   │ (NestJS +    │     │ (yarn        │     │ (plugin      │                │
│   │  GraphQL +   │◄───►│  worker:prod)│◄───►│  Railway,    │                │
│   │  serve front)│     │  eksekusi job│     │  noeviction) │                │
│   └──────┬───────┘     └──────┬───────┘     └──────────────┘                │
│          │ (image sama: twentycrm/twenty, beda command)                     │
│          ▼                    ▼                                             │
│   ┌────────────────────────────────┐                                        │
│   │  Railway Volume (uploads/local)│  STORAGE_TYPE=local                    │
│   └────────────────────────────────┘                                        │
└───────────────────────────────────────────────────────────┬────────────────┘
                                                             │ (TLS, pooled)
                                                             ▼
                                                ┌────────────────────────┐
                                                │  NEON (PostgreSQL 16)   │
                                                │  database: alurra       │
                                                │  + branch staging       │
                                                └────────────────────────┘

   Domain: <client>.alurra.id  →  Railway (SSL otomatis)  →  alurra-server
```

**Catatan arsitektur (terverifikasi dari `docker-compose.yml` v2.14.0):**
- `server` & `worker` berbagi image `twentycrm/twenty` yang sama. Worker start command: `yarn worker:prod`.
- **Cron**: server me-*register* cron jobs (`DISABLE_CRON_JOBS_REGISTRATION` kosong/false di server), worker set `DISABLE_CRON_JOBS_REGISTRATION=true` karena registrasi sudah di server — tapi **worker yang mengeksekusi job**. Keduanya wajib hidup.
- **Redis** harus pakai policy `--maxmemory-policy noeviction` (default di compose) — kalau pakai plugin Railway, pastikan policy ini agar job queue tidak ter-evict.
- Postgres: Neon (kompatibel PG 16).
- Storage lampiran: `STORAGE_TYPE=local` + Railway Volume dulu; `STORAGE_TYPE=s3` + R2 nanti.

---

## 4. Tahapan Instalasi (urut eksekusi)

### Fase A — Fork & Setup Repo ✅ SELESAI

**A1.** Fork `twentyhq/twenty`. **Keputusan:** fork ke akun personal **`mwafiudin/alurra-crm`** dulu (paling cepat); transfer ke org `coderoach` nanti tanpa kehilangan history.
**A2.** Clone fork ke lokal.
**A3.** Tambah remote `upstream` → `https://github.com/twentyhq/twenty.git`, `git fetch upstream --tags`.
**A4.** Buat branch kerja dari tag stabil:
```bash
git checkout -b alurra-base twenty/v2.14.0
git push -u origin alurra-base
```
- **AC:** ✅ repo fork ada, upstream terhubung, branch `alurra-base` di tag `twenty/v2.14.0`, sudah di-push.

> **Catatan tag:** Twenty kini pakai tag prefiks. Cek release stabil terbaru via `gh api repos/twentyhq/twenty/releases/latest --jq .tag_name`. **Jangan** asal pakai tag patch tertinggi (`twenty/v2.14.4`, `twenty/v2.15.0`) — beberapa tidak punya GitHub Release resmi (tag internal/CI).

### Fase B — Jalankan Lokal Dulu (baseline sebelum branding)

> ⚠️ **Prasyarat operasional (temuan sesi ini):**
> - **Docker Desktop** di macOS butuh `sudo` + GUI saat install/first-run → **tidak bisa diotomasi headless**. Alternatif tanpa-sudo: **Colima** (`brew install colima docker docker-compose` lalu `colima start --cpu 4 --memory 8 --disk 60`).
> - **Disk**: stack lokal Twenty (VM + image postgres/redis/twenty + build) realistis butuh **~15–20 GB bebas**. Pastikan ruang cukup sebelum mulai.

**B1.** Jalankan Twenty lokal via Docker Compose resmi (`packages/twenty-docker/`), pakai `.env` dari `.env.example`. Generate secret: `openssl rand -base64 32` untuk `ENCRYPTION_KEY`. Set `PG_DATABASE_PASSWORD`.
**B2.** Akses `http://localhost:3000`, login, buat record dummy. Verifikasi normal **sebelum** menyentuh branding. Screenshot sebagai baseline.
- **AC:** instance Twenty polos jalan lokal, bisa login & buat record.

### Fase C — White-Label jadi Alurra (patch branding)

**Peta branding terverifikasi dari v2.14.0.** Hanya paket yang di-deploy yang wajib (`twenty-front`, `twenty-ui`, `twenty-shared`, `twenty-emails`, `twenty-server`). Abaikan `twenty-website` & `twenty-docs`.

**C1. Identitas teks & metadata (app)**
| File | Yang diubah |
|---|---|
| `packages/twenty-front/index.html` | `<title>Twenty</title>` → `Alurra`; `og:title`, `twitter:title`; meta description |
| `packages/twenty-front/public/manifest.json` | `name` & `short_name` → `Alurra` (nama PWA di home screen) |

**C2. Aset visual**
| Aset | Lokasi |
|---|---|
| Favicon & app icons (PWA/iOS/Android/Windows) | `packages/twenty-front/public/images/icons/...` (ganti file, path tetap) |
| Logo sidebar/login | aset front yang direferensikan komponen (cek `images/integrations/twenty-logo.svg` & ikon) |
| Logo di email | `packages/twenty-emails/src/components/Logo.tsx` (saat ini `src` ke `https://app.twenty.com/...` → host aset Alurra) |

**C3. Warna brand (terpusat — mudah)**
| File | Yang diubah |
|---|---|
| `packages/twenty-ui/src/theme-constants/theme-dark.css` | token `--t-accent-primary` dll → palet Alurra |
| `packages/twenty-ui/src/theme-constants/theme-light.css` | idem |

Brand color Twenty default: `--t-accent-primary: color(display-p3 0.163 0.22 0.439)` (biru tua) → ganti ke warna Alurra.

**C4. Domain & URL konstan**
| File | Yang diubah |
|---|---|
| `packages/twenty-shared/src/constants/TwentyIconsBaseUrl.ts` | `https://twenty-icons.com` (CDN ikon) |
| `packages/twenty-shared/src/constants/DocumentationBaseUrl.ts` | `https://docs.twenty.com` (link help) |
| `packages/twenty-ui/src/navigation/link/constants/TwentyPricingLink.ts` | link pricing |
| `packages/twenty-emails/src/components/Footer.tsx` | teks & link footer email ("Twenty.com" → Alurra/Coderoach) |

**C5. "Powered by Coderoach"** — tambahkan di footer sidebar/login (dipertahankan sesuai keputusan #2).

**C6. Kapsulkan patch branding.** Commit semua perubahan branding di **satu commit terisolasi** berlabel jelas (mis. `chore(branding): alurra white-label`) agar mudah di-cherry-pick/re-apply setelah merge upstream.
- **AC:** jalankan lokal lagi → nol "Twenty" di login, sidebar, judul tab, favicon, email. Screenshot bukti.

> **Verdict isolasi (audit v2.14.0):** branding terpusat di <15 file non-core, tahan-konflik saat upgrade. `[High Confidence]`

### Fase D — Siapkan Neon (Database)

**D1.** Buat project Neon, database `alurra`. Ambil **pooled connection string** untuk runtime.
**D2.** Buat branch Neon `staging` untuk uji migrasi terpisah dari production.
**D3.** Simpan string ke secret manager (jangan commit).
- **AC:** koneksi ke Neon dari lokal berhasil, database kosong siap.

### Fase E — Deploy ke Railway

**E1.** Buat project Railway `alurra-<client>` (mis. `alurra-uruzin`), hubungkan ke repo fork (deploy on push dari branch produksi).
**E2.** Buat **dua service** dari image sama: `alurra-server` (default command) & `alurra-worker` (command `yarn worker:prod`).
**E3.** Tambah **Redis** (plugin Railway) — set `maxmemory-policy noeviction`.
**E4.** Set environment variables (nama **terverifikasi** dari `.env.example` v2.14.0):

| Variable | Nilai | Catatan |
|---|---|---|
| `PG_DATABASE_URL` | Neon pooled connection string | server & worker |
| `REDIS_URL` | Redis Railway | server & worker |
| `SERVER_URL` | `https://<client>.alurra.id` | URL publik (deploy) |
| `FRONTEND_URL` | `https://<client>.alurra.id` | server-side |
| `REACT_APP_SERVER_BASE_URL` | `https://<client>.alurra.id` | **build-time** front (set sebelum build image) |
| `ENCRYPTION_KEY` | `openssl rand -base64 32` | **sama di server & worker**; jangan hilang |
| `FALLBACK_ENCRYPTION_KEY` | (opsional) | hanya saat rotasi key |
| `STORAGE_TYPE` | `local` | Volume; ganti `s3` saat migrasi R2 |
| `NODE_ENV` | `production` | |
| `IS_WORKSPACE_CREATION_LIMITED_TO_SERVER_ADMINS` | sesuai kebijakan | batasi pembuatan workspace |
| SMTP vars | host/port/user/pass/from | email sistem (verifikasi/invite) — derive nama persis dari `.env.example` |

> **Catatan secret:** di v2.14.0 secret enkripsi = `ENCRYPTION_KEY` (baru). `APP_SECRET` adalah *legacy* (hanya untuk instance lama sebelum `ENCRYPTION_KEY`). Pakai `ENCRYPTION_KEY`.

**E5.** Tambah **Volume** untuk uploads (`STORAGE_TYPE=local`).
**E6.** Jalankan **migrasi database awal** Twenty terhadap Neon (command migrate dari image).
**E7.** Set custom domain `<client>.alurra.id` + SSL (Railway otomatis), arahkan DNS (CNAME) di zona `alurra.id`.
- **AC:** `https://<client>.alurra.id` → 200, login dengan branding Alurra, worker hidup tanpa crash.

### Fase F — Verifikasi & Operasional

**F1.** Health check server & worker hijau.
**F2.** Uji worker: picu satu cron sederhana, pastikan jalan & ter-log.
**F3.** Backup Neon: aktifkan/jadwalkan, lakukan **restore test** ke branch lain.
**F4.** Smoke test: buat user, buat record, logout/login, refresh → data persist.
- **AC:** keempat lulus, terdokumentasi.

---

## 5. Strategi Upgrade (umur panjang produk)

1. `git fetch upstream --tags` → cek release stabil terbaru (`releases/latest`).
2. Branch `upgrade/<versi>`, `git merge`/`rebase` tag baru.
3. Selesaikan konflik — fokus commit branding terisolasi (C1–C5) & custom app (PRD 2). Kalau branding satu commit, sering cukup `cherry-pick`/re-apply.
4. Uji di Neon branch `staging` + Railway environment terpisah.
5. Migrasi di staging, smoke test, baru promote ke production.

- **AC:** runbook upgrade tertulis; minimal satu latihan upgrade staging berhasil.
- **Frekuensi:** ikuti rilis minor penting & patch keamanan; tidak harus tiap rilis.

---

## 6. Risiko & Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| White-label patch source | Konflik tiap upgrade | Branding 1 commit terisolasi (<15 file); runbook; uji staging |
| Worker mati / salah konfigurasi | Cron & deteksi macet (PRD 2) tak jalan | Service worker terpisah + health check + alert |
| Pakai tag patch/CI tanpa release | Build tidak stabil | Pin ke tag yang punya GitHub Release resmi |
| `ENCRYPTION_KEY` hilang/beda antar service | Data terenkripsi tak terbaca | Simpan aman; samakan di server & worker |
| Redis tanpa `noeviction` | Job queue ter-evict | Set `maxmemory-policy noeviction` di plugin |
| `REACT_APP_SERVER_BASE_URL` build-time salah | Front nunjuk URL salah | Set sebelum build image, bukan runtime |
| Biaya per-client linear (server+worker+redis tiap instance) | Operasional naik | Pantau usage; resource limit; evaluasi VPS bila skala besar |
| Disk lokal penuh saat dev | Gagal run baseline | Butuh ~15–20 GB bebas; Colima bila tanpa Docker Desktop |
| Lampiran besar di Volume | Storage penuh | Jalur migrasi ke R2/S3 (`STORAGE_TYPE=s3`) |

---

## 7. Definition of Done (PRD 1)

- [x] Repo fork `mwafiudin/alurra-crm` + upstream terhubung, pinned ke `twenty/v2.14.0`.
- [ ] Branding Alurra penuh (teks, logo, favicon, warna, domain, email) — nol "Twenty" terlihat user.
- [ ] Patch branding terisolasi (1 commit) & terdokumentasi.
- [ ] Deploy Railway: server + worker + redis berjalan; domain ber-SSL aktif.
- [ ] Database Neon aktif; backup + restore test lulus.
- [ ] Worker uji cron lulus 24 jam tanpa crash.
- [ ] Runbook upgrade tertulis + satu latihan upgrade staging berhasil.
- [ ] Auto-deploy on push berfungsi.

---

## 8. Status Eksekusi (per 23 Jun 2026)

| Item | Status |
|---|---|
| Fork `mwafiudin/alurra-crm` dibuat | ✅ |
| Clone lokal + remote `upstream` + fetch tags | ✅ |
| Branch `alurra-base` @ `twenty/v2.14.0` dibuat & di-push | ✅ |
| Audit/peta branding source v2.14.0 | ✅ (lihat §4 Fase C) |
| Verifikasi nama env var dari `.env.example` | ✅ |
| Docker lokal (run baseline Fase B) | ⏸️ Ditunda — akan diinisiasi di device lain |
| Fase C–F | ⏳ Belum |

> **Lanjutan di device lain:** clone `https://github.com/mwafiudin/alurra-crm.git`, checkout branch `alurra-base`, lalu mulai dari **Fase B** (pastikan ~15–20 GB disk bebas + Docker/Colima). Semua keputusan & peta file sudah terkunci di dokumen ini.

---

## 9. Referensi Cepat (command kunci)

```bash
# Cek release stabil terbaru Twenty
gh api repos/twentyhq/twenty/releases/latest --jq .tag_name

# Setup dari fork (device baru)
git clone https://github.com/mwafiudin/alurra-crm.git && cd alurra-crm
git remote add upstream https://github.com/twentyhq/twenty.git
git fetch upstream --tags
git checkout alurra-base   # sudah ada di origin

# Generate secret
openssl rand -base64 32     # untuk ENCRYPTION_KEY

# Run lokal (opsi Colima tanpa Docker Desktop)
brew install colima docker docker-compose
colima start --cpu 4 --memory 8 --disk 60
# lalu ikuti packages/twenty-docker (.env dari .env.example)
```
