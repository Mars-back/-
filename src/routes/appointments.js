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

function dateKey(value) {
  return String(value || '').slice(0, 10);
}

function timeKey(value) {
  return String(value || '').slice(0, 5);
}

async function hasTimeConflict({ specialistId, date, startTime, endTime, appointmentId = null }) {
  const result = await db.query(
    `SELECT id
     FROM client_appointments
     WHERE specialist_id = $1
       AND appointment_date = $2
       AND status <> 'cancelled'
       AND ($5::int IS NULL OR id <> $5)
       AND start_time < $4
       AND end_time > $3
     LIMIT 1`,
    [specialistId, date, startTime, endTime, appointmentId]
  );

  return result.rows.length > 0;
}

async function isWithinWorkingTime({ specialistId, date, startTime, endTime }) {
  const result = await db.query(
    `SELECT
       EXISTS (
         SELECT 1
         FROM specialist_schedules
         WHERE specialist_id = $1 AND work_date = $2
       ) AS has_schedule,
       EXISTS (
         SELECT 1
         FROM specialist_schedules
         WHERE specialist_id = $1
           AND work_date = $2
           AND is_available = true
           AND start_time <= $3
           AND end_time >= $4
       ) AS is_available`,
    [specialistId, date, startTime, endTime]
  );

  return !result.rows[0].has_schedule || result.rows[0].is_available;
}

async function createScheduleChangeNotification({ clientId, appointmentId, appointmentDate, startTime, endTime }) {
  await db.query(
    `INSERT INTO notifications (client_id, appointment_id, type, message, scheduled_at)
     VALUES ($1, $2, 'schedule_changed', $3, now())`,
    [
      clientId,
      appointmentId,
      `Зміна у розкладі прийому: ${dateKey(appointmentDate)} ${timeKey(startTime)}-${timeKey(endTime)}`,
    ]
  );
}

router.get('/', authenticateToken, async (req, res) => {
  try {
    const date = nullable(req.query.date);
    const search = `%${text(req.query.search)}%`;

    const result = await db.query(
      `SELECT client_appointments.*,
              clients.first_name AS client_first_name,
              clients.last_name AS client_last_name,
              clients.phone AS client_phone,
              specialists.first_name AS specialist_first_name,
              specialists.last_name AS specialist_last_name,
              specializations.name AS specialization,
              COALESCE(SUM(client_appointment_procedures.price * client_appointment_procedures.quantity), 0) AS services_total,
              COALESCE(SUM(payments.amount), 0) AS paid_total
       FROM client_appointments
       LEFT JOIN clients ON clients.id = client_appointments.client_id
       LEFT JOIN specialists ON specialists.id = client_appointments.specialist_id
       LEFT JOIN specializations ON specializations.id = specialists.specialization_id
       LEFT JOIN client_appointment_procedures ON client_appointment_procedures.appointment_id = client_appointments.id
       LEFT JOIN payments ON payments.appointment_id = client_appointments.id AND payments.status = 'paid'
       WHERE ($1::date IS NULL OR client_appointments.appointment_date = $1)
         AND ($2 = '%%'
              OR CONCAT_WS(' ', clients.last_name, clients.first_name) ILIKE $2
              OR CONCAT_WS(' ', specialists.last_name, specialists.first_name) ILIKE $2
              OR client_appointments.status ILIKE $2)
       GROUP BY client_appointments.id, clients.id, specialists.id, specializations.id
       ORDER BY client_appointments.appointment_date DESC, client_appointments.start_time DESC`,
      [date, search]
    );

    return res.json(result.rows);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати записи' });
  }
});

router.post('/', authenticateToken, async (req, res) => {
  const client = await db.pool.connect();

  try {
    const clientId = req.body.client_id;
    const specialistId = req.body.specialist_id;
    const appointmentDate = nullable(req.body.appointment_date);
    const startTime = nullable(req.body.start_time);
    const endTime = nullable(req.body.end_time);
    const reason = nullable(req.body.reason);

    if (!clientId || !specialistId || !appointmentDate || !startTime || !endTime) {
      return res.status(400).json({ error: 'Пацієнт, лікар, дата і час обовʼязкові' });
    }

    if (!(await isWithinWorkingTime({ specialistId, date: appointmentDate, startTime, endTime }))) {
      return res.status(409).json({ error: 'Обраний час не входить у графік роботи лікаря' });
    }

    if (await hasTimeConflict({ specialistId, date: appointmentDate, startTime, endTime })) {
      return res.status(409).json({ error: 'Цей час у лікаря вже зайнятий' });
    }

    await client.query('BEGIN');

    const result = await client.query(
      `INSERT INTO client_appointments
         (client_id, specialist_id, appointment_date, start_time, end_time, reason, created_account_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [clientId, specialistId, appointmentDate, startTime, endTime, reason, req.user.accountId]
    );

    await client.query(
      `INSERT INTO notifications (client_id, appointment_id, type, message, scheduled_at)
       VALUES (
         $1,
         $2,
         'appointment_reminder',
         'Нагадування про запланований прийом',
         ($3::date + $4::time - INTERVAL '1 hour')
       )`,
      [clientId, result.rows[0].id, appointmentDate, startTime]
    );

    await client.query('COMMIT');
    return res.status(201).json(result.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося створити запис' });
  } finally {
    client.release();
  }
});

router.put('/:id', authenticateToken, async (req, res) => {
  try {
    const clientId = req.body.client_id;
    const specialistId = req.body.specialist_id;
    const appointmentDate = nullable(req.body.appointment_date);
    const startTime = nullable(req.body.start_time);
    const endTime = nullable(req.body.end_time);
    const status = nullable(req.body.status) || 'scheduled';
    const reason = nullable(req.body.reason);

    const currentResult = await db.query(
      'SELECT * FROM client_appointments WHERE id = $1 LIMIT 1',
      [req.params.id]
    );

    if (currentResult.rows.length === 0) {
      return res.status(404).json({ error: 'Запис не знайдено' });
    }

    if (!clientId || !specialistId || !appointmentDate || !startTime || !endTime) {
      return res.status(400).json({ error: 'Пацієнт, лікар, дата і час обовʼязкові' });
    }

    if (!(await isWithinWorkingTime({ specialistId, date: appointmentDate, startTime, endTime }))) {
      return res.status(409).json({ error: 'Обраний час не входить у графік роботи лікаря' });
    }

    if (await hasTimeConflict({
      specialistId,
      date: appointmentDate,
      startTime,
      endTime,
      appointmentId: Number(req.params.id),
    })) {
      return res.status(409).json({ error: 'Цей час у лікаря вже зайнятий' });
    }

    const result = await db.query(
      `UPDATE client_appointments
       SET client_id = $1, specialist_id = $2, appointment_date = $3,
           start_time = $4, end_time = $5, status = $6, reason = $7
       WHERE id = $8
       RETURNING *`,
      [clientId, specialistId, appointmentDate, startTime, endTime, status, reason, req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Запис не знайдено' });
    }

    const previous = currentResult.rows[0];
    const updated = result.rows[0];
    const scheduleChanged =
      dateKey(previous.appointment_date) !== dateKey(updated.appointment_date) ||
      timeKey(previous.start_time) !== timeKey(updated.start_time) ||
      timeKey(previous.end_time) !== timeKey(updated.end_time) ||
      String(previous.specialist_id) !== String(updated.specialist_id) ||
      previous.status !== updated.status;

    if (scheduleChanged) {
      await createScheduleChangeNotification({
        clientId: updated.client_id,
        appointmentId: updated.id,
        appointmentDate: updated.appointment_date,
        startTime: updated.start_time,
        endTime: updated.end_time,
      });
    }

    return res.json(updated);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося оновити запис' });
  }
});

router.patch('/:id/status', authenticateToken, async (req, res) => {
  try {
    const status = nullable(req.body.status);
    if (!status) {
      return res.status(400).json({ error: 'Статус обовʼязковий' });
    }

    const result = await db.query(
      'UPDATE client_appointments SET status = $1 WHERE id = $2 RETURNING *',
      [status, req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Запис не знайдено' });
    }

    if (status === 'cancelled') {
      await createScheduleChangeNotification({
        clientId: result.rows[0].client_id,
        appointmentId: result.rows[0].id,
        appointmentDate: result.rows[0].appointment_date,
        startTime: result.rows[0].start_time,
        endTime: result.rows[0].end_time,
      });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося змінити статус запису' });
  }
});

module.exports = router;
