const express = require('express');
const db = require('../db');
const { authenticateToken, requireRole } = require('./auth');

const router = express.Router();

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function nullable(value) {
  const normalized = text(value);
  return normalized || null;
}

router.get('/specializations', authenticateToken, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT id, name, description FROM specializations ORDER BY name'
    );
    return res.json(result.rows);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати спеціалізації' });
  }
});

router.post('/specializations', authenticateToken, requireRole('admin'), async (req, res) => {
  try {
    const name = text(req.body.name);
    const description = nullable(req.body.description);

    if (!name) {
      return res.status(400).json({ error: 'Назва спеціалізації обовʼязкова' });
    }

    const result = await db.query(
      `INSERT INTO specializations (name, description)
       VALUES ($1, $2)
       RETURNING id, name, description`,
      [name, description]
    );

    return res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося створити спеціалізацію' });
  }
});

router.get('/', authenticateToken, async (req, res) => {
  try {
    const search = `%${text(req.query.search)}%`;
    const result = await db.query(
      `SELECT specialists.id, specialists.first_name, specialists.last_name,
              specialists.middle_name, specialists.phone, specialists.email,
              specialists.is_active, specializations.name AS specialization,
              specializations.id AS specialization_id
       FROM specialists
       LEFT JOIN specializations ON specializations.id = specialists.specialization_id
       WHERE $1 = '%%'
          OR CONCAT_WS(' ', specialists.last_name, specialists.first_name, specialists.middle_name) ILIKE $1
          OR specialists.phone ILIKE $1
          OR specialists.email ILIKE $1
          OR specializations.name ILIKE $1
       ORDER BY specialists.is_active DESC, specialists.last_name, specialists.first_name`,
      [search]
    );

    return res.json(result.rows);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати персонал' });
  }
});

router.get('/schedules', authenticateToken, async (req, res) => {
  try {
    const specialistId = req.query.specialist_id || null;
    const from = req.query.from || null;
    const to = req.query.to || null;

    const result = await db.query(
      `SELECT specialist_schedules.*,
              specialists.first_name AS specialist_first_name,
              specialists.last_name AS specialist_last_name
       FROM specialist_schedules
       LEFT JOIN specialists ON specialists.id = specialist_schedules.specialist_id
       WHERE ($1::int IS NULL OR specialist_schedules.specialist_id = $1)
         AND ($2::date IS NULL OR specialist_schedules.work_date >= $2)
         AND ($3::date IS NULL OR specialist_schedules.work_date <= $3)
       ORDER BY specialist_schedules.work_date, specialist_schedules.start_time`,
      [specialistId, from, to]
    );

    return res.json(result.rows);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати розклад лікарів' });
  }
});

router.post('/schedules', authenticateToken, requireRole('admin', 'registrar'), async (req, res) => {
  try {
    const specialistId = req.body.specialist_id;
    const workDate = nullable(req.body.work_date);
    const startTime = nullable(req.body.start_time);
    const endTime = nullable(req.body.end_time);
    const isAvailable = req.body.is_available !== false && req.body.is_available !== 'false';

    if (!specialistId || !workDate || !startTime || !endTime) {
      return res.status(400).json({ error: 'Лікар, дата, початок і кінець роботи обовʼязкові' });
    }

    if (startTime >= endTime) {
      return res.status(400).json({ error: 'Кінець роботи має бути пізніше початку' });
    }

    const result = await db.query(
      `INSERT INTO specialist_schedules
         (specialist_id, work_date, start_time, end_time, is_available)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [specialistId, workDate, startTime, endTime, isAvailable]
    );

    return res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося створити розклад лікаря' });
  }
});

router.delete('/schedules/:id', authenticateToken, requireRole('admin', 'registrar'), async (req, res) => {
  try {
    const result = await db.query(
      'DELETE FROM specialist_schedules WHERE id = $1 RETURNING id',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Запис розкладу не знайдено' });
    }

    return res.json({ message: 'Розклад видалено' });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося видалити розклад лікаря' });
  }
});

router.post('/', authenticateToken, requireRole('admin'), async (req, res) => {
  try {
    const firstName = text(req.body.first_name);
    const lastName = text(req.body.last_name);
    const middleName = nullable(req.body.middle_name);
    const phone = nullable(req.body.phone);
    const email = nullable(req.body.email);
    const specializationId = req.body.specialization_id || null;

    if (!firstName || !lastName) {
      return res.status(400).json({ error: 'Імʼя та прізвище лікаря обовʼязкові' });
    }

    const result = await db.query(
      `INSERT INTO specialists
         (specialization_id, first_name, last_name, middle_name, phone, email)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [specializationId, firstName, lastName, middleName, phone, email]
    );

    return res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося створити лікаря' });
  }
});

router.put('/:id', authenticateToken, requireRole('admin'), async (req, res) => {
  try {
    const firstName = text(req.body.first_name);
    const lastName = text(req.body.last_name);
    const middleName = nullable(req.body.middle_name);
    const phone = nullable(req.body.phone);
    const email = nullable(req.body.email);
    const specializationId = req.body.specialization_id || null;
    const isActive = req.body.is_active !== false;

    if (!firstName || !lastName) {
      return res.status(400).json({ error: 'Імʼя та прізвище лікаря обовʼязкові' });
    }

    const result = await db.query(
      `UPDATE specialists
       SET specialization_id = $1, first_name = $2, last_name = $3,
           middle_name = $4, phone = $5, email = $6, is_active = $7
       WHERE id = $8
       RETURNING *`,
      [specializationId, firstName, lastName, middleName, phone, email, isActive, req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Лікаря не знайдено' });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося оновити лікаря' });
  }
});

router.patch('/:id/status', authenticateToken, requireRole('admin'), async (req, res) => {
  try {
    const result = await db.query(
      'UPDATE specialists SET is_active = $1 WHERE id = $2 RETURNING *',
      [Boolean(req.body.is_active), req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Лікаря не знайдено' });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося змінити статус лікаря' });
  }
});

module.exports = router;
