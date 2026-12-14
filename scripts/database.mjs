import { readdir, readFile } from 'node:fs/promises';
import { database, transaction } from '../api/db.mjs';
import { hashPassword } from '../api/domain.mjs';
import { loadDemo } from './demo-data.mjs';

const pool = database();
const migrations = new URL('../database/', import.meta.url);

async function migrate() {
  const files = (await readdir(migrations)).filter(name => /^\d+_.*\.sql$/.test(name)).sort();
  await transaction(pool, async client => {
    await client.query('SELECT pg_advisory_xact_lock(91361308)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const applied = await client.query('SELECT name FROM schema_migrations');
    const names = new Set(applied.rows.map(row => row.name));
    for (const file of files) {
      if (names.has(file)) continue;
      await client.query(await readFile(new URL(file, migrations), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      console.log(`Applied ${file}`);
    }
  });
}

const catalog = [
  ['baptism', 'Baptism', true, 'Name of person to be baptized', ['Review the intake details', 'Confirm preparation requirements']],
  ['wedding', 'Church wedding', true, 'Names of the couple', ['Review supporting documents', 'Complete the marriage preparation review']],
  ['confirmation', 'Confirmation', true, 'Candidate name', ['Verify candidate details', 'Review preparation checklist']],
  ['communion', 'First Holy Communion', true, 'Candidate name', ['Verify candidate details', 'Review preparation checklist']],
  ['certificate', 'Certificate request', false, 'Name and type of record requested', ['Verify requester details', 'Locate and verify the source record']],
  ['intention', 'Mass intention', true, 'Name or intention', ['Review intention details', 'Check Mass availability']],
  ['funeral', 'Funeral arrangements', true, 'Name of the deceased', ['Review family details', 'Confirm clergy and venue availability']],
  ['blessing', 'Blessing', true, 'Type and location of blessing', ['Review location and contact details', 'Confirm clergy availability']],
  ['pastoral', 'Pastoral visit', true, 'Reason for the visit', ['Review contact information', 'Confirm availability']],
];

async function seed() {
  if (process.env.NODE_ENV === 'production') throw new Error('Demo seeding is available for development databases only.');
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 12) throw new Error('Set DEMO_PASSWORD to at least 12 characters before seeding.');
  const dioceseId = '19d00a87-aa11-454e-9938-d4c9e364554a';
  const hash = await hashPassword(password);

  await transaction(pool, async client => {
    await client.query('INSERT INTO dioceses (id, name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING', [dioceseId, 'Demo Diocese']);
    await client.query(`INSERT INTO staff_users (diocese_id, email, display_name, password_hash, role)
      VALUES ($1, 'diocese@example.test', 'Demo Diocese Reviewer', $2, 'diocese_observer') ON CONFLICT (email) DO NOTHING`, [dioceseId, hash]);
    for (const [slug, name, email] of [
      ['demo-central', 'Demo Central Parish', 'central@example.test'],
      ['demo-coastal', 'Demo Coastal Parish', 'coastal@example.test'],
    ]) {
      await client.query('INSERT INTO parishes (diocese_id, slug, name) VALUES ($1, $2, $3) ON CONFLICT (slug) DO NOTHING', [dioceseId, slug, name]);
      const parish = (await client.query('SELECT id FROM parishes WHERE diocese_id = $1 AND slug = $2', [dioceseId, slug])).rows[0];
      if (!parish) throw new Error(`Demo slug ${slug} is already assigned to another diocese.`);
      await client.query(`INSERT INTO staff_users (diocese_id, parish_id, email, display_name, password_hash, role)
        VALUES ($1, $2, $3, $4, $5, 'parish_admin') ON CONFLICT (email) DO NOTHING`, [dioceseId, parish.id, email, `${name} Administrator`, hash]);

      for (const [code, title, booking, label, steps] of catalog) {
        await client.query('INSERT INTO services (parish_id, code) VALUES ($1, $2) ON CONFLICT (parish_id, code) DO NOTHING', [parish.id, code]);
        const service = (await client.query('SELECT id FROM services WHERE parish_id = $1 AND code = $2', [parish.id, code])).rows[0];
        const fields = JSON.stringify([{ key: 'subject', label, type: 'text', required: true }]);
        await client.query(`INSERT INTO service_versions (parish_id, service_id, version, title, booking_required, public_intake, fields, steps)
          VALUES ($1, $2, 1, $3, $4, true, $5, $6) ON CONFLICT (service_id, version) DO NOTHING`,
        [parish.id, service.id, title, booking, fields, JSON.stringify(steps)]);
      }
    }
  });
  console.log('Demo Diocese seeded with two synthetic parishes. Existing demo passwords were preserved.');
}

async function demo(reset) {
  await seed();
  const result = await transaction(pool, client => loadDemo(client, { reset }));
  if (result.skipped) {
    console.log('Demo cases are already loaded. Run npm run db:demo -- --reset to replace all requests and collections in the Demo Diocese.');
    return;
  }
  console.log(`Loaded ${result.requests} demo requests and ${result.collections} collection entries.`);
  console.log('Public requests you can check at /track:');
  console.table(result.tracking);
}

try {
  if (process.argv[2] === 'migrate') await migrate();
  else if (process.argv[2] === 'seed') await seed();
  else if (process.argv[2] === 'demo') await demo(process.argv.includes('--reset'));
  else throw new Error('Use migrate, seed, or demo.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
