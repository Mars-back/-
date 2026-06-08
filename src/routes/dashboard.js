const express = require('express');
const db = require('../db');
const { authenticateToken } = require('./auth');

const router = express.Router();

router.get('/', authenticateToken, async (req, res) => {
  try {
    const [clients, staff, appointmentsToday, unpaid, notifications] = await Promise.all([
      db.query('SELECT COUNT(*)::int AS value FROM clients'),
      db.query('SELECT COUNT(*)::int AS value FROM specialists WHERE is_active = true'),
      db.query(
        `SELECT COUNT(*)::int AS value
         FROM client_appointments
         WHERE appointment_date = CURRENT_DATE AND status <> 'cancelled'`
      ),
      db.query(
        `SELECT COUNT(*)::int AS value
         FROM payments
         WHERE status <> 'paid'`
      ),
      db.query(
        `SELECT COUNT(*)::int AS value
         FROM notifications
         WHERE status = 'pending'`
      ),
    ]);

    const upcoming = await db.query(
      `SELECT client_appointments.id, client_appointments.appointment_date,
              client_appointments.start_time, client_appointments.status,
              clients.first_name AS client_first_name,
              clients.last_name AS client_last_name,
              specialists.first_name AS specialist_first_name,
              specialists.last_name AS specialist_last_name
       FROM client_appointments
       LEFT JOIN clients ON clients.id = client_appointments.client_id
       LEFT JOIN specialists ON specialists.id = client_appointments.specialist_id
       WHERE client_appointments.appointment_date >= CURRENT_DATE
       ORDER BY client_appointments.appointment_date, client_appointments.start_time
       LIMIT 8`
    );

    return res.json({
      metrics: {
        clients: clients.rows[0].value,
        staff: staff.rows[0].value,
        appointments_today: appointmentsToday.rows[0].value,
        unpaid: unpaid.rows[0].value,
        pending_notifications: notifications.rows[0].value,
      },
      upcoming: upcoming.rows,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати дашборд' });
  }
});

module.exports = router;
