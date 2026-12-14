import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const fieldKey = /^[a-z][a-z0-9_]{0,39}$/;

export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Problem(400, 'Expected a form object.');
  }
  return value;
}

export function input(value, label, limit, required = true) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.trim().length > limit || (required && !value.trim())) {
    throw new Problem(400, `${label} must ${required ? 'contain 1 to' : 'contain up to'} ${limit} characters.`);
  }
  return value.trim();
}

export function emailAddress(value, required = true) {
  const email = input(value, 'Email', 254, required).toLowerCase();
  if (email && !emailPattern.test(email)) throw new Problem(400, 'Enter a valid email address.');
  return email || null;
}

export function uuid(value, label = 'Identifier') {
  if (typeof value !== 'string' || !uuidPattern.test(value)) throw new Problem(400, `${label} is invalid.`);
  return value;
}

export function day(value, label = 'Date') {
  if (!value) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Problem(400, `${label} is invalid.`);
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value || value.startsWith('0000-')) {
    throw new Problem(400, `${label} is invalid.`);
  }
  return value;
}

export function bookingWindow(body, now = new Date()) {
  const withOffset = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
  const startText = input(body.startsAt, 'Start time', 35);
  const endText = input(body.endsAt, 'End time', 35);
  const startsAt = new Date(startText);
  const endsAt = new Date(endText);
  if (![startText, endText].every(value => withOffset.test(value) && day(value.slice(0, 10))) ||
      !Number.isFinite(+startsAt) || !Number.isFinite(+endsAt) || startsAt <= now || endsAt <= startsAt) {
    throw new Problem(400, 'Choose a future start and an end after the start, including a time-zone offset.');
  }
  const venue = input(body.venue, 'Venue', 120).replace(/\s+/g, ' ');
  return { startsAt, endsAt, venue };
}

export function serviceDefinition(body) {
  const title = input(body.title, 'Service name', 100);
  const description = input(body.description, 'Service description', 700, false);
  if (typeof body.bookingRequired !== 'boolean' || typeof body.publicIntake !== 'boolean') {
    throw new Problem(400, 'Choose the booking and public intake settings.');
  }
  if (!Array.isArray(body.fields) || body.fields.length > 20 || !Array.isArray(body.steps) || body.steps.length > 20) {
    throw new Problem(400, 'A service can have up to 20 intake fields and 20 review steps.');
  }
  const fields = body.fields.map(value => {
    const field = object(value);
    if (!fieldKey.test(field.key || '') || typeof field.required !== 'boolean') {
      throw new Problem(400, 'Each field needs a valid key and a required setting.');
    }
    if (!['text', 'date'].includes(field.type)) throw new Problem(400, 'Choose text or date for each field.');
    return { key: field.key, label: input(field.label, 'Field label', 100), type: field.type, required: field.required };
  });
  if (new Set(fields.map(field => field.key)).size !== fields.length) throw new Problem(400, 'Field keys must be unique.');
  const steps = body.steps.map(step => input(step, 'Review step', 120));
  if (new Set(steps.map(step => step.toLowerCase())).size !== steps.length) throw new Problem(400, 'Review steps must be unique.');
  return { title, description, bookingRequired: body.bookingRequired, publicIntake: body.publicIntake, fields, steps };
}

export function requestFields(body, fields) {
  const submitted = object(body.answers ?? {});
  const answers = Object.fromEntries(fields.map(field => {
    const value = input(Object.hasOwn(submitted, field.key) ? submitted[field.key] : undefined, field.label, 400, field.required);
    if (field.type === 'date') day(value, field.label);
    return [field.key, value];
  }));
  return { name: input(body.name, 'Full name', 140), preferredOn: day(body.preferredOn, 'Preferred date'), answers };
}

export function checkedSteps(value, available) {
  if (!Array.isArray(value) || value.some(step => typeof step !== 'string' || !available.includes(step))) {
    throw new Problem(400, 'Select review steps from this request’s checklist.');
  }
  const chosen = new Set(value);
  return available.filter(step => chosen.has(step));
}

const statuses = {
  received: ['in_review', 'canceled'],
  in_review: ['needs_info', 'confirmed', 'completed', 'canceled'],
  needs_info: ['in_review', 'canceled'],
  confirmed: ['in_review', 'completed', 'canceled'],
  completed: [],
  canceled: [],
  referred: [],
};

export function checkTransition(request, next) {
  if (!statuses[request.status]?.includes(next)) throw new Problem(409, 'This status change is unavailable.');
  if (next === 'confirmed' && !request.booking_required) throw new Problem(409, 'This service can be completed without a booking.');
  if (next === 'completed' && request.booking_required && request.status !== 'confirmed') {
    throw new Problem(409, 'Confirm a booking before completing this service.');
  }
  if (next === 'completed' && request.booking_required && new Date(request.starts_at) > new Date()) {
    throw new Problem(409, 'Complete the service after its scheduled start.');
  }
  if (['confirmed', 'completed'].includes(next) && request.steps.some(step => !request.completed_steps.includes(step))) {
    throw new Problem(409, 'Complete the review checklist first.');
  }
}

export function opaqueToken() { return randomBytes(32).toString('base64url'); }
export function fingerprint(value) { return createHash('sha256').update(value).digest('hex'); }
export function publicReference() { return `PR-${randomBytes(8).toString('hex').toUpperCase()}`; }
export function verificationCode() { return String(randomInt(0, 1_000_000)).padStart(6, '0'); }
export function codeFingerprint(id, code, secret) { return createHmac('sha256', secret).update(`${id}:${code}`).digest('hex'); }

export function sameHash(left, right) {
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt, 64)).toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const actual = (await derive(password, salt, 64)).toString('hex');
  return sameHash(actual, hash);
}

export function minorUnits(amount) {
  if (typeof amount !== 'string' || !/^\d{1,7}(?:\.\d{1,2})?$/.test(amount)) {
    throw new Problem(400, 'Enter a peso amount with up to two decimal places.');
  }
  const [pesos, centavos = ''] = amount.split('.');
  const result = Number(pesos) * 100 + Number(centavos.padEnd(2, '0'));
  if (result < 1) throw new Problem(400, 'Enter a positive amount.');
  return result;
}
