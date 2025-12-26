const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const yauzl = require('yauzl');
const db = require('../db');
const { setUploadStatus } = require('../models/uploadModel');

const UPLOAD_DIR = process.env.UPLOAD_DIR || '/app/data/uploads';

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const CHUNK_SIZE = 5 * 1024 * 1024;

async function ensureUploadFile(upload) {
  const out = path.join(UPLOAD_DIR, `${upload.id}_${upload.filename}`);
  // create sparse/truncated file of total_size if not exists
  try {
    if (!fs.existsSync(out)) {
      const fd = await fs.promises.open(out, 'w');
      await fd.truncate(upload.total_size);
      await fd.close();
    }
  } catch (err) {
    console.error('error ensuring file', err);
  }
  return out;
}

async function writeChunkAtOffset(upload, chunkIndex, buffer) {
  const filePath = await ensureUploadFile(upload);
  const offset = chunkIndex * CHUNK_SIZE;
  const fh = await fs.promises.open(filePath, 'r+');
  try {
    await fh.write(buffer, 0, buffer.length, offset); // write at offset
  } finally {
    await fh.close();
  }
  return filePath;
}

function computeSha256(filePath) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath);
    rs.on('data', (b) => h.update(b));
    rs.on('end', () => resolve(h.digest('hex')));
    rs.on('error', (e) => reject(e));
  });
}

function listTopLevelZipEntries(filePath) {
  return new Promise((resolve, reject) => {
    const entries = [];
    yauzl.open(filePath, { lazyEntries: true }, (err, zipfile) => {
      if (err) return reject(err);
      zipfile.readEntry();
      zipfile.on('entry', (entry) => {
        // top-level: no slash in the name or only one part
        const name = entry.fileName;
        if (!name.includes('/')) entries.push(name);
        else {
          const parts = name.split('/');
          if (parts.length === 2 && parts[1] === '') {
            // top level directory; treat directory name
            entries.push(parts[0] + '/');
          } else if (parts.length === 1) {
            entries.push(name);
          } else {
            // skip deeper files
          }
        }
        zipfile.readEntry();
      });
      zipfile.on('end', () => resolve(entries));
      zipfile.on('error', (e) => reject(e));
    });
  });
}

async function finalizeIfComplete(upload) {
  // check DB if all chunks received; if yes, process
  const [rows] = await db.execute(`SELECT total_chunks, status FROM uploads WHERE id = ?`, [upload.id]);
  if (!rows.length) return null;
  const totalChunks = rows[0].total_chunks;
  const status = rows[0].status;
  const [countRows] = await db.execute(`SELECT COUNT(*) AS got FROM chunks WHERE upload_id = ? AND status = 'RECEIVED'`, [upload.id]);
  const got = countRows[0].got;

  if (got === totalChunks && status === 'UPLOADING') {
    // set status to PROCESSING only once (atomic check)
    const [res] = await db.execute(`UPDATE uploads SET status = 'PROCESSING' WHERE id = ? AND status = 'UPLOADING'`, [upload.id]);
    if (res.affectedRows === 0) {
      // someone else is finalizing
      return null;
    }

    const filePath = path.join(UPLOAD_DIR, `${upload.id}_${upload.filename}`);
    try {
      // compute hash
      const hash = await computeSha256(filePath);
      // list top-level zip entries
      const entries = await listTopLevelZipEntries(filePath);
      // mark completed
      await setUploadStatus(upload.id, 'COMPLETED', hash);
      return { final_hash: hash, entries };
    } catch (err) {
      console.error('finalize error', err);
      await setUploadStatus(upload.id, 'FAILED', null);
      throw err;
    }
  }
  return null;
}

module.exports = { writeChunkAtOffset, ensureUploadFile, computeSha256, listTopLevelZipEntries, finalizeIfComplete, UPLOAD_DIR };
