-- schema.sql
-- BEFORE: Schema dasar tanpa index optimasi
-- Tanpa index, query akan full table scan saat data besar

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Tabel reports
CREATE TABLE IF NOT EXISTS reports (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title       VARCHAR(255) NOT NULL,
  description TEXT,
  category    VARCHAR(100) NOT NULL,
  location    VARCHAR(255),
  status      VARCHAR(50) DEFAULT 'pending',
  created_at  TIMESTAMP DEFAULT NOW(),
  updated_at  TIMESTAMP DEFAULT NOW()
);

-- ⚠️ BEFORE: Tidak ada index pada kolom yang sering di-query
-- Ini akan menyebabkan full table scan saat data sudah banyak:
--   - ORDER BY created_at DESC  → full scan + sort
--   - WHERE category = ?        → full scan
--   - WHERE status = ?          → full scan

-- Tabel photos
CREATE TABLE IF NOT EXISTS photos (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  report_id   UUID NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  object_key  VARCHAR(500) NOT NULL,
  url         TEXT,
  created_at  TIMESTAMP DEFAULT NOW()
);

-- ⚠️ BEFORE: Tidak ada index pada report_id di tabel photos
-- JOIN antara reports dan photos akan lambat saat data besar

-- Seed data untuk testing (opsional)
-- INSERT INTO reports (title, description, category, location)
-- SELECT 
--   'Laporan ' || i,
--   'Deskripsi laporan nomor ' || i,
--   CASE WHEN i % 3 = 0 THEN 'Infrastruktur'
--        WHEN i % 3 = 1 THEN 'Lingkungan'
--        ELSE 'Sosial' END,
--   'Lokasi ' || i
-- FROM generate_series(1, 50000) i;
