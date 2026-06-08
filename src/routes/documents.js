const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('../db');
const { authenticateToken } = require('./auth');

const router = express.Router();
const uploadDir = process.env.UPLOAD_DIR || 'uploads';

fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safeName}`);
  },
});

const upload = multer({ storage });

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

router.get('/types', authenticateToken, async (req, res) => {
  try {
    const result = await db.query('SELECT id, name, description FROM document_types ORDER BY name');
    return res.json(result.rows);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати типи документів' });
  }
});

router.get('/', authenticateToken, async (req, res) => {
  try {
    const clientId = req.query.client_id || null;
    const result = await db.query(
      `SELECT documents.*, document_types.name AS document_type
       FROM documents
       LEFT JOIN document_types ON document_types.id = documents.document_type_id
       WHERE ($1::int IS NULL OR documents.client_id = $1)
       ORDER BY documents.created_at DESC`,
      [clientId]
    );

    return res.json(result.rows);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати документи' });
  }
});

router.post('/', authenticateToken, upload.single('file'), async (req, res) => {
  try {
    const clientId = req.body.client_id || null;
    const documentTypeId = req.body.document_type_id || null;
    const appointmentResultId = req.body.appointment_result_id || null;

    if (!clientId || !req.file) {
      return res.status(400).json({ error: 'Потрібні пацієнт і файл' });
    }

    const relativePath = path.join(uploadDir, req.file.filename).replace(/\\/g, '/');
    const result = await db.query(
      `INSERT INTO documents
         (client_id, document_type_id, appointment_result_id, file_name, file_path, created_account_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        clientId,
        documentTypeId,
        appointmentResultId,
        text(req.file.originalname),
        relativePath,
        req.user.accountId,
      ]
    );

    return res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося завантажити документ' });
  }
});

module.exports = router;
