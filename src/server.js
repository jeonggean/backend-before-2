// server.js
// BEFORE: Single instance Node.js, akses langsung tanpa NGINX
// Tidak ada Redis, tidak ada load balancing, tidak ada rate limiting

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { initBucket } = require('./config/minio');
const pool = require('./config/database');

const app = express();
const PORT = process.env.PORT || 3000;

// ============================================================
// Middleware dasar
// ⚠️ BEFORE: Tidak ada rate limiting
// ⚠️ BEFORE: Tidak ada request timeout middleware
// ⚠️ BEFORE: Tidak ada compression (gzip)
// ============================================================
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Logging sederhana tanpa structured logging
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

// ============================================================
// Routes
// ============================================================
const reportsRouter = require('./routes/reports');
app.use('/api/reports', reportsRouter);

// Health check sederhana - tanpa status DB atau MinIO
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    instance: 'single',  // Tidak ada instance ID karena hanya satu
    timestamp: new Date().toISOString(),
    // ⚠️ Tidak ada info Redis, tidak ada pool status
  });
});

// Error handler global sederhana
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

// ============================================================
// Startup
// ============================================================
const start = async () => {
  try {
    // Test koneksi PostgreSQL langsung
    const client = await pool.connect();
    await client.query('SELECT 1');
    client.release();
    console.log('✓ PostgreSQL connected (direct, no PgBouncer)');

    // Inisialisasi MinIO bucket
    await initBucket();
    console.log('✓ MinIO ready');

    // ⚠️ Tidak ada Redis initialization karena tidak ada Redis

    // Start server - single instance di satu port
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`
========================================
  BEFORE - Single Instance Server
========================================
  Port    : ${PORT}
  Mode    : Single instance (no NGINX)
  Cache   : None (no Redis)
  DB Pool : Direct PostgreSQL (max: ${process.env.DB_MAX_CONNECTIONS || 10})
  Storage : MinIO
========================================
      `);
    });
  } catch (err) {
    console.error('Startup failed:', err.message);
    process.exit(1);
  }
};

start();
