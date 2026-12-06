import express from 'express';
import signup from './routes/signup.js';
import payments from './routes/payments.js';
import progress from './routes/progress.js';
import tutors from './routes/tutors.js';

const app = express();
app.use(express.json());
app.use(signup);
app.use(payments);
app.use(progress);
app.use(tutors);

app.listen(process.env.PORT || 4000, () => console.log('TinyTutor API up'));
