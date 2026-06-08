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

router.get('/', authenticateToken, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT payments.*,
              clients.first_name AS client_first_name,
              clients.last_name AS client_last_name,
              client_appointments.appointment_date
       FROM payments
       LEFT JOIN client_appointments ON client_appointments.id = payments.appointment_id
       LEFT JOIN clients ON clients.id = client_appointments.client_id
       ORDER BY payments.created_at DESC`
    );

    return res.json(result.rows);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати оплати' });
  }
});

router.post('/', authenticateToken, async (req, res) => {
  try {
    const appointmentId = req.body.appointment_id;
    const amount = number(req.body.amount);
    const paymentMethod = text(req.body.payment_method) || 'card';
    const status = text(req.body.status) || 'paid';

    if (!appointmentId || amount <= 0) {
      return res.status(400).json({ error: 'Потрібні прийом і сума оплати' });
    }

    const result = await db.query(
      `INSERT INTO payments (appointment_id, amount, payment_method, paid_at, status)
       VALUES ($1, $2, $3, CASE WHEN $4 = 'paid' THEN now() ELSE NULL END, $4)
       RETURNING *`,
      [appointmentId, amount, paymentMethod, status]
    );

    if (status !== 'paid') {
      await db.query(
        `INSERT INTO notifications (client_id, appointment_id, type, message, scheduled_at)
         SELECT client_id, id, 'payment_reminder', 'Нагадування про неоплачену послугу', now()
         FROM client_appointments
         WHERE id = $1`,
        [appointmentId]
      );
    }

    return res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося створити оплату' });
  }
});

module.exports = router;
