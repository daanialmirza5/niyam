import { createWriteStream } from 'node:fs';

const out = createWriteStream('logs/app.log', { flags: 'a' });

export const logger = {
  info: (msg) => out.write(`${new Date().toISOString()} INFO ${msg}\n`),
  error: (msg) => out.write(`${new Date().toISOString()} ERROR ${msg}\n`),
};
