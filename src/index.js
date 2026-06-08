const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const db = require('./db');
const { ensureSeedData } = require('./seed');
const authRoutes = require('./routes/auth');
const accountRoutes = require('./routes/accounts');
const clientRoutes = require('./routes/clients');
const staffRoutes = require('./routes/staff');
const appointmentRoutes = require('./routes/appointments');
const procedureRoutes = require('./routes/procedures');
const medicalRoutes = require('./routes/medical');
const paymentRoutes = require('./routes/payments');
const notificationRoutes = require('./routes/notifications');
const documentRoutes = require('./routes/documents');
const dashboardRoutes = require('./routes/dashboard');

const app = express();
const PORT = process.env.PORT || 4000;
const uploadDir = process.env.UPLOAD_DIR || 'uploads';

fs.mkdirSync(uploadDir, { recursive: true });

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/uploads', express.static(path.join(__dirname, '..', uploadDir)));

app.use('/api/auth', authRoutes.router);
app.use('/api/accounts', accountRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/procedures', procedureRoutes);
app.use('/api/medical', medicalRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/dashboard', dashboardRoutes);

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Server error' });
});

async function startServer() {
  try {
    await db.query('SELECT 1');
    await ensureSeedData();
    app.listen(PORT, () => {
      console.log(`Server is running on http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('Failed to connect to PostgreSQL');
    console.error(error);
    process.exit(1);
  }
}

startServer();
