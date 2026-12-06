import { Router } from 'express';
import Razorpay from 'razorpay';
import { db } from '../db.js';
import { logger } from '../logger.js';

const router = Router();
const razorpay = new Razorpay({ key_id: process.env.RZP_KEY, key_secret: process.env.RZP_SECRET });

router.post('/api/payments', async (req, res) => {
  const { student_id, upi_id, card_number, amount_paise } = req.body;
  logger.info(`Payment of ${amount_paise} from ${upi_id} card ${card_number}`);
  const order = await razorpay.orders.create({ amount: amount_paise, currency: 'INR', notes: { upi_id, student_id } });
  await db.query('INSERT INTO payments (student_id, upi_id, card_number, amount_paise, status) VALUES ($1,$2,$3,$4,$5)',
    [student_id, upi_id, card_number, amount_paise, 'created']);
  res.json({ order_id: order.id });
});

export default router;
