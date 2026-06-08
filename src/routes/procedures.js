const express = require('express');
const db = require('../db');
const { authenticateToken } = require('./auth');

const router = express.Router();

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

router.get('/categories', authenticateToken, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT id, name, created_at FROM procedure_categories ORDER BY name'
    );
    return res.json(result.rows);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати категорії послуг' });
  }
});

router.get('/', authenticateToken, async (req, res) => {
  try {
    const search = `%${text(req.query.search)}%`;
    const result = await db.query(
      `SELECT procedures.*, procedure_categories.name AS category
       FROM procedures
       LEFT JOIN procedure_categories ON procedure_categories.id = procedures.category_id
       WHERE $1 = '%%'
          OR procedures.name ILIKE $1
          OR procedure_categories.name ILIKE $1
       ORDER BY procedures.is_active DESC, procedure_categories.name, procedures.name`,
      [search]
    );

    return res.json(result.rows);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати послуги' });
  }
});

router.post('/', authenticateToken, async (req, res) => {
  try {
    const name = text(req.body.name);
    const categoryId = req.body.category_id || null;
    const price = number(req.body.price);
    const duration = number(req.body.duration, 30);
    const description = text(req.body.description) || null;

    if (!name) {
      return res.status(400).json({ error: 'Назва послуги обовʼязкова' });
    }

    const result = await db.query(
      `INSERT INTO procedures (category_id, name, price, duration, description)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [categoryId, name, price, duration, description]
    );

    return res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося створити послугу' });
  }
});

router.post('/appointment/:appointmentId', authenticateToken, async (req, res) => {
  try {
    const procedureId = req.body.procedure_id;
    const quantity = number(req.body.quantity, 1);

    if (!procedureId) {
      return res.status(400).json({ error: 'Потрібно обрати послугу' });
    }

    const procedureResult = await db.query(
      'SELECT price FROM procedures WHERE id = $1 LIMIT 1',
      [procedureId]
    );

    if (procedureResult.rows.length === 0) {
      return res.status(404).json({ error: 'Послугу не знайдено' });
    }

    const price = number(req.body.price, Number(procedureResult.rows[0].price));
    const result = await db.query(
      `INSERT INTO client_appointment_procedures
         (appointment_id, procedure_id, quantity, price)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [req.params.appointmentId, procedureId, quantity, price]
    );

    return res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося додати послугу до візиту' });
  }
});

router.get('/appointment/:appointmentId', authenticateToken, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT client_appointment_procedures.*, procedures.name AS procedure_name
       FROM client_appointment_procedures
       LEFT JOIN procedures ON procedures.id = client_appointment_procedures.procedure_id
       WHERE appointment_id = $1
       ORDER BY client_appointment_procedures.created_at DESC`,
      [req.params.appointmentId]
    );

    return res.json(result.rows);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати послуги візиту' });
  }
});

module.exports = router;
