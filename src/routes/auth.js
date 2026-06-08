const express = require('express');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../db');

const router = express.Router();

const JWT_SECRET = process.env.JWT_SECRET || 'development_secret';
const isProduction = process.env.NODE_ENV === 'production';
const SESSION_IDLE_MINUTES = Number(process.env.SESSION_IDLE_MINUTES || 15);
const PASSWORD_RESET_MINUTES = Number(process.env.PASSWORD_RESET_MINUTES || 30);

function normalizeText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeEmail(value) {
  return normalizeText(value).toLowerCase();
}

function minutesInterval(minutes) {
  return `${Number(minutes) || 15} minutes`;
}

function sendDatabaseSetupError(res, error, actionName) {
  console.error(error);

  if (error.code === '23505') {
    return res.status(409).json({
      error: 'Користувач із таким username або email вже існує',
    });
  }

  if (error.code === '42501') {
    return res.status(500).json({
      error: 'Немає доступу до таблиць PostgreSQL',
      details: isProduction
        ? undefined
        : 'У pgAdmin від користувача postgres видай clinic_user права на таблиці та sequences у схемі public.',
    });
  }

  if (error.code === '42P01') {
    return res.status(500).json({
      error: 'Таблиці бази даних ще не створені',
      details: isProduction
        ? undefined
        : 'Спочатку виконай schema.sql, потім init-data.sql.',
    });
  }

  return res.status(500).json(
    isProduction
      ? { error: actionName }
      : { error: actionName, details: error.message }
  );
}

router.post('/register', async (req, res) => {
  try {
    const username = normalizeText(req.body.username);
    const email = normalizeEmail(req.body.email);
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const roleName = normalizeText(req.body.roleName) || 'user';

    if (!username || !email || !password) {
      return res.status(400).json({
        error: 'Потрібні username, email і password',
      });
    }

    const existingUser = await db.query(
      'SELECT id FROM accounts WHERE username = $1 OR email = $2 LIMIT 1',
      [username, email]
    );

    if (existingUser.rows.length > 0) {
      return res.status(409).json({
        error: 'Користувач із таким username або email вже існує',
      });
    }

    const roleResult = await db.query(
      'SELECT id FROM roles WHERE name = $1 LIMIT 1',
      [roleName]
    );
    const roleId = roleResult.rows[0]?.id || null;

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await db.query(
      `INSERT INTO accounts (role_id, username, email, password_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING id, username, email, role_id`,
      [roleId, username, email, passwordHash]
    );

    return res.status(201).json({
      user: result.rows[0],
    });
  } catch (error) {
    return sendDatabaseSetupError(res, error, 'Помилка реєстрації');
  }
});

router.post('/password-reset/request', async (req, res) => {
  try {
    const login = normalizeText(req.body.login || req.body.username || req.body.email).toLowerCase();

    if (!login) {
      return res.status(400).json({ error: 'Потрібно вказати логін або email' });
    }

    const accountResult = await db.query(
      `SELECT id, username, email
       FROM accounts
       WHERE (LOWER(username) = $1 OR LOWER(email) = $1)
         AND is_active = true
       LIMIT 1`,
      [login]
    );

    if (accountResult.rows.length === 0) {
      return res.status(404).json({ error: 'Активний користувач не знайдений' });
    }

    const account = accountResult.rows[0];
    const resetToken = crypto.randomBytes(24).toString('hex');

    await db.query(
      'UPDATE password_reset_tokens SET is_used = true WHERE account_id = $1 AND is_used = false',
      [account.id]
    );

    await db.query(
      `INSERT INTO password_reset_tokens (account_id, token, expires_at)
       VALUES ($1, $2, now() + $3::interval)`,
      [account.id, resetToken, minutesInterval(PASSWORD_RESET_MINUTES)]
    );

    return res.json({
      message: 'Код відновлення створено. Для курсового проєкту він показується прямо в системі.',
      resetToken,
      expiresInMinutes: PASSWORD_RESET_MINUTES,
    });
  } catch (error) {
    return sendDatabaseSetupError(res, error, 'Помилка створення коду відновлення');
  }
});

router.post('/password-reset/confirm', async (req, res) => {
  const client = await db.pool.connect();

  try {
    const token = normalizeText(req.body.token);
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!token || password.length < 6) {
      return res.status(400).json({ error: 'Потрібні код відновлення і новий пароль від 6 символів' });
    }

    await client.query('BEGIN');

    const tokenResult = await client.query(
      `SELECT password_reset_tokens.id, password_reset_tokens.account_id
       FROM password_reset_tokens
       JOIN accounts ON accounts.id = password_reset_tokens.account_id
       WHERE password_reset_tokens.token = $1
         AND password_reset_tokens.is_used = false
         AND password_reset_tokens.expires_at > now()
         AND accounts.is_active = true
       LIMIT 1`,
      [token]
    );

    if (tokenResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Код відновлення недійсний або прострочений' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    await client.query(
      'UPDATE accounts SET password_hash = $1 WHERE id = $2',
      [passwordHash, tokenResult.rows[0].account_id]
    );
    await client.query(
      'UPDATE password_reset_tokens SET is_used = true WHERE id = $1',
      [tokenResult.rows[0].id]
    );
    await client.query(
      'UPDATE user_sessions SET is_active = false WHERE account_id = $1',
      [tokenResult.rows[0].account_id]
    );

    await client.query('COMMIT');
    return res.json({ message: 'Пароль оновлено. Тепер можна увійти з новим паролем.' });
  } catch (error) {
    await client.query('ROLLBACK');
    return sendDatabaseSetupError(res, error, 'Помилка відновлення пароля');
  } finally {
    client.release();
  }
});

router.post('/login', async (req, res) => {
  try {
    const login = normalizeText(req.body.login || req.body.username || req.body.email).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!login || !password) {
      return res.status(400).json({
        error: 'Потрібні логін і пароль',
      });
    }

    const result = await db.query(
      `SELECT accounts.id, accounts.username, accounts.email, accounts.password_hash, roles.name AS role
       FROM accounts
       LEFT JOIN roles ON roles.id = accounts.role_id
       WHERE (LOWER(accounts.username) = $1 OR LOWER(accounts.email) = $1)
         AND accounts.is_active = true
       LIMIT 1`,
      [login]
    );

    const account = result.rows[0];
    if (!account) {
      return res.status(401).json({ error: 'Невірні дані для входу' });
    }

    const passwordMatch = await bcrypt.compare(password, account.password_hash);
    if (!passwordMatch) {
      return res.status(401).json({ error: 'Невірні дані для входу' });
    }

    const token = jwt.sign(
      { accountId: account.id, email: account.email },
      JWT_SECRET,
      { expiresIn: '4h' }
    );

    await db.query('UPDATE accounts SET last_login_at = now() WHERE id = $1', [account.id]);
    await db.query(
      `INSERT INTO user_sessions (account_id, session_token, expires_at)
       VALUES ($1, $2, now() + $3::interval)`,
      [account.id, token, minutesInterval(SESSION_IDLE_MINUTES)]
    );

    return res.json({
      token,
      account: {
        id: account.id,
        username: account.username,
        email: account.email,
        role: account.role,
      },
    });
  } catch (error) {
    return sendDatabaseSetupError(res, error, 'Помилка авторизації');
  }
});

router.get('/me', authenticateToken, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT accounts.id, accounts.username, accounts.email, accounts.is_active,
              roles.name AS role, accounts.last_login_at
       FROM accounts
       LEFT JOIN roles ON roles.id = accounts.role_id
       WHERE accounts.id = $1
       LIMIT 1`,
      [req.user.accountId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Користувача не знайдено' });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    return sendDatabaseSetupError(res, error, 'Помилка отримання профілю');
  }
});

router.post('/logout', authenticateToken, async (req, res) => {
  try {
    await db.query(
      'UPDATE user_sessions SET is_active = false WHERE session_token = $1',
      [req.user.sessionToken]
    );

    return res.json({ message: 'Вихід виконано' });
  } catch (error) {
    return sendDatabaseSetupError(res, error, 'Помилка виходу із системи');
  }
});

function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Токен не надано' });
  }

  return jwt.verify(token, JWT_SECRET, async (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Токен недійсний' });
    }

    try {
      const sessionResult = await db.query(
        `SELECT user_sessions.id, user_sessions.account_id,
                accounts.email, accounts.is_active, roles.name AS role
         FROM user_sessions
         JOIN accounts ON accounts.id = user_sessions.account_id
         LEFT JOIN roles ON roles.id = accounts.role_id
         WHERE user_sessions.session_token = $1
           AND user_sessions.account_id = $2
           AND user_sessions.is_active = true
           AND accounts.is_active = true
           AND (user_sessions.expires_at IS NULL OR user_sessions.expires_at > now())
         LIMIT 1`,
        [token, user.accountId]
      );

      if (sessionResult.rows.length === 0) {
        return res.status(403).json({ error: 'Сесію завершено через неактивність. Увійдіть ще раз.' });
      }

      await db.query(
        `UPDATE user_sessions
         SET last_activity_at = now(), expires_at = now() + $2::interval
         WHERE id = $1`,
        [sessionResult.rows[0].id, minutesInterval(SESSION_IDLE_MINUTES)]
      );

      req.user = {
        accountId: sessionResult.rows[0].account_id,
        email: sessionResult.rows[0].email,
        role: sessionResult.rows[0].role || 'user',
        sessionToken: token,
      };

      return next();
    } catch (error) {
      return sendDatabaseSetupError(res, error, 'Помилка перевірки сесії');
    }
  });
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!allowedRoles.includes(req.user?.role)) {
      return res.status(403).json({ error: 'Недостатньо прав доступу' });
    }

    return next();
  };
}

module.exports = { router, authenticateToken, requireRole };
