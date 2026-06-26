import { Hono } from 'hono';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { parseEnv } from '@neondatabase/env';
import config from '../neon';
import { todos } from './db/schema';

const env = parseEnv(config);

const pool = new Pool({ connectionString: env.postgres.databaseUrl, max: 5 });
const db = drizzle(pool);

const app = new Hono();

app.get('/', (c) => c.text('Neon + Hono + Drizzle'));

app.post('/todos', async (c) => {
  const { text: body } = await c.req.json<{ text: string }>();
  const [row] = await db.insert(todos).values({ text: body }).returning();
  return c.json(row, 201);
});

app.get('/todos', async (c) => {
  const rows = await db.select().from(todos);
  return c.json(rows);
});

// Times a trivial round trip to Postgres from inside the function. Because the
// function runs in the same region as the branch, this is the local hop the
// post is about. Run the same SELECT 1 from a machine far from us-east-2 and
// compare.
app.get('/db-latency', async (c) => {
  const runs = 30;
  const samples: number[] = [];
  await pool.query('SELECT 1'); // warm a pooled connection first
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    await pool.query('SELECT 1');
    samples.push(performance.now() - t);
  }
  samples.sort((a, b) => a - b);
  const pct = (p: number) =>
    samples[Math.min(samples.length - 1, Math.floor((p / 100) * samples.length))];
  return c.json({
    from: 'neon function (us-east-2, co-located with Postgres)',
    runs,
    min_ms: +samples[0].toFixed(2),
    median_ms: +pct(50).toFixed(2),
    p95_ms: +pct(95).toFixed(2),
  });
});

export default app;
