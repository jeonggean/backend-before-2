// routes/reports.js
// BEFORE: Tanpa caching Redis, upload file ke MinIO secara sequential (bukan parallel)
// Setiap request query langsung ke PostgreSQL tanpa cache

const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { minioClient, BUCKET_NAME } = require('../config/minio');
const upload = require('../middleware/upload');

// ============================================================
// GET /api/reports - Ambil semua laporan
// BEFORE: Setiap request langsung query ke PostgreSQL (tanpa cache)
// ============================================================
router.get('/', async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 10;
  const offset = (page - 1) * limit;
  const category = req.query.category || null;

  let client;
  try {
    // ⚠️ Setiap request ambil koneksi dari pool langsung ke PostgreSQL
    client = await pool.connect();

    let query = `
      SELECT 
        r.id,
        r.title,
        r.description,
        r.category,
        r.location,
        r.status,
        r.created_at,
        r.updated_at,
        COALESCE(
          json_agg(
            json_build_object('id', p.id, 'url', p.url)
          ) FILTER (WHERE p.id IS NOT NULL),
          '[]'
        ) AS photos
      FROM reports r
      LEFT JOIN photos p ON r.id = p.report_id
    `;

    const params = [];
    if (category) {
      query += ` WHERE r.category = $1`;
      params.push(category);
    }

    // ⚠️ Tidak ada index hint, tidak ada query optimization
    // ORDER BY tanpa index yang optimal akan memperlambat di data besar
    query += ` GROUP BY r.id ORDER BY r.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit, offset);

    // ⚠️ Dua query terpisah tanpa caching - semua request ke DB
    const [dataResult, countResult] = await Promise.all([
      client.query(query, params),
      client.query(
        category
          ? 'SELECT COUNT(*) FROM reports WHERE category = $1'
          : 'SELECT COUNT(*) FROM reports',
        category ? [category] : []
      ),
    ]);

    const total = parseInt(countResult.rows[0].count);

    // ⚠️ Tidak ada cache - response ini tidak disimpan di mana pun
    res.json({
      data: dataResult.rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    console.error('GET /reports error:', err.message);
    res.status(500).json({ error: 'Internal server error', message: err.message });
  } finally {
    if (client) client.release();
  }
});

// ============================================================
// GET /api/reports/:id - Detail laporan
// BEFORE: Langsung ke PostgreSQL setiap kali dipanggil (tanpa cache)
// ============================================================
router.get('/:id', async (req, res) => {
  let client;
  try {
    client = await pool.connect();

    // ⚠️ Query setiap request, tidak ada caching per ID
    const result = await client.query(
      `SELECT 
        r.*,
        COALESCE(
          json_agg(
            json_build_object('id', p.id, 'url', p.url, 'object_key', p.object_key)
          ) FILTER (WHERE p.id IS NOT NULL),
          '[]'
        ) AS photos
      FROM reports r
      LEFT JOIN photos p ON r.id = p.report_id
      WHERE r.id = $1
      GROUP BY r.id`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Report not found' });
    }

    // ⚠️ Tidak ada cache-aside - tidak disimpan ke Redis
    res.json(result.rows[0]);
  } catch (err) {
    console.error('GET /reports/:id error:', err.message);
    res.status(500).json({ error: 'Internal server error', message: err.message });
  } finally {
    if (client) client.release();
  }
});

// ============================================================
// POST /api/reports - Buat laporan baru + upload foto
// BEFORE: Upload ke MinIO secara sequential (satu per satu, bukan parallel)
// File sudah di RAM karena memoryStorage
// ============================================================
router.post('/', upload.array('photos', 5), async (req, res) => {
  const { title, description, category, location } = req.body;

  if (!title || !category) {
    return res.status(400).json({ error: 'Title and category are required' });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');

    // Step 1: Insert laporan ke PostgreSQL
    const reportResult = await client.query(
      `INSERT INTO reports (id, title, description, category, location, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'pending', NOW(), NOW())
       RETURNING *`,
      [uuidv4(), title, description || '', category, location || '']
    );
    const report = reportResult.rows[0];

    const uploadedPhotos = [];

    // ⚠️ BEFORE: Upload foto ke MinIO satu per satu (sequential)
    // Saat banyak file, ini jauh lebih lambat dari parallel upload
    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        const objectKey = `reports/${report.id}/${uuidv4()}-${file.originalname}`;

        // Upload ke MinIO (synchronous, satu per satu)
        await minioClient.putObject(
          BUCKET_NAME,
          objectKey,
          file.buffer,       // ⚠️ file masih di RAM (dari memoryStorage)
          file.size,
          { 'Content-Type': file.mimetype }
        );

        // Generate presigned URL untuk akses foto
        const url = await minioClient.presignedGetObject(BUCKET_NAME, objectKey, 24 * 60 * 60);

        // Insert foto ke database
        const photoResult = await client.query(
          `INSERT INTO photos (id, report_id, object_key, url, created_at)
           VALUES ($1, $2, $3, $4, NOW())
           RETURNING *`,
          [uuidv4(), report.id, objectKey, url]
        );

        uploadedPhotos.push(photoResult.rows[0]);
      }
    }

    await client.query('COMMIT');

    // ⚠️ Tidak ada cache invalidation karena tidak ada Redis

    res.status(201).json({
      ...report,
      photos: uploadedPhotos,
    });
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK');

      // ⚠️ Tidak ada cleanup untuk file yang sudah terupload ke MinIO
      // File orphan bisa menumpuk di MinIO jika terjadi error parsial
    }
    console.error('POST /reports error:', err.message);
    res.status(500).json({ error: 'Internal server error', message: err.message });
  } finally {
    if (client) client.release();
  }
});

// ============================================================
// PUT /api/reports/:id - Update status laporan
// BEFORE: Update langsung ke DB, tidak ada cache invalidation
// ============================================================
router.put('/:id', async (req, res) => {
  const { status, title, description } = req.body;
  let client;

  try {
    client = await pool.connect();

    const result = await client.query(
      `UPDATE reports 
       SET status = COALESCE($1, status),
           title = COALESCE($2, title),
           description = COALESCE($3, description),
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [status, title, description, req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Report not found' });
    }

    // ⚠️ Tidak ada cache invalidation karena tidak ada Redis

    res.json(result.rows[0]);
  } catch (err) {
    console.error('PUT /reports/:id error:', err.message);
    res.status(500).json({ error: 'Internal server error', message: err.message });
  } finally {
    if (client) client.release();
  }
});

// ============================================================
// DELETE /api/reports/:id - Hapus laporan
// BEFORE: Hapus dari DB + MinIO secara sequential
// ============================================================
router.delete('/:id', async (req, res) => {
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');

    // Ambil semua foto untuk dihapus dari MinIO
    const photosResult = await client.query(
      'SELECT object_key FROM photos WHERE report_id = $1',
      [req.params.id]
    );

    // Hapus foto dari PostgreSQL
    await client.query('DELETE FROM photos WHERE report_id = $1', [req.params.id]);

    // Hapus laporan dari PostgreSQL
    const deleteResult = await client.query(
      'DELETE FROM reports WHERE id = $1 RETURNING id',
      [req.params.id]
    );

    if (deleteResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Report not found' });
    }

    await client.query('COMMIT');

    // ⚠️ Hapus file dari MinIO setelah commit DB (sequential, bukan parallel)
    for (const photo of photosResult.rows) {
      try {
        await minioClient.removeObject(BUCKET_NAME, photo.object_key);
      } catch (minioErr) {
        // Log tapi tidak crash - file mungkin sudah tidak ada
        console.error('MinIO delete error:', minioErr.message);
      }
    }

    // ⚠️ Tidak ada cache invalidation

    res.json({ message: 'Report deleted successfully' });
  } catch (err) {
    if (client) await client.query('ROLLBACK');
    console.error('DELETE /reports/:id error:', err.message);
    res.status(500).json({ error: 'Internal server error', message: err.message });
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
