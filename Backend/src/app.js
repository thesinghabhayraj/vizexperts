const express = require('express');
const cors = require('cors');
const { initHandler, chunkHandler, completeHandler, statusHandler, uploadMiddleware } = require('./controllers/uploadController');
const { UPLOAD_DIR } = require('./services/storageService');
const pool = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/health', (req, res) => res.json({ ok: true }));

app.post('/upload/init', initHandler);
app.post('/upload/chunk', uploadMiddleware, chunkHandler);
app.post('/upload/complete', completeHandler);
app.get('/upload/status', statusHandler);

const port = process.env.PORT || 8000;

// ---- DB RETRY LOGIC ----
async function waitForDB(retries = 10) {
  while (retries > 0) {
    try {
      await pool.query('SELECT 1');
      console.log('DB connected');
      return;
    } catch (err) {
      console.log('Waiting for DB...', retries);
      retries--;
      await new Promise(r => setTimeout(r, 3000));
    }
  }
  throw new Error('DB not reachable');
}

async function ensureDbTables() {
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS uploads (
      id INT AUTO_INCREMENT PRIMARY KEY,
      filename VARCHAR(255),
      total_size BIGINT,
      total_chunks INT,
      status ENUM('UPLOADING','PROCESSING','COMPLETED','FAILED') NOT NULL DEFAULT 'UPLOADING',
      final_hash CHAR(64),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )`);

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS chunks (
      upload_id INT,
      chunk_index INT,
      status ENUM('PENDING','RECEIVED','ERROR') NOT NULL DEFAULT 'PENDING',
      received_at DATETIME,
      PRIMARY KEY (upload_id, chunk_index),
      FOREIGN KEY (upload_id) REFERENCES uploads(id) ON DELETE CASCADE
    )`);
}

// ---- START SERVER SAFELY ----
(async () => {
  try {
    await waitForDB();
    await ensureDbTables();
    app.listen(port, () => console.log('Server started on port', port));
  } catch (err) {
    console.error('Startup failed:', err);
    process.exit(1);
  }
})();
