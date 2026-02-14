// config/database.js
// BEFORE: Koneksi langsung ke PostgreSQL tanpa PgBouncer
// Pool kecil, tidak ada connection management yang optimal

const { Pool } = require('pg');

// Koneksi langsung ke PostgreSQL tanpa PgBouncer
// Pool size kecil, tidak ada tuning khusus
const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT) || 5432,
  database: process.env.DB_NAME || 'reportdb',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'yourpassword',

  // Pool minimal - tidak ada optimasi
  max: parseInt(process.env.DB_MAX_CONNECTIONS) || 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
  // Tidak ada statement_timeout
  // Tidak ada keepAlive
  // Tidak ada ssl config
});

// Log setiap error koneksi (tanpa recovery logic)
pool.on('error', (err) => {
  console.error('PostgreSQL pool error:', err.message);
});

pool.on('connect', () => {
  console.log('New PostgreSQL connection established');
});

module.exports = pool;
