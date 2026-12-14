'use client';

import { useEffect, useState } from 'react';

export async function api(path, options = {}) {
  const { body, ...rest } = options;
  const response = await fetch(`/api${path}`, {
    cache: 'no-store', ...rest,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload === null) {
    const problem = new Error(payload?.error || 'The parish service is temporarily unavailable.');
    problem.status = response.status;
    throw problem;
  }
  return payload;
}

export function useData(path, refresh = 0) {
  const [result, setResult] = useState({ path: null, refresh: -1, value: null, error: null });
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api(path, { signal: controller.signal }).then(
      value => { if (!controller.signal.aborted) setResult({ path, refresh, value, error: null }); },
      error => { if (!controller.signal.aborted) setResult({ path, refresh, value: null, error }); },
    );
    return () => controller.abort();
  }, [path, refresh]);
  if (!path) return { value: null, error: null, loading: false };
  return result.path === path && result.refresh === refresh ? { ...result, loading: false } : { value: null, error: null, loading: true };
}

export function Notice({ children, tone = 'neutral' }) {
  if (!children) return null;
  return <p className={`notice ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</p>;
}

export const statusLabels = {
  received: 'Received', in_review: 'In review', needs_info: 'Action needed', confirmed: 'Confirmed',
  completed: 'Completed', canceled: 'Canceled', referred: 'Referred',
};

export function Status({ status }) {
  return <span className={`status status-${status}`}>{statusLabels[status] || status}</span>;
}

export function when(value, timeZone = 'Asia/Manila') {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(value));
}

export function pesos(minor) {
  return new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(minor / 100);
}

export function Field({ label, children, hint }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function RequestFields({ service, record, disabled = false }) {
  return <fieldset className="fields" disabled={disabled}>
    <legend className="sr-only">Request details</legend>
    <Field label="Full name"><input name="name" autoComplete="name" defaultValue={record?.requester_name} required maxLength={140} /></Field>
    {service.booking_required && <Field label="Preferred date (optional)" hint="The parish office confirms bookings after review."><input name="preferredOn" type="date" defaultValue={record?.preferred_on || ''} /></Field>}
    {service.fields.map(field => <Field key={field.key} label={`${field.label}${field.required ? '' : ' (optional)'}`}>
      <input name={`answer.${field.key}`} type={field.type} required={field.required} maxLength={400} defaultValue={record?.answers?.[field.key] || ''} />
    </Field>)}
  </fieldset>;
}

export function requestBody(form, service) {
  return {
    serviceId: service.id,
    serviceVersion: service.version,
    name: form.get('name'),
    preferredOn: form.get('preferredOn'),
    answers: Object.fromEntries(service.fields.map(field => [field.key, form.get(`answer.${field.key}`)])),
  };
}
