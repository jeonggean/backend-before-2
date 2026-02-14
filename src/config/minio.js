// config/minio.js
// BEFORE: Konfigurasi MinIO dasar tanpa connection pooling atau retry logic

const Minio = require('minio');

const minioClient = new Minio.Client({
  endPoint: process.env.MINIO_ENDPOINT || 'localhost',
  port: parseInt(process.env.MINIO_PORT) || 9000,
  useSSL: process.env.MINIO_USE_SSL === 'true',
  accessKey: process.env.MINIO_ACCESS_KEY || 'minioadmin',
  secretKey: process.env.MINIO_SECRET_KEY || 'minioadmin',
  // Tidak ada timeout konfigurasi
  // Tidak ada retry logic
});

const BUCKET_NAME = process.env.MINIO_BUCKET || 'reports';

// Inisialisasi bucket saat startup
const initBucket = async () => {
  try {
    const exists = await minioClient.bucketExists(BUCKET_NAME);
    if (!exists) {
      await minioClient.makeBucket(BUCKET_NAME);
      console.log(`Bucket '${BUCKET_NAME}' created`);
    } else {
      console.log(`Bucket '${BUCKET_NAME}' already exists`);
    }
  } catch (err) {
    console.error('MinIO bucket init error:', err.message);
    // Tidak ada crash prevention - error dibiarkan mengalir
    throw err;
  }
};

module.exports = { minioClient, BUCKET_NAME, initBucket };
