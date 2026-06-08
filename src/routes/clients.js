const express = require('express');
const db = require('../db');
const { authenticateToken } = require('./auth');

const router = express.Router();

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function nullable(value) {
  const normalized = text(value);
  return normalized || null;
}

router.get('/', authenticateToken, async (req, res) => {
  try {
    const search = `%${text(req.query.search)}%`;
    const result = await db.query(
      `SELECT clients.id, clients.first_name, clients.last_name, clients.middle_name,
              clients.birth_date, clients.gender, clients.phone, clients.email,
              clients.address, clients.card_number, clients.created_at,
              medical_records.id AS medical_record_id,
              COUNT(client_appointments.id)::int AS appointments_count
       FROM clients
       LEFT JOIN medical_records ON medical_records.client_id = clients.id
       LEFT JOIN client_appointments ON client_appointments.client_id = clients.id
       WHERE $1 = '%%'
          OR CONCAT_WS(' ', clients.last_name, clients.first_name, clients.middle_name) ILIKE $1
          OR clients.id::text ILIKE $1
          OR clients.phone ILIKE $1
          OR clients.email ILIKE $1
          OR clients.card_number ILIKE $1
       GROUP BY clients.id, medical_records.id
       ORDER BY clients.created_at DESC`,
      [search]
    );

    return res.json(result.rows);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати пацієнтів' });
  }
});

router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const clientResult = await db.query(
      `SELECT clients.*, medical_records.id AS medical_record_id
       FROM clients
       LEFT JOIN medical_records ON medical_records.client_id = clients.id
       WHERE clients.id = $1
       LIMIT 1`,
      [req.params.id]
    );

    if (clientResult.rows.length === 0) {
      return res.status(404).json({ error: 'Пацієнта не знайдено' });
    }

    const appointments = await db.query(
      `SELECT client_appointments.*, specialists.first_name AS specialist_first_name,
              specialists.last_name AS specialist_last_name,
              specializations.name AS specialization
       FROM client_appointments
       LEFT JOIN specialists ON specialists.id = client_appointments.specialist_id
       LEFT JOIN specializations ON specializations.id = specialists.specialization_id
       WHERE client_appointments.client_id = $1
       ORDER BY appointment_date DESC, start_time DESC`,
      [req.params.id]
    );

    return res.json({
      client: clientResult.rows[0],
      appointments: appointments.rows,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати картку пацієнта' });
  }
});

router.post('/', authenticateToken, async (req, res) => {
  const client = await db.pool.connect();

  try {
    await client.query('BEGIN');

    const firstName = text(req.body.first_name);
    const lastName = text(req.body.last_name);
    const middleName = nullable(req.body.middle_name);
    const birthDate = nullable(req.body.birth_date);
    const gender = nullable(req.body.gender);
    const phone = nullable(req.body.phone);
    const email = nullable(req.body.email);
    const address = nullable(req.body.address);
    const cardNumber = nullable(req.body.card_number) || `CARD-${Date.now()}`;

    if (!firstName || !lastName) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Імʼя та прізвище пацієнта обовʼязкові' });
    }

    const result = await client.query(
      `INSERT INTO clients
         (first_name, last_name, middle_name, birth_date, gender, phone, email, address, card_number)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [firstName, lastName, middleName, birthDate, gender, phone, email, address, cardNumber]
    );

    const recordResult = await client.query(
      'INSERT INTO medical_records (client_id) VALUES ($1) RETURNING id',
      [result.rows[0].id]
    );

    await client.query('COMMIT');
    return res.status(201).json({
      ...result.rows[0],
      medical_record_id: recordResult.rows[0].id,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося створити пацієнта' });
  } finally {
    client.release();
  }
});

router.put('/:id', authenticateToken, async (req, res) => {
  try {
    const firstName = text(req.body.first_name);
    const lastName = text(req.body.last_name);

    if (!firstName || !lastName) {
      return res.status(400).json({ error: 'Імʼя та прізвище пацієнта обовʼязкові' });
    }

    const result = await db.query(
      `UPDATE clients
       SET first_name = $1, last_name = $2, middle_name = $3, birth_date = $4,
           gender = $5, phone = $6, email = $7, address = $8, card_number = $9
       WHERE id = $10
       RETURNING *`,
      [
        firstName,
        lastName,
        nullable(req.body.middle_name),
        nullable(req.body.birth_date),
        nullable(req.body.gender),
        nullable(req.body.phone),
        nullable(req.body.email),
        nullable(req.body.address),
        nullable(req.body.card_number),
        req.params.id,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Пацієнта не знайдено' });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося оновити пацієнта' });
  }
});

module.exports = router;
