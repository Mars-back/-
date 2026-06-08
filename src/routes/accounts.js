const express = require('express');
const bcrypt = require('bcrypt');
const db = require('../db');
const { authenticateToken } = require('./auth');

const router = express.Router();

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeEmail(value) {
  return text(value).toLowerCase();
}

async function getRoleId(roleName) {
  const roleResult = await db.query('SELECT id FROM roles WHERE name = $1 LIMIT 1', [roleName]);
  return roleResult.rows[0]?.id || null;
}

function handleAccountError(res, error, fallbackMessage) {
  console.error(error);

  if (error.code === '23505') {
    return res.status(409).json({ error: 'Такий логін або email вже існує' });
  }

  return res.status(500).json({ error: fallbackMessage });
}

async function requireAdmin(req, res, next) {
  try {
    const result = await db.query(
      `SELECT roles.name AS role
       FROM accounts
       LEFT JOIN roles ON roles.id = accounts.role_id
       WHERE accounts.id = $1 AND accounts.is_active = true
       LIMIT 1`,
      [req.user.accountId]
    );

    if (result.rows[0]?.role !== 'admin') {
      return res.status(403).json({ error: 'Доступ лише для адміністратора' });
    }

    return next();
  } catch (error) {
    return handleAccountError(res, error, 'Не вдалося перевірити права доступу');
  }
}

router.get('/', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT accounts.id, accounts.username, accounts.email, accounts.is_active,
              accounts.role_id, accounts.created_at, accounts.last_login_at,
              roles.name AS role
       FROM accounts
       LEFT JOIN roles ON roles.id = accounts.role_id
       ORDER BY accounts.created_at DESC`
    );

    return res.json(result.rows);
  } catch (error) {
    return handleAccountError(res, error, 'Не вдалося отримати облікові записи');
  }
});

router.get('/roles', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const result = await db.query('SELECT id, name, description FROM roles ORDER BY id');
    return res.json(result.rows);
  } catch (error) {
    return handleAccountError(res, error, 'Не вдалося отримати ролі');
  }
});

router.post('/', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const username = text(req.body.username);
    const email = normalizeEmail(req.body.email);
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const roleName = text(req.body.roleName) || 'user';

    if (!username || !email || !password) {
      return res.status(400).json({ error: 'Потрібні логін, email і пароль' });
    }

    const roleId = await getRoleId(roleName);
    const passwordHash = await bcrypt.hash(password, 10);

    const result = await db.query(
      `INSERT INTO accounts (role_id, username, email, password_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING id, username, email, role_id, is_active, created_at`,
      [roleId, username, email, passwordHash]
    );

    return res.status(201).json(result.rows[0]);
  } catch (error) {
    return handleAccountError(res, error, 'Не вдалося створити обліковий запис');
  }
});

router.put('/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const username = text(req.body.username);
    const email = normalizeEmail(req.body.email);
    const roleName = text(req.body.roleName) || 'user';
    const password = typeof req.body.password === 'string' ? req.body.password.trim() : '';
    const isActive = req.body.is_active !== false && req.body.is_active !== 'false';

    if (!username || !email) {
      return res.status(400).json({ error: 'Логін і email обовʼязкові' });
    }

    const roleId = await getRoleId(roleName);

    let result;
    if (password) {
      const passwordHash = await bcrypt.hash(password, 10);
      result = await db.query(
        `UPDATE accounts
         SET role_id = $1, username = $2, email = $3, password_hash = $4, is_active = $5
         WHERE id = $6
         RETURNING id, username, email, role_id, is_active, created_at, last_login_at`,
        [roleId, username, email, passwordHash, isActive, req.params.id]
      );
    } else {
      result = await db.query(
        `UPDATE accounts
         SET role_id = $1, username = $2, email = $3, is_active = $4
         WHERE id = $5
         RETURNING id, username, email, role_id, is_active, created_at, last_login_at`,
        [roleId, username, email, isActive, req.params.id]
      );
    }

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Обліковий запис не знайдено' });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    return handleAccountError(res, error, 'Не вдалося оновити обліковий запис');
  }
});

router.patch('/:id/status', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const result = await db.query(
      'UPDATE accounts SET is_active = $1 WHERE id = $2 RETURNING id, username, email, is_active',
      [Boolean(req.body.is_active), req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Обліковий запис не знайдено' });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    return handleAccountError(res, error, 'Не вдалося змінити статус облікового запису');
  }
});

module.exports = router;
