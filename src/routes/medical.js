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

router.get('/diagnoses', authenticateToken, async (req, res) => {
  try {
    const search = `%${text(req.query.search)}%`;
    const result = await db.query(
      `SELECT id, code, name, description
       FROM diagnoses
       WHERE $1 = '%%' OR code ILIKE $1 OR name ILIKE $1
       ORDER BY code`,
      [search]
    );

    return res.json(result.rows);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати діагнози' });
  }
});

router.get('/client/:clientId', authenticateToken, async (req, res) => {
  try {
    const recordResult = await db.query(
      'SELECT id, client_id, created_at FROM medical_records WHERE client_id = $1 LIMIT 1',
      [req.params.clientId]
    );

    const visits = await db.query(
      `SELECT client_appointment_results.*,
              client_appointments.appointment_date,
              client_appointments.start_time,
              specialists.first_name AS specialist_first_name,
              specialists.last_name AS specialist_last_name
       FROM client_appointment_results
       LEFT JOIN client_appointments ON client_appointments.id = client_appointment_results.appointment_id
       LEFT JOIN specialists ON specialists.id = client_appointment_results.specialist_id
       WHERE client_appointments.client_id = $1
       ORDER BY client_appointments.appointment_date DESC, client_appointments.start_time DESC`,
      [req.params.clientId]
    );

    return res.json({
      record: recordResult.rows[0] || null,
      visits: visits.rows,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося отримати медичну картку' });
  }
});

router.post('/results', authenticateToken, async (req, res) => {
  const client = await db.pool.connect();

  try {
    const appointmentId = req.body.appointment_id;
    const complaints = nullable(req.body.complaints);
    const anamnesis = nullable(req.body.anamnesis);
    const conclusion = nullable(req.body.conclusion);
    const diagnosisCode = nullable(req.body.diagnosis_code);
    const diagnosisName = nullable(req.body.diagnosis_name);
    const recommendationText = nullable(req.body.recommendation_text);
    const examinationTitle = nullable(req.body.examination_title);
    const examinationText = nullable(req.body.examination_result);

    if (!appointmentId) {
      return res.status(400).json({ error: 'Потрібно обрати прийом' });
    }

    await client.query('BEGIN');

    const appointmentResult = await client.query(
      `SELECT client_appointments.client_id, client_appointments.specialist_id,
              medical_records.id AS medical_record_id
       FROM client_appointments
       LEFT JOIN medical_records ON medical_records.client_id = client_appointments.client_id
       WHERE client_appointments.id = $1
       LIMIT 1`,
      [appointmentId]
    );

    if (appointmentResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Прийом не знайдено' });
    }

    let medicalRecordId = appointmentResult.rows[0].medical_record_id;
    if (!medicalRecordId) {
      const recordResult = await client.query(
        'INSERT INTO medical_records (client_id) VALUES ($1) RETURNING id',
        [appointmentResult.rows[0].client_id]
      );
      medicalRecordId = recordResult.rows[0].id;
    }

    const result = await client.query(
      `INSERT INTO client_appointment_results
         (appointment_id, medical_record_id, specialist_id, complaints, anamnesis, conclusion)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        appointmentId,
        medicalRecordId,
        appointmentResult.rows[0].specialist_id,
        complaints,
        anamnesis,
        conclusion,
      ]
    );

    const appointmentResultId = result.rows[0].id;

    if (diagnosisCode && diagnosisName) {
      const diagnosis = await client.query(
        `INSERT INTO diagnoses (code, name)
         VALUES ($1, $2)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [diagnosisCode, diagnosisName]
      );

      await client.query(
        `INSERT INTO client_appointment_diagnoses
           (appointment_result_id, diagnosis_id, comment)
         VALUES ($1, $2, $3)`,
        [appointmentResultId, diagnosis.rows[0].id, conclusion]
      );
    }

    if (recommendationText) {
      await client.query(
        `INSERT INTO treatment_recommendations (appointment_result_id, recommendation_text)
         VALUES ($1, $2)`,
        [appointmentResultId, recommendationText]
      );
    }

    if (examinationTitle || examinationText) {
      await client.query(
        `INSERT INTO examination_results
           (appointment_result_id, title, result_text, result_date)
         VALUES ($1, $2, $3, CURRENT_DATE)`,
        [appointmentResultId, examinationTitle || 'Результат обстеження', examinationText]
      );
    }

    await client.query(
      "UPDATE client_appointments SET status = 'completed' WHERE id = $1",
      [appointmentId]
    );

    await client.query('COMMIT');
    return res.status(201).json(result.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(error);
    return res.status(500).json({ error: 'Не вдалося зберегти результат прийому' });
  } finally {
    client.release();
  }
});

module.exports = router;
