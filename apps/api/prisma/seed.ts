import 'dotenv/config';
import { createPrisma } from '../src/common/prisma.service.js';
import { seed } from '../src/common/seed.js';

const db = createPrisma();
await seed(db);
console.log('Seeded Shivar demo data (15 Dec 2026, 10:00 IST).');
await db.$disconnect();
