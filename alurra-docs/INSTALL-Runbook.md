# Alurra CRM — Runbook Instalasi (hands-on)

Panduan **copy-paste step-by-step** dari device kosong sampai Alurra ter-deploy di Railway + Neon.
Pendamping dari [PRD-1](./PRD-1-Instalasi-WhiteLabel-Deployment.md) — PRD = *apa/kenapa*, runbook ini = *cara*.

- **Baseline:** `twenty/v2.14.0`
- **Fork:** `https://github.com/mwafiudin/alurra-crm` (branch kerja `alurra-base`)
- **Stack:** Railway (server+worker+redis) · Neon (PostgreSQL) · SMTP (email) · Railway Volume (storage)

> Centang `[ ]` tiap langkah selesai. Semua perintah dijalankan dari root repo kecuali disebut lain.

---

## 0. Prasyarat device

- [ ] **Disk bebas ≥ 20 GB** (run lokal butuh ~15–20 GB: VM + image + build).
- [ ] **Tools:** `git`, `gh` (login: `gh auth status`), `node` ≥ 20, `openssl`, `brew` (macOS).
- [ ] **Docker daemon.** Dua opsi:
  - **A) Docker Desktop** — butuh admin password + GUI saat first-run.
    ```bash
    brew install --cask docker-desktop
    open -a Docker            # buka sekali, setujui privileged helper (butuh password)
    ```
  - **B) Colima** (tanpa sudo, cocok headless):
    ```bash
    brew install colima docker docker-compose
    mkdir -p ~/.docker
    echo '{"cliPluginsExtraDirs":["/opt/homebrew/lib/docker/cli-plugins"]}' > ~/.docker/config.json
    colima start --cpu 4 --memory 8 --disk 60
    ```
  - [ ] Verifikasi: `docker ps` jalan tanpa error.

---

## 1. Setup repo (Fase A — sudah jadi di fork, tinggal clone)

```bash
git clone https://github.com/mwafiudin/alurra-crm.git
cd alurra-crm
git remote add upstream https://github.com/twentyhq/twenty.git
git fetch upstream --tags
git checkout alurra-base          # branch kerja sudah ada di origin (berisi PRD + nanti branding)
```
- [ ] `git log --oneline -2` menampilkan commit PRD di atas baseline v2.14.0.
- [ ] (opsional) cek rilis stabil terbaru: `gh api repos/twentyhq/twenty/releases/latest --jq .tag_name`

---

## 2. Run lokal — baseline sebelum branding (Fase B)

Twenty menyediakan Docker Compose di `packages/twenty-docker/`.

```bash
cd packages/twenty-docker
cp .env.example .env
```

Edit `.env` (minimal):
```ini
TAG=latest
PG_DATABASE_PASSWORD=ganti_password_kuat_tanpa_karakter_spesial
ENCRYPTION_KEY=                 # isi dari perintah di bawah
SERVER_URL=http://localhost:3000
STORAGE_TYPE=local
```
Generate secret lalu tempel ke `ENCRYPTION_KEY`:
```bash
openssl rand -base64 32
```
Jalankan:
```bash
docker compose up -d
docker compose ps                 # server, worker, db, redis harus "running/healthy"
docker compose logs -f server     # tunggu sampai listen :3000 (Ctrl-C untuk keluar log)
```
- [ ] Buka `http://localhost:3000` → bisa register/login.
- [ ] Buat 1 record dummy (mis. Company).
- [ ] **Screenshot** login + sidebar sebagai baseline "sebelum diubah".
- [ ] Worker hidup: `docker compose logs worker` tidak crash-loop.

> Stop kapan saja: `docker compose down` (data tetap di volume). Hapus total: `docker compose down -v`.

---

## 3. White-label jadi Alurra (Fase C)

Edit dari **root repo** (bukan folder docker). Hanya paket yang di-deploy yang wajib. Siapkan dulu aset Alurra (logo, favicon set, warna).

### 3a. Teks & metadata app
- [ ] `packages/twenty-front/index.html` — ganti `<title>Twenty</title>` → `Alurra`; juga `og:title`, `twitter:title`, meta description.
- [ ] `packages/twenty-front/public/manifest.json` — `name` & `short_name` → `Alurra`.

### 3b. Warna brand (terpusat)
- [ ] `packages/twenty-ui/src/theme-constants/theme-dark.css` — `--t-accent-primary` (default `color(display-p3 0.163 0.22 0.439)`) → warna Alurra.
- [ ] `packages/twenty-ui/src/theme-constants/theme-light.css` — idem.

### 3c. URL konstan
- [ ] `packages/twenty-shared/src/constants/TwentyIconsBaseUrl.ts` — CDN ikon.
- [ ] `packages/twenty-shared/src/constants/DocumentationBaseUrl.ts` — link docs/help.
- [ ] `packages/twenty-ui/src/navigation/link/constants/TwentyPricingLink.ts` — link pricing.

### 3d. Aset visual
- [ ] Ganti favicon & app icons di `packages/twenty-front/public/images/icons/...` (pertahankan nama file → path tetap valid).
- [ ] Logo sidebar/login → aset Alurra.
- [ ] `packages/twenty-emails/src/components/Logo.tsx` — `src` saat ini `https://app.twenty.com/...` → host aset Alurra.

### 3e. Email & "Powered by"
- [ ] `packages/twenty-emails/src/components/Footer.tsx` — teks/link footer ("Twenty.com" → Alurra/Coderoach).
- [ ] Tambahkan "Powered by Coderoach" di footer sidebar/login (dipertahankan).

### 3f. Verifikasi & kapsulkan
```bash
# build ulang image lokal lalu run untuk cek branding
cd packages/twenty-docker && docker compose up -d --build && cd ../..
```
- [ ] `http://localhost:3000` → **nol "Twenty"** di judul tab, favicon, login, sidebar, email. Screenshot bukti.
- [ ] Commit branding sebagai **satu commit terisolasi** (mudah re-apply saat upgrade):
```bash
git add -A
git commit -m "chore(branding): alurra white-label"
git push origin alurra-base
```

---

## 4. Database Neon (Fase D)

- [ ] Buat project Neon → database `alurra`.
- [ ] Ambil **pooled** connection string (untuk runtime).
- [ ] Buat branch Neon `staging` (uji migrasi terpisah).
- [ ] Test koneksi: `psql "<POOLED_CONNECTION_STRING>" -c "select 1;"`
- [ ] Simpan string di secret manager (jangan commit).

---

## 5. Deploy ke Railway (Fase E)

> Per client = satu Railway project. Untuk Uruzin: project `alurra-uruzin`.

- [ ] Buat project Railway, hubungkan ke repo fork, deploy dari branch `alurra-base`.
- [ ] **Service `alurra-server`** — image/build dari repo, command default.
- [ ] **Service `alurra-worker`** — image sama, command: `yarn worker:prod`.
- [ ] **Redis** — tambah plugin Railway; set `maxmemory-policy noeviction`.
- [ ] **Volume** — attach ke server untuk uploads (`STORAGE_TYPE=local`).

### Environment variables (set di server & worker)
| Variable | Nilai |
|---|---|
| `PG_DATABASE_URL` | Neon pooled string |
| `REDIS_URL` | Redis Railway |
| `SERVER_URL` | `https://<client>.alurra.id` |
| `FRONTEND_URL` | `https://<client>.alurra.id` |
| `REACT_APP_SERVER_BASE_URL` | `https://<client>.alurra.id` *(build-time!)* |
| `ENCRYPTION_KEY` | `openssl rand -base64 32` — **sama di kedua service** |
| `STORAGE_TYPE` | `local` |
| `NODE_ENV` | `production` |
| `SMTP_*` | host/port/user/pass/from (derive nama persis dari `.env.example`) |

- [ ] Jalankan **migrasi DB awal** terhadap Neon (command migrate Twenty dari image).
- [ ] Set custom domain `<client>.alurra.id` + SSL; arahkan CNAME di zona `alurra.id`.
- [ ] `https://<client>.alurra.id` → **200**, login branding Alurra, worker hidup.

> ⚠️ `REACT_APP_SERVER_BASE_URL` dibaca **saat build front** — set sebelum build, bukan runtime, atau front nunjuk URL salah.

---

## 6. Verifikasi & operasional (Fase F)

- [ ] Health check server & worker hijau.
- [ ] Worker: picu 1 cron sederhana, cek ter-log & jalan.
- [ ] Neon: aktifkan backup + lakukan **restore test** ke branch lain.
- [ ] Smoke test: buat user → record → logout/login → refresh → data persist.
- [ ] **Soak 24 jam:** worker tidak crash.

---

## 7. Onboarding client berikutnya

Karena **satu instance per client** dari fork yang sama:
1. Railway project baru `alurra-<client>` dari branch `alurra-base`.
2. Neon database baru + branch staging.
3. Env sama, ganti `SERVER_URL`/`FRONTEND_URL`/`REACT_APP_SERVER_BASE_URL` → `<client>.alurra.id`.
4. `ENCRYPTION_KEY` **baru & unik** per client.
5. Domain `<client>.alurra.id`.

---

## 8. Upgrade versi Twenty (ringkas)

```bash
git fetch upstream --tags
gh api repos/twentyhq/twenty/releases/latest --jq .tag_name   # target stabil
git checkout -b upgrade/<versi> alurra-base
git merge twenty/<versi>          # selesaikan konflik (fokus commit branding)
# uji di Neon branch staging + Railway env terpisah → migrasi → smoke → promote
```

---

## Troubleshooting cepat

| Gejala | Cek |
|---|---|
| `docker ps` error | Docker Desktop belum dibuka / `colima start` belum jalan |
| Disk penuh saat build | Butuh ~15–20 GB; bersihkan `docker system prune -af`, cek `df -h` |
| Front nunjuk URL Twenty | `REACT_APP_SERVER_BASE_URL` salah / di-set runtime, bukan build-time |
| Job queue hilang | Redis tanpa `maxmemory-policy noeviction` |
| "Cannot decrypt" | `ENCRYPTION_KEY` beda antara server & worker |
| Worker idle/crash | Cek `REDIS_URL` & `PG_DATABASE_URL` identik dengan server |
