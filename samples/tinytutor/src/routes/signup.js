import { Router } from 'express';
import { db } from '../db.js';
import { track } from '../analytics.js';

const router = Router();

router.post('/api/students/signup', async (req, res) => {
  const { full_name, dob, grade, school_name, parent_name, parent_mobile, parent_email, aadhaar_number, address, pincode } = req.body;
  console.log('New signup', req.body);
  const row = await db.query(
    'INSERT INTO students (full_name, dob, grade, school_name, parent_name, parent_mobile, parent_email, aadhaar_number, address, pincode) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id',
    [full_name, dob, grade, school_name, parent_name, parent_mobile, parent_email, aadhaar_number, address, pincode]);
  console.log(`OTP sent to parent ${parent_mobile} for student ${full_name}`);
  track('student_signup', { parent_email, dob, grade, school_name, pincode });
  res.json({ id: row.rows[0].id });
});

router.get('/api/students/:id', async (req, res) => {
  const r = await db.query('SELECT * FROM students WHERE id = $1', [req.params.id]);
  res.json(r.rows[0]);
});

export default router;
