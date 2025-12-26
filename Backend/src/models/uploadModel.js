const db = require('../db');

async function createUpload({ filename, total_size, total_chunks }) {
  const [res] = await db.execute(
    `INSERT INTO uploads (filename, total_size, total_chunks, status) VALUES (?, ?, ?, 'UPLOADING')`,
    [filename, total_size, total_chunks]
  );
  return res.insertId;
}

async function findUploadByFilenameAndSize(filename, total_size) {
  const [rows] = await db.execute(
    `SELECT * FROM uploads WHERE filename = ? AND total_size = ? LIMIT 1`,
    [filename, total_size]
  );
  return rows[0];
}

async function getUploadById(id) {
  const [rows] = await db.execute(`SELECT * FROM uploads WHERE id = ?`, [id]);
  return rows[0];
}

async function setUploadStatus(id, status, final_hash = null) {
  if (final_hash) {
    await db.execute(`UPDATE uploads SET status = ?, final_hash = ? WHERE id = ?`, [status, final_hash, id]);
  } else {
    await db.execute(`UPDATE uploads SET status = ? WHERE id = ?`, [status, id]);
  }
}

module.exports = { createUpload, findUploadByFilenameAndSize, getUploadById, setUploadStatus };
