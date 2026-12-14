'use client';

import { useState } from 'react';
import { api, Field, Notice, Status, when } from '../ui';

export default function Track() {
  const [result, setResult] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function track(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setMessage('');
    setResult(null);
    try {
      setResult(await api('/public/status', { method: 'POST', body: { reference: data.get('reference'), trackingKey: data.get('key') } }));
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  return <div className="shell page narrow">
    <header className="page-heading"><h1>Track a request</h1><p>Use the reference and private tracking key from your confirmation.</p></header>
    <form className="card form" onSubmit={track}>
      <Notice tone="error">{message}</Notice>
      <Field label="Request reference"><input required name="reference" maxLength={40} autoCapitalize="characters" /></Field>
      <Field label="Private tracking key"><input required name="key" maxLength={90} autoComplete="off" spellCheck={false} /></Field>
      <div><button className="button primary" disabled={busy}>{busy ? 'Checking…' : 'Check status'}</button></div>
    </form>
    {result && <section className="card result" aria-live="polite">
      <h2>{result.parish_name}</h2><Status status={result.status} />
      {result.starts_at && <p>{when(result.starts_at, result.time_zone)} at {result.venue}</p>}
      {result.status === 'needs_info' && <p>Contact the parish office to complete the outstanding requirements.</p>}
    </section>}
  </div>;
}
