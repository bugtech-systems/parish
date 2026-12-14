import assert from 'node:assert/strict';
import test from 'node:test';
import { bookingWindow, checkTransition, checkedSteps, codeFingerprint, day, hashPassword, minorUnits,
  requestFields, sameHash, serviceDefinition, verifyPassword } from '../api/domain.mjs';

test('a booking requires an eligible status and a completed checklist', () => {
  const request = { booking_required: true, status: 'in_review', steps: ['Check records'], completed_steps: [] };
  assert.throws(() => checkTransition(request, 'confirmed'), /checklist/);
  const ready = { ...request, completed_steps: ['Check records'] };
  assert.doesNotThrow(() => checkTransition(ready, 'confirmed'));
  assert.throws(() => checkTransition(ready, 'completed'), /Confirm a booking/);
  assert.throws(() => checkTransition({ ...ready, status: 'canceled' }, 'in_review'), /unavailable/);
  assert.throws(() => checkTransition({ ...ready, status: 'confirmed', starts_at: '2100-01-01T10:00:00Z' }, 'completed'), /scheduled start/);
});

test('booking windows require explicit offsets and reject impossible or past dates', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  const booking = { startsAt: '2026-12-20T10:00:00+08:00', endsAt: '2026-12-20T11:00:00+08:00', venue: 'Main  Church' };
  assert.equal(bookingWindow(booking, now).startsAt.toISOString(), '2026-12-20T02:00:00.000Z');
  assert.equal(bookingWindow(booking, now).venue, 'Main Church');
  assert.throws(() => bookingWindow({ ...booking, endsAt: '2026-12-20T09:00:00+08:00' }, now), /future start/);
  assert.throws(() => bookingWindow({ ...booking, startsAt: '2026-12-20T10:00:00' }, now), /time-zone offset/);
  assert.throws(() => day('2026-02-29'), /invalid/);
});

test('intake uses the versioned definition and review steps cannot be invented', () => {
  const f = { key: 'subject', label: 'Subject', type: 'text', required: true };
  const base = { title: 'Baptism', bookingRequired: true, publicIntake: true, fields: [f], steps: ['Verify details', 'Confirm venue'] };
  const service = serviceDefinition(base);
  assert.throws(() => serviceDefinition({ ...base, fields: [f, f] }), /unique/);
  assert.throws(() => serviceDefinition({ ...base, fields: [{ ...f, key: '__proto__' }] }), /valid key/);
  assert.throws(() => requestFields({ name: 'Applicant', answers: {} }, service.fields), /Subject/);
  assert.deepEqual(requestFields({ name: 'Applicant', answers: { subject: 'Example', extra: 'Ignore' } }, service.fields).answers, { subject: 'Example' });
  assert.deepEqual(checkedSteps(['Confirm venue', 'Verify details', 'Confirm venue'], service.steps), service.steps);
  assert.throws(() => checkedSteps(['Unknown'], service.steps), /checklist/);
});

test('collection amounts are parsed as integer centavos', () => {
  assert.equal(minorUnits('180.9'), 18090);
  assert.equal(minorUnits('0.01'), 1);
  for (const value of ['0', '-1', '12.999', '1e3', '12,00']) assert.throws(() => minorUnits(value));
});

test('contact proofs are challenge-specific and staff passwords are hashed', async () => {
  const a = codeFingerprint('challenge-a', '123456', 'test-secret');
  const b = codeFingerprint('challenge-b', '123456', 'test-secret');
  assert.equal(sameHash(a, b), false);
  const hash = await hashPassword('demonstration-password');
  assert.equal(await verifyPassword('demonstration-password', hash), true);
  assert.equal(await verifyPassword('wrong-password', hash), false);
});
