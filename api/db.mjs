import pg from 'pg';

pg.types.setTypeParser(1082, value => value);

export function database() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('Set DATABASE_URL before starting the API or running database commands.');
  return new pg.Pool({ connectionString, connectionTimeoutMillis: 5000 });
}

export async function transaction(pool, run) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
