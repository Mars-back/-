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

router.get('/', authenticateToken, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT notifications.*,
              clients.first_name AS client_first_name,
              clients.last_name AS client_last_name,
              client_appointments.appointment_date,
              client_appointments.start_time
       FROM notifications
       LEFT JOIN clients ON clients.id = notifications.client_id
       LEFT JOIN client_appointments ON client_appointments.id = notifications.appointment_id
       ORDER BY notifications.created_at DESC`
    );

    return res.json(result.rows);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати сповіщення' });
  }
});

router.post('/', authenticateToken, async (req, res) => {
  try {
    const clientId = req.body.client_id || null;
    const appointmentId = req.body.appointment_id || null;
    const type = nullable(req.body.type) || 'custom';
    const message = nullable(req.body.message);
    const scheduledAt = nullable(req.body.scheduled_at);

    if (!clientId || !message) {
      return res.status(400).json({ error: 'Пацієнт і повідомлення обовʼязкові' });
    }

    const result = await db.query(
      `INSERT INTO notifications
         (client_id, appointment_id, type, message, scheduled_at)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [clientId, appointmentId, type, message, scheduledAt]
    );

    return res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося створити сповіщення' });
  }
});

router.post('/generate-unpaid', authenticateToken, requireRole('admin', 'registrar'), async (req, res) => {
  try {
    const result = await db.query(
      `WITH appointment_totals AS (
         SELECT client_appointments.id AS appointment_id,
                client_appointments.client_id,
                client_appointments.appointment_date,
                COALESCE(SUM(client_appointment_procedures.price * client_appointment_procedures.quantity), 0) AS services_total,
                COALESCE((
                  SELECT SUM(payments.amount)
                  FROM payments
                  WHERE payments.appointment_id = client_appointments.id
                    AND payments.status = 'paid'
                ), 0) AS paid_total
         FROM client_appointments
         LEFT JOIN client_appointment_procedures
           ON client_appointment_procedures.appointment_id = client_appointments.id
         WHERE client_appointments.status <> 'cancelled'
         GROUP BY client_appointments.id
       )
       INSERT INTO notifications (client_id, appointment_id, type, message, scheduled_at)
       SELECT client_id,
              appointment_id,
              'payment_reminder',
              'Нагадування про неоплачені послуги. До сплати: ' || (services_total - paid_total)::text,
              now()
       FROM appointment_totals
       WHERE services_total > paid_total
         AND NOT EXISTS (
           SELECT 1
           FROM notifications
           WHERE notifications.appointment_id = appointment_totals.appointment_id
             AND notifications.type = 'payment_reminder'
             AND notifications.status = 'pending'
         )
       RETURNING *`
    );

    return res.status(201).json({
      created: result.rowCount,
      notifications: result.rows,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося сформувати сповіщення про неоплачені послуги' });
  }
});

router.patch('/:id/sent', authenticateToken, async (req, res) => {
  try {
    const result = await db.query(
      `UPDATE notifications
       SET status = 'sent', sent_at = now()
       WHERE id = $1
       RETURNING *`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Сповіщення не знайдено' });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося оновити сповіщення' });
  }
});

module.exports = router;
