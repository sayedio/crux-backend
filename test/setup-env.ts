import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';

// Every test file gets its own database on the shared replica set, so files can run in parallel.
const base = inject('mongoUri').replace(/\/?(\?|$)/, '/__DB__$1');
process.env['MONGODB_URI'] = base.replace('__DB__', `dt_test_${randomUUID().slice(0, 8)}`);
