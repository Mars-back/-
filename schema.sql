-- Схема бази даних для приватного медичного кабінету

CREATE TABLE roles (
  id SERIAL PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE,
  description TEXT
);

CREATE TABLE accounts (
  id SERIAL PRIMARY KEY,
  role_id INT REFERENCES roles(id) ON DELETE SET NULL,
  username VARCHAR(100) NOT NULL UNIQUE,
  email VARCHAR(150) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  last_login_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE password_reset_tokens (
  id SERIAL PRIMARY KEY,
  account_id INT REFERENCES accounts(id) ON DELETE CASCADE,
  token VARCHAR(255) NOT NULL,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  is_used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE user_sessions (
  id SERIAL PRIMARY KEY,
  account_id INT REFERENCES accounts(id) ON DELETE CASCADE,
  session_token VARCHAR(255) NOT NULL,
  last_activity_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  expires_at TIMESTAMP WITH TIME ZONE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE specializations (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  description TEXT
);

CREATE TABLE specialists (
  id SERIAL PRIMARY KEY,
  account_id INT UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  specialization_id INT REFERENCES specializations(id),
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  middle_name VARCHAR(100),
  phone VARCHAR(30),
  email VARCHAR(150),
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE specialist_schedules (
  id SERIAL PRIMARY KEY,
  specialist_id INT REFERENCES specialists(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  is_available BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE procedure_categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE procedures (
  id SERIAL PRIMARY KEY,
  category_id INT REFERENCES procedure_categories(id) ON DELETE SET NULL,
  name VARCHAR(150) NOT NULL,
  price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  duration INT,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE clients (
  id SERIAL PRIMARY KEY,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  middle_name VARCHAR(100),
  birth_date DATE,
  gender VARCHAR(20),
  phone VARCHAR(30),
  email VARCHAR(150),
  address TEXT,
  card_number VARCHAR(50),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE medical_records (
  id SERIAL PRIMARY KEY,
  client_id INT UNIQUE REFERENCES clients(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE client_appointments (
  id SERIAL PRIMARY KEY,
  client_id INT REFERENCES clients(id) ON DELETE SET NULL,
  specialist_id INT REFERENCES specialists(id) ON DELETE SET NULL,
  appointment_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  status VARCHAR(50) NOT NULL DEFAULT 'scheduled',
  reason TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  created_account_id INT REFERENCES accounts(id) ON DELETE SET NULL
);

CREATE TABLE client_appointment_results (
  id SERIAL PRIMARY KEY,
  appointment_id INT REFERENCES client_appointments(id) ON DELETE CASCADE,
  medical_record_id INT REFERENCES medical_records(id) ON DELETE SET NULL,
  specialist_id INT REFERENCES specialists(id) ON DELETE SET NULL,
  complaints TEXT,
  anamnesis TEXT,
  conclusion TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE diagnoses (
  id SERIAL PRIMARY KEY,
  code VARCHAR(50) UNIQUE NOT NULL,
  name VARCHAR(150) NOT NULL,
  description TEXT
);

CREATE TABLE client_appointment_diagnoses (
  id SERIAL PRIMARY KEY,
  appointment_result_id INT REFERENCES client_appointment_results(id) ON DELETE CASCADE,
  diagnosis_id INT REFERENCES diagnoses(id) ON DELETE SET NULL,
  comment TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE treatment_recommendations (
  id SERIAL PRIMARY KEY,
  appointment_result_id INT REFERENCES client_appointment_results(id) ON DELETE CASCADE,
  recommendation_text TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE examination_results (
  id SERIAL PRIMARY KEY,
  appointment_result_id INT REFERENCES client_appointment_results(id) ON DELETE CASCADE,
  title VARCHAR(150),
  result_text TEXT,
  result_date DATE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE document_types (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  description TEXT
);

CREATE TABLE documents (
  id SERIAL PRIMARY KEY,
  client_id INT REFERENCES clients(id) ON DELETE SET NULL,
  document_type_id INT REFERENCES document_types(id) ON DELETE SET NULL,
  appointment_result_id INT REFERENCES client_appointment_results(id) ON DELETE SET NULL,
  file_name VARCHAR(255),
  file_path TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  created_account_id INT REFERENCES accounts(id) ON DELETE SET NULL
);

CREATE TABLE client_appointment_procedures (
  id SERIAL PRIMARY KEY,
  appointment_id INT REFERENCES client_appointments(id) ON DELETE CASCADE,
  procedure_id INT REFERENCES procedures(id) ON DELETE SET NULL,
  quantity INT NOT NULL DEFAULT 1,
  price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE payments (
  id SERIAL PRIMARY KEY,
  appointment_id INT REFERENCES client_appointments(id) ON DELETE SET NULL,
  amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  payment_method VARCHAR(100),
  paid_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  status VARCHAR(50) NOT NULL DEFAULT 'pending'
);

CREATE TABLE notifications (
  id SERIAL PRIMARY KEY,
  client_id INT REFERENCES clients(id) ON DELETE SET NULL,
  appointment_id INT REFERENCES client_appointments(id) ON DELETE SET NULL,
  type VARCHAR(100),
  message TEXT,
  scheduled_at TIMESTAMP WITH TIME ZONE,
  sent_at TIMESTAMP WITH TIME ZONE,
  status VARCHAR(50) NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);
