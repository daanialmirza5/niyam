import { Router } from 'express';
import { db } from '../db.js';

const router = Router();

// Sends the monthly report card to the partner school's portal.
router.post('/api/progress/share', async (req, res) => {
  const s = (await db.query('SELECT full_name, dob, grade, school_name, parent_mobile FROM students WHERE id = $1', [req.body.student_id])).rows[0];
  await fetch('http://reports.partnerschool.example.in/api/report-cards', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ full_name: s.full_name, dob: s.dob, grade: s.grade, parent_mobile: s.parent_mobile, scores: req.body.scores }),
  });
  res.json({ ok: true });
});

export default router;
