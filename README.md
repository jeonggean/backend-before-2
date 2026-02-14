# BEFORE - Arsitektur Single Instance

Ini adalah arsitektur **sebelum optimasi** yang digunakan sebagai baseline perbandingan.

## Arsitektur

```
Client Request
      │
      ▼
┌─────────────┐
│  Node.js    │  ← Single instance, port 3000
│  (1 proses) │    Tidak ada NGINX di depannya
└──────┬──────┘
       │
       ├──────────────────────────┐
       ▼                          ▼
┌─────────────┐          ┌─────────────┐
│ PostgreSQL  │          │    MinIO    │
│  (direct)   │          │  (storage)  │
└─────────────┘          └─────────────┘
```

## Komponen yang ADA

| Komponen | Status | Keterangan |
|---|---|---|
| Node.js | ✅ | Single instance |
| PostgreSQL | ✅ | Koneksi langsung, pool max 10 |
| MinIO | ✅ | Object storage untuk foto |

## Komponen yang TIDAK ADA (vs AFTER)

| Komponen | Status | Dampak |
|---|---|---|
| NGINX | ❌ | Tidak ada load balancing, rate limiting, gzip compression |
| Redis | ❌ | Setiap request langsung ke PostgreSQL, tidak ada caching |
| PgBouncer | ❌ | Koneksi langsung, pool terbatas |
| Multiple instances | ❌ | Tidak bisa horizontal scale |

## Kelemahan yang Akan Terlihat di Load Test

### 1. Tanpa Cache (Redis)
- Setiap `GET /api/reports` selalu query ke PostgreSQL
- Dengan 1000 concurrent user yang request data yang sama → 1000 query DB
- Vs AFTER: Hanya 1 query DB, sisanya dari Redis

### 2. Tanpa Horizontal Scaling
- 1 CPU Node.js untuk menangani semua request
- JavaScript single-threaded → event loop bisa tersaturasi
- Vs AFTER: 3 instance Node.js yang bisa proses request paralel

### 3. Koneksi DB Langsung (Tanpa PgBouncer)
- Pool max 10 koneksi
- 1000 concurrent request → request ke-11 dst harus antri
- PostgreSQL langsung menerima semua koneksi (lebih berat)

### 4. Upload File Sequential + RAM
- File disimpan di RAM (`memoryStorage`)
- Upload ke MinIO satu per satu (sequential, bukan parallel)
- 100 user upload foto bersamaan = bottleneck di MinIO dan RAM

### 5. Tidak Ada Rate Limiting
- Semua request langsung masuk, tidak ada perlindungan
- Event loop Node.js bisa overload

## Cara Menjalankan

```bash
# Clone/copy folder ini
cd before-app

# Copy .env
cp .env.example .env

# Jalankan dengan Docker Compose
docker-compose up -d

# Cek status
docker-compose ps

# Akses API
curl http://localhost:3000/api/reports
curl http://localhost:3000/health
```

## Skenario Load Test yang Akan Menunjukkan Perbedaan

### Skenario 1: Concurrent GET (menunjukkan pentingnya caching)
```bash
# Isi DB dulu dengan banyak data
# Kemudian test dengan k6:
# - 500 virtual users
# - Semua akses GET /api/reports secara bersamaan
# BEFORE: Semua → DB (500 query bersamaan)
# AFTER: Kebanyakan → Redis cache (hanya beberapa ke DB)
```

### Skenario 2: Upload concurrent (menunjukkan pentingnya scaling)
```bash
# 200 virtual users melakukan POST dengan foto bersamaan
# BEFORE: 1 instance Node.js menangani semua (bottleneck)
# AFTER: 3 instance dibagi oleh NGINX
```

### Skenario 3: Mixed traffic (paling realistis)
```bash
# 70% GET, 30% POST dengan foto
# Duration: 5 menit
# Ramp up: 0 → 500 user dalam 1 menit
# BEFORE: Degradasi mulai terlihat di ~100-200 concurrent user
# AFTER: Stabil hingga 500+ concurrent user
```
