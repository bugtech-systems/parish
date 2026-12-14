'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api, Field, Notice, RequestFields, requestBody, useData } from '../ui';

export default function PublicRequest() {
  const parishes = useData('/public/parishes');
  const [slug, setSlug] = useState('');
  const listing = useData(slug ? `/public/parishes/${encodeURIComponent(slug)}/services` : null);
  const [selected, setSelected] = useState('');
  const [email, setEmail] = useState('');
  const [challenge, setChallenge] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [created, setCreated] = useState(null);
  const service = listing.value?.services.find(item => item.id === selected);

  async function sendCode() {
    setBusy(true);
    setMessage('');
    try {
      setChallenge(await api('/public/contact', { method: 'POST', body: { parish: slug, email } }));
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage('');
    try {
      setCreated(await api('/public/requests', { method: 'POST', body: {
        ...requestBody(form, service), parish: slug, email, challengeId: challenge.challengeId, code: form.get('code'),
      } }));
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  return <div className="shell page narrow">
    <header className="page-heading"><h1>Request a service</h1><p>Submit your details to the parish office for review.</p></header>
    {created ? <section className="card success-card" aria-labelledby="received-title">
      <h2 id="received-title">Request received</h2>
      <p>Save both values now. You’ll need them to check the request privately.</p>
      <dl className="credentials"><dt>Reference</dt><dd>{created.reference}</dd><dt>Private tracking key</dt><dd>{created.trackingKey}</dd></dl>
      <Link className="button primary" href="/track">Track a request</Link>
    </section> : <form className="card form" onSubmit={submit}>
      <Notice tone="error">{message || parishes.error?.message || listing.error?.message}</Notice>
      <Field label="Parish"><select required value={slug} disabled={busy || parishes.loading}
        onChange={event => { setSlug(event.target.value); setSelected(''); setChallenge(null); }}>
        <option value="">{parishes.loading ? 'Loading parishes…' : 'Choose a parish'}</option>
        {parishes.value?.map(parish => <option key={parish.slug} value={parish.slug}>{parish.name}</option>)}
      </select></Field>
      {slug && <Field label="Service"><select required value={selected} disabled={busy || listing.loading}
        onChange={event => setSelected(event.target.value)}>
        <option value="">{listing.loading ? 'Loading services…' : 'Choose a service'}</option>
        {listing.value?.services.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select></Field>}
      {service && <>
        {service.description && <p>{service.description}</p>}
        <RequestFields key={service.id} service={service} disabled={busy} />
        <div className="email-row">
          <Field label="Email address"><input type="email" autoComplete="email" required maxLength={254} value={email}
            disabled={busy} onChange={event => { setEmail(event.target.value); setChallenge(null); }} /></Field>
          <button className="button secondary" type="button" disabled={busy || !email.trim()} onClick={sendCode}>{challenge ? 'Send a new code' : 'Send verification code'}</button>
        </div>
        {challenge && <>
          <Notice>{challenge.developmentCode ? `Development verification code: ${challenge.developmentCode}` : 'Check your email for the verification code.'}</Notice>
          <Field label="Verification code"><input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required maxLength={6} disabled={busy} /></Field>
        </>}
        <div className="actions"><button className="button primary" disabled={busy || !challenge}>{busy ? 'Please wait…' : 'Submit request'}</button></div>
      </>}
    </form>}
  </div>;
}
