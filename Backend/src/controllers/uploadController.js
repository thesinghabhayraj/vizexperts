const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { createUpload, findUploadByFilenameAndSize, getUploadById, setUploadStatus } = require('../models/uploadModel');
const { initChunks, setChunkReceived, getReceivedChunkIndices, countReceived } = require('../models/chunkModel');
const storageService = require('../services/storageService');
const db = require('../db');

const upload = multer({ storage: multer.memoryStorage(), limits: { fieldSize: 10 * 1024 * 1024 } });

async function initHandler(req, res) {
  try {
    const { filename, total_size } = req.body;
    if (!filename || !total_size) return res.status(400).json({ error: 'filename and total_size required' });
    const totalChunks = Math.ceil(Number(total_size) / (5 * 1024 * 1024));
    let uploadRow = await findUploadByFilenameAndSize(filename, total_size);
    let uploadId;
    if (!uploadRow) {
      uploadId = await createUpload({ filename, total_size, total_chunks: totalChunks });
      await initChunks(uploadId, totalChunks);
    } else {
      uploadId = uploadRow.id;
      // ensure chunk records exist (idempotent)
      await initChunks(uploadId, uploadRow.total_chunks);
    }
    const received = await getReceivedChunkIndices(uploadId);
    res.json({ uploadId, receivedChunks: received });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'init error' });
  }
}

async function chunkHandler(req, res) {
  // expects multipart form: uploadId, chunkIndex, file
  try {
    const uploadId = req.body.uploadId;
    const chunkIndex = Number(req.body.chunkIndex);
    const fileBuf = req.file ? req.file.buffer : null;
    if (!uploadId || isNaN(chunkIndex) || !fileBuf) return res.status(400).json({ error: 'missing params' });

    // check if chunk already received
    const [rows] = await db.execute(`SELECT status FROM chunks WHERE upload_id = ? AND chunk_index = ?`, [uploadId, chunkIndex]);
    if (rows.length && rows[0].status === 'RECEIVED') {
      return res.json({ ok: true, already: true });
    }

    // get upload info
    const uploadRow = await getUploadById(uploadId);
    if (!uploadRow) return res.status(404).json({ error: 'upload not found' });

    // write chunk to correct offset
    await storageService.writeChunkAtOffset(uploadRow, chunkIndex, fileBuf);

    // mark DB chunk received
    await setChunkReceived(uploadId, chunkIndex);

    // check finalize condition
    const totalGot = await countReceived(uploadId);
    if (totalGot === uploadRow.total_chunks) {
      // finalize (asynchronous): call finalizeIfComplete
      try {
        const result = await storageService.finalizeIfComplete(uploadRow);
        if (result) {
          return res.json({ ok: true, finalized: true, final_hash: result.final_hash, entries: result.entries });
        }
      } catch (err) {
        console.error('finalize error', err);
      }
    }

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'chunk upload error' });
  }
}

async function completeHandler(req, res) {
  try {
    const { uploadId } = req.body;
    const uploadRow = await getUploadById(uploadId);
    if (!uploadRow) return res.status(404).json({ error: 'upload not found' });
    const result = await storageService.finalizeIfComplete(uploadRow);
    if (result) {
      return res.json({ ok: true, final_hash: result.final_hash, entries: result.entries });
    } else {
      return res.json({ ok: true, message: 'not ready' });
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'complete error' });
  }
}

async function statusHandler(req, res) {
  try {
    const uploadId = req.query.uploadId;
    if (!uploadId) return res.status(400).json({ error: 'uploadId required' });
    const received = await getReceivedChunkIndices(uploadId);
    // also optionally list errored chunks:
    const [errRows] = await db.execute(`SELECT chunk_index FROM chunks WHERE upload_id = ? AND status = 'ERROR'`, [uploadId]);
    const errored = errRows.map(r => r.chunk_index);
    res.json({ receivedChunks: received, erroredChunks: errored });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'status error' });
  }
}

module.exports = { initHandler, chunkHandler, completeHandler, statusHandler, uploadMiddleware: upload.single('file') };
