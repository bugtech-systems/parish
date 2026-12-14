import express from 'express';
import { randomUUID } from 'node:crypto';
import { transaction } from './db.mjs';
import {
  Problem, checkedSteps, checkTransition, bookingWindow, codeFingerprint, day, emailAddress, fingerprint,
  input, minorUnits, object, opaqueToken, publicReference, requestFields, sameHash, serviceDefinition,
  uuid, verificationCode, verifyPassword,
} from './domain.mjs';

const sessionCookie = 'parish_session';
const sessionSeconds = 12 * 60 * 60;
const dummyPassword = '9'.repeat(32) + ':' + '0'.repeat(128);

const activeServices = `
  SELECT s.id, s.code, v.version, v.title, v.description, v.booking_required, v.public_intake, v.fields, v.steps
  FROM services s
  CROSS JOIN LATERAL (SELECT * FROM service_versions WHERE service_id = s.id ORDER BY version DESC LIMIT 1) v
  WHERE s.parish_id = $1 AND s.active`;

const caseQuery = `
  SELECT r.*, v.title AS service_title, v.booking_required, v.fields, v.steps, p.name AS parish_name, p.time_zone
  FROM requests r
  JOIN service_versions v ON (v.parish_id, v.service_id, v.version) = (r.parish_id, r.service_id, r.service_version)
  JOIN parishes p ON p.id = r.parish_id`;

function rateLimit(maximum, windowMs) {
  const clients = new Map();
  let cleanupAt = 0;
  return (req, _res, next) => {
    const now = Date.now();
    if (now >= cleanupAt) {
      for (const [key, entry] of clients) if (entry.until <= now) clients.delete(key);
      cleanupAt = now + windowMs;
    }
    const key = req.ip;
    let entry = clients.get(key);
    if (!entry || entry.until <= now) {
      entry = { count: 0, until: now + windowMs };
      clients.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > maximum) throw new Problem(429, 'Too many attempts. Try again later.');
    next();
  };
}

function parseCookie(req) {
  const plain = req.get('cookie')?.match(/(?:^|;\s*)parish_session=([A-Za-z0-9_-]{43})(?:;|$)/);
  return plain?.[1];
}

function first(result, message = 'The requested record was not found.') {
  if (!result.rows[0]) throw new Problem(404, message);
  return result.rows[0];
}

function role(...roles) {
  return (req, _res, next) => {
    if (!roles.includes(req.user.role)) throw new Problem(403, 'This action requires a different staff role.');
    next();
  };
}

async function accessCase(db, user, id, lock = false) {
  const suffix = lock ? ' FOR UPDATE OF r' : '';
  if (user.role !== 'diocese_observer') {
    return first(await db.query(`${caseQuery} WHERE r.id = $1 AND r.parish_id = $2${suffix}`, [id, user.parish_id]));
  }
  return first(await db.query(`${caseQuery}
    JOIN case_grants g ON (g.diocese_id, g.request_id) = (r.diocese_id, r.id)
    WHERE r.id = $1 AND r.diocese_id = $2 AND g.observer_id = $3
      AND g.revoked_at IS NULL AND g.expires_at > now()`, [id, user.diocese_id, user.id]));
}

function caseEvent(db, row, actor, action, detail = null) {
  return db.query(`INSERT INTO request_events (parish_id, request_id, actor_id, action, detail)
    VALUES ($1, $2, $3, $4, $5)`, [row.parish_id, row.id, actor, action, detail]);
}

function visibleCase(row) {
  const { tracking_hash, ...safe } = row;
  return safe;
}

async function insertRequest(db, parish, service, data, { source, email, actor = null, tracking = null }) {
  const row = first(await db.query(`INSERT INTO requests
    (diocese_id, parish_id, service_id, service_version, reference, source, requester_name, email, tracking_hash, answers, preferred_on)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id, reference, parish_id`,
  [parish.diocese_id, parish.id, service.id, service.version, publicReference(), source, data.name, email,
    tracking ? fingerprint(tracking) : null, JSON.stringify(data.answers), data.preferredOn]));
  await caseEvent(db, row, actor, 'received');
  return row;
}

async function deliverCode(email, code, config) {
  if (config.delivery === 'development') return;
  if (!config.webhookUrl || !config.webhookToken) throw new Problem(503, 'Contact verification is unavailable.');
  let result;
  try {
    result = await fetch(config.webhookUrl, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.webhookToken}` },
      body: JSON.stringify({ to: email, code, expiresInMinutes: 10 }),
    });
  } catch {
    throw new Problem(503, 'The verification email could not be sent. Try again.');
  }
  if (!result.ok) throw new Problem(503, 'The verification email could not be sent. Try again.');
}

function postedDate(value, zone) {
  if (value) return day(value);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date());
  const get = type => parts.find(part => part.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function createApp(pool, config) {
  const app = express();
  const api = express.Router();
  const staff = express.Router();
  const parishRole = role('clerk', 'parish_admin');
  const adminRole = role('parish_admin');
  const dioceseRole = role('diocese_observer');

  app.disable('x-powered-by');
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.get('origin') && req.get('origin') !== config.webOrigin) {
      throw new Problem(403, 'This request must come from the parish portal.');
    }
    next();
  }, express.json({ limit: '32kb' }), api);

  api.get('/health', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  });

  api.post('/session', rateLimit(20, 15 * 60_000), async (req, res) => {
    const body = object(req.body);
    const email = emailAddress(body.email);
    const password = body.password;
    if (typeof password !== 'string' || password.length < 1 || password.length > 512) throw new Problem(400, 'Enter your password.');
    const user = (await pool.query('SELECT id, password_hash FROM staff_users WHERE email = $1 AND active', [email])).rows[0];
    const valid = await verifyPassword(password, user?.password_hash || dummyPassword);
    if (!valid || !user) throw new Problem(401, 'The email or password was incorrect.');
    const token = opaqueToken();
    const cookies = { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/' };
    await transaction(pool, async db => {
      const previous = parseCookie(req);
      if (previous) await db.query('DELETE FROM staff_sessions WHERE token_hash = $1', [fingerprint(previous)]);
      await db.query('DELETE FROM staff_sessions WHERE user_id = $1 AND expires_at <= now()', [user.id]);
      await db.query('INSERT INTO staff_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))',
        [fingerprint(token), user.id, sessionSeconds]);
    });
    res.cookie(sessionCookie, token, { ...cookies, maxAge: sessionSeconds * 1000 }).status(204).end();
  });

  api.delete('/session', async (req, res) => {
    const token = parseCookie(req);
    if (token) await pool.query('DELETE FROM staff_sessions WHERE token_hash = $1', [fingerprint(token)]);
    res.clearCookie(sessionCookie, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.production }).status(204).end();
  });

  api.get('/public/parishes', async (_req, res) => {
    const data = await pool.query('SELECT slug, name FROM parishes WHERE public_intake ORDER BY name');
    res.json(data.rows);
  });

  api.get('/public/parishes/:slug/services', async (req, res) => {
    const parish = first(await pool.query('SELECT id, name FROM parishes WHERE slug = $1 AND public_intake', [req.params.slug]));
    const services = await pool.query(`${activeServices} AND v.public_intake ORDER BY v.title`, [parish.id]);
    res.json({ parish: parish.name, services: services.rows.map(({ steps, ...publicService }) => publicService) });
  });

  api.post('/public/contact', rateLimit(35, 15 * 60_000), async (req, res) => {
    if (!config.contactSecret) throw new Problem(503, 'Contact verification is unavailable.');
    const body = object(req.body);
    const email = emailAddress(body.email);
    const slug = input(body.parish, 'Parish', 100);
    const parish = first(await pool.query('SELECT id FROM parishes WHERE slug = $1 AND public_intake', [slug]));
    const id = randomUUID();
    const code = verificationCode();
    await transaction(pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`contact:${parish.id}:${email}`]);
      const count = first(await db.query(`SELECT count(*)::int AS total FROM contact_challenges
        WHERE parish_id = $1 AND email = $2 AND created_at > now() - interval '15 minutes'`, [parish.id, email])).total;
      if (count >= 3) throw new Problem(429, 'Too many codes requested for this email. Try again later.');
      await db.query(`INSERT INTO contact_challenges (id, parish_id, email, code_hash, expires_at)
        VALUES ($1, $2, $3, $4, now() + interval '10 minutes')`, [id, parish.id, email, codeFingerprint(id, code, config.contactSecret)]);
    });
    try {
      await deliverCode(email, code, config);
    } catch (error) {
      await pool.query('DELETE FROM contact_challenges WHERE id = $1', [id]);
      throw error;
    }
    res.status(201).json({ challengeId: id, ...(config.delivery === 'development' ? { developmentCode: code } : {}) });
  });

  api.post('/public/requests', rateLimit(50, 15 * 60_000), async (req, res) => {
    if (!config.contactSecret) throw new Problem(503, 'Contact verification is unavailable.');
    const body = object(req.body);
    const email = emailAddress(body.email);
    const challengeId = uuid(body.challengeId, 'Verification challenge');
    const serviceId = uuid(body.serviceId, 'Service');
    const verification = input(body.code, 'Verification code', 6);
    if (!/^\d{6}$/.test(verification)) throw new Problem(400, 'Enter the six-digit verification code.');
    const slug = input(body.parish, 'Parish', 100);
    const tracking = opaqueToken();
    const row = await transaction(pool, async db => {
      const parish = first(await db.query('SELECT id, diocese_id FROM parishes WHERE public_intake AND slug = $1', [slug]));
      const service = first(await db.query(`${activeServices} AND s.id = $2 AND v.public_intake`, [parish.id, serviceId]));
      if (service.version !== body.serviceVersion) throw new Problem(409, 'The service form changed. Reload the form before submitting.');
      const data = requestFields(body, service.fields);
      const proof = (await db.query(`SELECT code_hash FROM contact_challenges WHERE id = $1 AND parish_id = $2
        AND email = $3 AND used_at IS NULL AND expires_at > now() AND attempts < 5 FOR UPDATE`,
      [challengeId, parish.id, email])).rows[0];
      if (!proof) return null;
      if (!sameHash(codeFingerprint(challengeId, verification, config.contactSecret), proof.code_hash)) {
        await db.query('UPDATE contact_challenges SET attempts = attempts + 1 WHERE id = $1', [challengeId]);
        return null;
      }
      const request = await insertRequest(db, parish, service, data, { source: 'public', email, tracking });
      await db.query('UPDATE contact_challenges SET used_at = now() WHERE id = $1', [challengeId]);
      return request;
    });
    if (!row) throw new Problem(400, 'The verification code is invalid or expired.');
    res.status(201).json({ reference: row.reference, trackingKey: tracking });
  });

  api.post('/public/status', rateLimit(30, 15 * 60_000), async (req, res) => {
    const body = object(req.body);
    const reference = input(body.reference, 'Request reference', 40).toUpperCase();
    const key = input(body.trackingKey, 'Private tracking key', 90);
    const result = await pool.query(`WITH RECURSIVE chain AS (
        SELECT id, parish_id, status, starts_at, ends_at, venue, 0 AS depth FROM requests
          WHERE reference = $1 AND tracking_hash = $2
        UNION ALL
        SELECT r.id, r.parish_id, r.status, r.starts_at, r.ends_at, r.venue, chain.depth + 1
          FROM requests r JOIN chain ON r.referred_from_id = chain.id WHERE chain.depth < 20
      ) SELECT chain.status, chain.starts_at, chain.ends_at, chain.venue, p.name AS parish_name, p.time_zone
      FROM chain JOIN parishes p ON p.id = chain.parish_id ORDER BY depth DESC LIMIT 1`, [reference, fingerprint(key)]);
    const record = first(result, 'The reference and tracking key did not match a request.');
    const scheduled = record.status === 'confirmed';
    res.json({ status: record.status, parish_name: record.parish_name, time_zone: record.time_zone,
      starts_at: scheduled ? record.starts_at : null, ends_at: scheduled ? record.ends_at : null, venue: scheduled ? record.venue : null });
  });

  staff.use(async (req, _res, next) => {
    const token = parseCookie(req);
    if (!token) throw new Problem(401, 'Sign in to open the parish desk.');
    const session = await pool.query(`SELECT u.id, u.diocese_id, u.parish_id, u.display_name, u.role,
        p.name AS parish_name, p.time_zone, d.name AS diocese_name
      FROM staff_sessions s JOIN staff_users u ON u.id = s.user_id JOIN dioceses d ON d.id = u.diocese_id
      LEFT JOIN parishes p ON p.id = u.parish_id
      WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`, [fingerprint(token)]);
    if (!session.rows[0]) throw new Problem(401, 'Sign in to open the parish desk.');
    req.user = session.rows[0];
    next();
  });

  staff.get('/me', (req, res) => res.json(req.user));

  staff.get('/services', parishRole, async (req, res) => {
    const records = await pool.query(`${activeServices} ORDER BY v.title`, [req.user.parish_id]);
    res.json(records.rows);
  });

  staff.put('/services/:id', adminRole, async (req, res) => {
    const id = uuid(req.params.id, 'Service');
    const data = serviceDefinition(object(req.body));
    const version = await transaction(pool, async db => {
      first(await db.query('SELECT id FROM services WHERE parish_id = $1 AND id = $2 AND active FOR UPDATE', [req.user.parish_id, id]));
      const previous = first(await db.query('SELECT max(version)::int AS version FROM service_versions WHERE service_id = $1', [id])).version || 0;
      if (req.body.version !== previous) throw new Problem(409, 'The service changed. Reload it before publishing a new version.');
      await db.query(`INSERT INTO service_versions (parish_id, service_id, version, title, description, booking_required, public_intake, fields, steps)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [req.user.parish_id, id, previous + 1, data.title,
        data.description, data.bookingRequired, data.publicIntake, JSON.stringify(data.fields), JSON.stringify(data.steps)]);
      return previous + 1;
    });
    res.json({ version });
  });

  staff.get('/requests', parishRole, async (req, res) => {
    const filter = input(req.query.status, 'Status', 25, false) || null;
    const search = input(req.query.q, 'Search', 140, false) || null;
    const records = await pool.query(`SELECT r.id, r.reference, r.requester_name, r.status, r.source, r.preferred_on,
        r.starts_at, r.updated_at, v.title AS service_title
      FROM requests r JOIN service_versions v ON (v.service_id, v.version) = (r.service_id, r.service_version)
      WHERE r.parish_id = $1 AND ($2::text IS NULL OR r.status = $2)
        AND ($3::text IS NULL OR strpos(lower(r.requester_name), lower($3)) > 0 OR strpos(lower(r.reference), lower($3)) > 0)
      ORDER BY r.updated_at DESC LIMIT 100`, [req.user.parish_id, filter, search]);
    res.json(records.rows);
  });

  staff.post('/requests', parishRole, async (req, res) => {
    const body = object(req.body);
    const serviceId = uuid(body.serviceId, 'Service');
    const email = emailAddress(body.email, false);
    const parish = { id: req.user.parish_id, diocese_id: req.user.diocese_id };
    const row = await transaction(pool, async db => {
      const service = first(await db.query(`${activeServices} AND s.id = $2`, [parish.id, serviceId]));
      if (service.version !== body.serviceVersion) throw new Problem(409, 'The service form changed. Reload the form before submitting.');
      return insertRequest(db, parish, service, requestFields(body, service.fields), { source: 'staff', email, actor: req.user.id });
    });
    res.status(201).json({ id: row.id, reference: row.reference });
  });

  staff.get('/requests/:id', async (req, res) => {
    const row = await accessCase(pool, req.user, uuid(req.params.id, 'Request'));
    const events = await pool.query(`SELECT e.action, e.detail, e.created_at, u.display_name
      FROM request_events e LEFT JOIN staff_users u ON u.id = e.actor_id
      WHERE e.parish_id = $1 AND e.request_id = $2 ORDER BY e.id DESC`, [row.parish_id, row.id]);
    res.json({ ...visibleCase(row), events: events.rows });
  });

  staff.patch('/requests/:id', parishRole, async (req, res) => {
    const body = object(req.body);
    const action = input(body.action, 'Action', 30);
    const id = uuid(req.params.id, 'Request');
    await transaction(pool, async db => {
      const row = await accessCase(db, req.user, id, true);
      if (body.revision !== row.revision) throw new Problem(409, 'The request changed. Reload it before saving.');
      if (action === 'intake') {
        if (!['received', 'in_review', 'needs_info'].includes(row.status)) throw new Problem(409, 'This intake is unavailable for editing.');
        const data = requestFields(body, row.fields);
        await db.query(`UPDATE requests SET requester_name = $1, preferred_on = $2, answers = $3,
          revision = revision + 1, updated_at = clock_timestamp() WHERE id = $4`,
        [data.name, data.preferredOn, JSON.stringify(data.answers), id]);
        await caseEvent(db, row, req.user.id, 'intake_updated');
        return;
      }
      if (action === 'checklist') {
        if (!['in_review', 'needs_info'].includes(row.status)) throw new Problem(409, 'Open the request for review to edit its checklist.');
        const checked = checkedSteps(body.steps, row.steps);
        await db.query('UPDATE requests SET completed_steps = $1, revision = revision + 1, updated_at = clock_timestamp() WHERE id = $2', [checked, id]);
        await caseEvent(db, row, req.user.id, 'checklist_updated');
        return;
      }
      checkTransition(row, action);
      if (['confirmed', 'completed'].includes(action)) {
        requestFields({ name: row.requester_name, preferredOn: row.preferred_on, answers: row.answers }, row.fields);
      }
      const reason = input(body.reason, 'Reason', 400, ['canceled', 'needs_info'].includes(action));
      let booking = { startsAt: row.starts_at, endsAt: row.ends_at, venue: row.venue };
      if (action === 'confirmed') {
        booking = bookingWindow(body);
        await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`booking:${row.parish_id}:${booking.venue.toLowerCase()}`]);
        const conflicts = await db.query(`SELECT id FROM requests WHERE parish_id = $1
          AND lower(venue) = lower($2) AND status IN ('confirmed', 'completed') AND id <> $3
          AND starts_at < $4 AND ends_at > $5 LIMIT 1`, [row.parish_id, booking.venue, id, booking.endsAt, booking.startsAt]);
        if (conflicts.rows.length) throw new Problem(409, 'That venue already has an overlapping booking.');
      } else if (action === 'in_review' || action === 'canceled') {
        booking = { startsAt: null, endsAt: null, venue: null };
      }
      await db.query(`UPDATE requests SET status = $1, starts_at = $2, ends_at = $3, venue = $4,
        revision = revision + 1, updated_at = clock_timestamp() WHERE id = $5`, [action, booking.startsAt, booking.endsAt, booking.venue, id]);
      const slot = action === 'confirmed' ? `${booking.venue} · ${booking.startsAt.toISOString()} · ${booking.endsAt.toISOString()}` : null;
      await caseEvent(db, row, req.user.id, action, slot || reason || null);
    });
    res.status(204).end();
  });

  addParishOperations(staff, pool, { parishRole, adminRole, dioceseRole });
  api.use('/staff', staff);
  app.use((_req, _res, next) => next(new Problem(404, 'This action was not found.')));
  app.use((error, _req, res, _next) => {
    if (error instanceof Problem) return res.status(error.status).json({ error: error.message });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'The form must be valid JSON.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'The form is too large.' });
    if (error.code === '23505') return res.status(409).json({ error: 'This record already exists.' });
    console.error('Unhandled API error', error.code || error.name);
    return res.status(500).json({ error: 'The office system could not complete this action.' });
  });
  return app;
}

function addParishOperations(staff, pool, { parishRole, adminRole, dioceseRole }) {
  staff.get('/register-policy', adminRole, async (req, res) => {
    const result = await pool.query('SELECT register_authority, register_transition_on FROM parishes WHERE id = $1', [req.user.parish_id]);
    res.json(first(result));
  });

  staff.put('/register-policy', adminRole, async (req, res) => {
    const body = object(req.body);
    if (!['paper', 'digital'].includes(body.authority)) throw new Problem(400, 'Select a register authority.');
    const date = day(body.transitionOn, 'Transition date');
    await pool.query('UPDATE parishes SET register_authority = $1, register_transition_on = $2 WHERE id = $3',
      [body.authority, date, req.user.parish_id]);
    res.status(204).end();
  });

  staff.get('/referrals', parishRole, async (req, res) => {
    const rows = await pool.query(`SELECT p.id AS parish_id, p.name, s.id AS service_id, s.code, v.title
      FROM parishes p JOIN services s ON s.parish_id = p.id AND s.active
      CROSS JOIN LATERAL (SELECT title FROM service_versions WHERE service_id = s.id ORDER BY version DESC LIMIT 1) v
      WHERE p.diocese_id = $1 AND p.id <> $2 ORDER BY p.name, v.title`, [req.user.diocese_id, req.user.parish_id]);
    res.json(rows.rows);
  });

  staff.post('/requests/:id/referral', parishRole, async (req, res) => {
    const body = object(req.body);
    const id = uuid(req.params.id, 'Request');
    const destination = uuid(body.serviceId, 'Destination service');
    const reason = input(body.reason, 'Referral reason', 400);
    const result = await transaction(pool, async db => {
      const row = await accessCase(db, req.user, id, true);
      if (body.revision !== row.revision) throw new Problem(409, 'The request changed. Reload it before referring it.');
      if (!['received', 'in_review', 'needs_info'].includes(row.status) || row.starts_at) {
        throw new Problem(409, 'Refer an open request before a booking is confirmed.');
      }
      const chain = first(await db.query(`WITH RECURSIVE history AS (
          SELECT id, parish_id, referred_from_id FROM requests WHERE id = $1
          UNION ALL SELECT r.id, r.parish_id, r.referred_from_id FROM requests r JOIN history ON r.id = history.referred_from_id
        ) SELECT count(*)::int AS total FROM history`, [id]));
      if (chain.total >= 20) throw new Problem(409, 'This request reached its referral limit.');
      const paid = await db.query('SELECT 1 FROM collections WHERE request_id = $1 AND voided_at IS NULL LIMIT 1', [id]);
      if (paid.rows.length) throw new Problem(409, 'Review this request’s existing collections before referring it.');
      const target = first(await db.query(`SELECT p.id AS parish_id, v.version, v.fields FROM services s
        JOIN parishes p ON p.id = s.parish_id
        CROSS JOIN LATERAL (SELECT version, fields FROM service_versions WHERE service_id = s.id ORDER BY version DESC LIMIT 1) v
        WHERE s.id = $1 AND s.active AND p.diocese_id = $2 AND p.id <> $3`, [destination, row.diocese_id, row.parish_id]));
      const answers = Object.fromEntries(target.fields.flatMap(field => {
        const previous = row.fields.find(item => item.key === field.key && item.type === field.type && item.label === field.label);
        return previous && row.answers[field.key] ? [[field.key, row.answers[field.key]]] : [];
      }));
      const child = first(await db.query(`INSERT INTO requests (diocese_id, parish_id, service_id, service_version, reference,
          source, referred_from_id, requester_name, email, answers, preferred_on)
        VALUES ($1, $2, $3, $4, $5, 'referral', $6, $7, $8, $9, $10) RETURNING id, reference, parish_id`,
      [row.diocese_id, target.parish_id, destination, target.version, publicReference(), row.id,
        row.requester_name, row.email, JSON.stringify(answers), row.preferred_on]));
      await db.query("UPDATE requests SET status = 'referred', revision = revision + 1, updated_at = clock_timestamp() WHERE id = $1", [row.id]);
      await caseEvent(db, row, req.user.id, 'referred', reason);
      await caseEvent(db, child, req.user.id, 'referral_received', reason);
      return child;
    });
    res.status(201).json({ reference: result.reference });
  });

  staff.get('/observers', adminRole, async (req, res) => {
    const result = await pool.query(`SELECT id, display_name FROM staff_users WHERE diocese_id = $1 AND active AND role = 'diocese_observer'
      ORDER BY display_name`, [req.user.diocese_id]);
    res.json(result.rows);
  });

  staff.get('/requests/:id/grants', adminRole, async (req, res) => {
    const row = await accessCase(pool, req.user, uuid(req.params.id, 'Request'));
    const result = await pool.query(`SELECT g.observer_id, g.expires_at, g.revoked_at, u.display_name FROM case_grants g
      JOIN staff_users u ON u.id = g.observer_id WHERE g.request_id = $1 ORDER BY u.display_name`, [row.id]);
    res.json(result.rows);
  });

  staff.post('/requests/:id/grants', adminRole, async (req, res) => {
    const body = object(req.body);
    const id = uuid(req.params.id, 'Request');
    const observer = uuid(body.observerId, 'Observer');
    const reason = input(body.reason, 'Access reason', 400);
    await transaction(pool, async db => {
      const row = await accessCase(db, req.user, id, true);
      first(await db.query("SELECT id FROM staff_users WHERE diocese_id = $1 AND id = $2 AND role = 'diocese_observer' AND active",
        [req.user.diocese_id, observer]));
      await db.query(`INSERT INTO case_grants (diocese_id, request_id, observer_id, granted_by, reason, expires_at)
        VALUES ($1, $2, $3, $4, $5, now() + interval '7 days') ON CONFLICT (request_id, observer_id)
        DO UPDATE SET granted_by = EXCLUDED.granted_by, reason = EXCLUDED.reason, expires_at = EXCLUDED.expires_at, revoked_at = NULL`,
      [req.user.diocese_id, id, observer, req.user.id, reason]);
      await caseEvent(db, row, req.user.id, 'access_granted', reason);
    });
    res.status(204).end();
  });

  staff.delete('/requests/:id/grants/:observer', adminRole, async (req, res) => {
    const id = uuid(req.params.id, 'Request');
    const observer = uuid(req.params.observer, 'Observer');
    await transaction(pool, async db => {
      const row = await accessCase(db, req.user, id, true);
      const result = await db.query('UPDATE case_grants SET revoked_at = now() WHERE request_id = $1 AND observer_id = $2 AND revoked_at IS NULL',
        [id, observer]);
      if (result.rowCount) await caseEvent(db, row, req.user.id, 'access_revoked');
    });
    res.status(204).end();
  });

  staff.get('/diocese', dioceseRole, async (req, res) => {
    const summary = await pool.query(`SELECT p.name, count(r.id)::int AS total,
        count(*) FILTER (WHERE r.status IN ('received', 'in_review', 'needs_info'))::int AS active,
        count(*) FILTER (WHERE r.status = 'confirmed')::int AS confirmed,
        count(*) FILTER (WHERE r.status = 'completed')::int AS completed
      FROM parishes p LEFT JOIN requests r ON r.parish_id = p.id WHERE p.diocese_id = $1 GROUP BY p.id ORDER BY p.name`, [req.user.diocese_id]);
    const grants = await pool.query(`SELECT r.id, r.reference, p.name AS parish_name, g.expires_at
      FROM case_grants g JOIN requests r ON r.id = g.request_id JOIN parishes p ON r.parish_id = p.id
      WHERE g.diocese_id = $1 AND g.observer_id = $2 AND g.revoked_at IS NULL AND g.expires_at > now() ORDER BY g.expires_at`,
    [req.user.diocese_id, req.user.id]);
    res.json({ summary: summary.rows, grants: grants.rows });
  });

  staff.get('/collections', parishRole, async (req, res) => {
    const date = postedDate(req.query.date, req.user.time_zone);
    const records = await pool.query(`SELECT c.id, c.method, c.category, c.amount_minor, c.payment_reference, c.received_at,
        c.voided_at, c.void_reason, r.reference AS request_reference
      FROM collections c LEFT JOIN requests r ON r.id = c.request_id
      WHERE c.parish_id = $1 AND c.received_at >= ($2::date::timestamp AT TIME ZONE $3)
        AND c.received_at < (($2::date + 1)::timestamp AT TIME ZONE $3) ORDER BY c.received_at DESC`,
    [req.user.parish_id, date, req.user.time_zone]);
    const totals = { cash: 0, verified_transfer: 0 };
    for (const row of records.rows) if (!row.voided_at) totals[row.method] += row.amount_minor;
    res.json({ date, totals, entries: records.rows });
  });

  staff.post('/collections', parishRole, async (req, res) => {
    const body = object(req.body);
    const submission = uuid(body.submissionId, 'Collection submission');
    const method = input(body.method, 'Payment method', 30);
    const category = input(body.category, 'Category', 30);
    if (!['cash', 'verified_transfer'].includes(method) || !['donation', 'offering', 'approved_charge'].includes(category)) {
      throw new Problem(400, 'Choose a supported payment method and category.');
    }
    const amount = minorUnits(body.amount);
    const paymentRef = input(body.paymentReference, 'Payment reference', 120, method === 'verified_transfer') || null;
    const reference = input(body.requestReference, 'Request reference', 40, false).toUpperCase();
    const submissionHash = fingerprint(JSON.stringify([method, category, amount, paymentRef, reference]));
    const id = await transaction(pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`collection:${req.user.parish_id}:${submission}`]);
      const existing = (await db.query('SELECT id, submission_hash FROM collections WHERE parish_id = $1 AND submission_id = $2',
        [req.user.parish_id, submission])).rows[0];
      if (existing) {
        if (existing.submission_hash !== submissionHash) throw new Problem(409, 'This submission was already recorded with different details.');
        return existing.id;
      }
      let requestId = null;
      if (reference) {
        const row = first(await db.query('SELECT id, status FROM requests WHERE parish_id = $1 AND reference = $2 FOR UPDATE',
          [req.user.parish_id, reference]));
        if (['canceled', 'referred'].includes(row.status)) throw new Problem(409, 'This request cannot accept new collections.');
        requestId = row.id;
      }
      const row = first(await db.query(`INSERT INTO collections (parish_id, request_id, received_by, method, category, amount_minor,
          payment_reference, submission_id, submission_hash) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [req.user.parish_id, requestId, req.user.id, method, category, amount, paymentRef, submission, submissionHash]));
      return row.id;
    });
    res.status(201).json({ id });
  });

  staff.post('/collections/:id/void', adminRole, async (req, res) => {
    const reason = input(object(req.body).reason, 'Void reason', 400);
    const id = uuid(req.params.id, 'Collection');
    const result = await pool.query(`UPDATE collections SET voided_at = now(), voided_by = $1, void_reason = $2
      WHERE parish_id = $3 AND id = $4 AND voided_at IS NULL RETURNING id`, [req.user.id, reason, req.user.parish_id, id]);
    first(result, 'This collection is unavailable for voiding.');
    res.status(204).end();
  });
}
