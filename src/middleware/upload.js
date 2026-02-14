// middleware/upload.js
// BEFORE: Menggunakan memoryStorage - file disimpan di RAM Node.js
// Ini menjadi bottleneck saat banyak concurrent upload karena memakan RAM

const multer = require('multer');

// ⚠️ BEFORE: memoryStorage - file di-buffer ke RAM
// Saat 100+ user upload bersamaan, RAM Node.js akan penuh
const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB per file
    files: 5,
  },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/jpg'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPEG and PNG files are allowed'));
    }
  },
});

module.exports = upload;
