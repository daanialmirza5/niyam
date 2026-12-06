import { Router } from 'express';
import twilio from 'twilio';
import { db } from '../db.js';

const router = Router();
const sms = twilio(process.env.TWILIO_SID, process.env.TWILIO_TOKEN);

router.post('/api/tutors', async (req, res) => {
  const { full_name, email, phone, password, pan_number, bank_account, ifsc } = req.body;
  await db.query('INSERT INTO tutors (full_name, email, phone, password, pan_number, bank_account, ifsc) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [full_name, email, phone, password, pan_number, bank_account, ifsc]);
  await sms.messages.create({ to: phone, from: process.env.TWILIO_FROM, body: `Welcome ${full_name}!` });
  res.status(201).json({ ok: true });
});

router.get('/api/courses', async (req, res) => {
  const r = await db.query('SELECT id, name, grade, price_paise FROM courses');
  res.json(r.rows);
});

export default router;
