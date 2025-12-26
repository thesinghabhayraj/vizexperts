const db = require('../db');

async function initChunks(uploadId, totalChunks) {
  // insert only if not inserted (quick idempotent approach)
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    for (let i = 0; i < totalChunks; i++) {
      // use INSERT IGNORE style
      await conn.query(`INSERT IGNORE INTO chunks (upload_id, chunk_index, status) VALUES (?, ?, 'PENDING')`, [uploadId, i]);
    }
    await conn.commit();
  } finally {
    conn.release();
  }
}

async function setChunkReceived(uploadId, chunkIndex) {
  await db.execute(
    `UPDATE chunks SET status = 'RECEIVED', received_at = NOW() WHERE upload_id = ? AND chunk_index = ?`,
    [uploadId, chunkIndex]
  );
}

async function getReceivedChunkIndices(uploadId) {
  const [rows] = await db.execute(`SELECT chunk_index FROM chunks WHERE upload_id = ? AND status = 'RECEIVED'`, [uploadId]);
  return rows.map(r => r.chunk_index);
}

async function countReceived(uploadId) {
  const [rows] = await db.execute(`SELECT COUNT(*) AS c FROM chunks WHERE upload_id = ? AND status = 'RECEIVED'`, [uploadId]);
  return rows[0].c;
}

module.exports = { initChunks, setChunkReceived, getReceivedChunkIndices, countReceived };
