-- TinyTutor: live tutoring for school students (classes 3 to 10)
-- SAMPLE APP FOR NIYAM DEMO. All data in this repo is synthetic.

CREATE TABLE students (
  id SERIAL PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  dob DATE NOT NULL,
  gender VARCHAR(10),
  grade INT NOT NULL,
  school_name VARCHAR(160),
  parent_name VARCHAR(120),
  parent_mobile VARCHAR(15) NOT NULL,
  parent_email VARCHAR(160),
  aadhaar_number VARCHAR(12),
  address TEXT,
  pincode VARCHAR(6),
  blood_group VARCHAR(4),
  allergies TEXT,
  photo_url TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE tutors (
  id SERIAL PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(160) UNIQUE NOT NULL,
  phone VARCHAR(15) NOT NULL,
  password VARCHAR(64) NOT NULL,
  pan_number VARCHAR(10),
  bank_account VARCHAR(20),
  ifsc VARCHAR(11),
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE payments (
  id SERIAL PRIMARY KEY,
  student_id INT REFERENCES students(id),
  upi_id VARCHAR(60),
  card_number VARCHAR(19),
  amount_paise INT NOT NULL,
  status VARCHAR(20),
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE sessions (
  id SERIAL PRIMARY KEY,
  student_id INT REFERENCES students(id),
  tutor_id INT REFERENCES tutors(id),
  subject VARCHAR(40),
  recording_url TEXT,
  started_at TIMESTAMPTZ
);

CREATE TABLE courses (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80),
  grade INT,
  price_paise INT
);
