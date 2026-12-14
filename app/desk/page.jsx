'use client';

import { useState } from 'react';
import { api, Field, Notice, RequestFields, requestBody, Status, statusLabels, useData, when } from '../ui';
import { CasePanel, DioceseDesk, Collections, Settings } from './screens';

function SignIn({ onSignedIn }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage('');
    try {
      await api('/session', { method: 'POST', body: { email: form.get('email'), password: form.get('password') } });
      onSignedIn();
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  return <div className="shell page narrow"><header className="page-heading"><h1>Staff sign-in</h1><p>Open your parish or diocesan workspace.</p></header>
    <form className="card form" onSubmit={submit}>
      <Notice tone="error">{message}</Notice>
      <Field label="Staff email"><input name="email" autoComplete="username" type="email" required /></Field>
      <Field label="Password"><input name="password" autoComplete="current-password" type="password" required /></Field>
      <div><button className="button primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></div>
    </form>
  </div>;
}

function StaffIntake({ onCreated }) {
  const services = useData('/staff/services');
  const [selected, setSelected] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const service = services.value?.find(item => item.id === selected);

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setMessage('');
    setBusy(true);
    try {
      const created = await api('/staff/requests', { method: 'POST', body: { ...requestBody(form, service), email: form.get('email') } });
      onCreated(created.id);
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  return <section className="card form">
    <h2>New desk request</h2>
    <Notice tone="error">{message || services.error?.message}</Notice>
    <form className="form" onSubmit={submit}>
      <Field label="Service"><select value={selected} required onChange={event => setSelected(event.target.value)} disabled={busy || services.loading}>
        <option value="">{services.loading ? 'Loading services…' : 'Choose a service'}</option>
        {services.value?.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select></Field>
      {service && <>
        <RequestFields key={service.id} service={service} disabled={busy} />
        <Field label="Contact email (optional)"><input name="email" type="email" maxLength={254} disabled={busy} /></Field>
        <div><button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Create request'}</button></div>
      </>}
    </form>
  </section>;
}

function RequestList({ refresh, onOpen, zone }) {
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const params = new URLSearchParams({ status, q: search });
  const requests = useData(`/staff/requests?${params}`, refresh);
  return <section className="card panel">
    <h2>Request queue</h2>
    <form className="filter-row" onSubmit={event => { event.preventDefault(); setSearch(new FormData(event.currentTarget).get('search')); }}>
      <Field label="Search by name or reference"><input name="search" type="search" maxLength={140} /></Field>
      <Field label="Status"><select value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>
        {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></Field>
      <button className="button secondary">Search</button>
    </form>
    <Notice tone="error">{requests.error?.message}</Notice>
    {requests.loading && <Notice>Loading requests…</Notice>}
    {requests.value?.length === 0 && <Notice>No requests match these filters.</Notice>}
    {requests.value?.length > 0 && <div className="table-scroll"><table>
      <thead><tr><th scope="col">Reference</th><th scope="col">Requester</th><th scope="col">Service</th><th scope="col">Status</th><th scope="col">Updated</th></tr></thead>
      <tbody>{requests.value.map(row => <tr key={row.id}>
        <td><button className="text-action" onClick={() => onOpen(row.id)}>{row.reference}</button></td>
        <td>{row.requester_name}</td><td>{row.service_title}</td><td><Status status={row.status} /></td><td>{when(row.updated_at, zone)}</td>
      </tr>)}</tbody>
    </table></div>}
  </section>;
}

function ParishDesk({ user }) {
  const [view, setView] = useState('queue');
  const [selected, setSelected] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const admin = user.role === 'parish_admin';
  const views = [['queue', 'Requests'], ['intake', 'New desk request'], ['collections', 'Collections'], ...(admin ? [['settings', 'Settings']] : [])];
  function show(view) { setSelected(null); setView(view); }
  function open(id) { setSelected(id); setView('queue'); }

  return <>
    <nav className="toolbar" aria-label="Parish desk sections">{views.map(([id, label]) => <button type="button" className="tab"
      key={id} aria-current={view === id ? 'true' : undefined} onClick={() => show(id)}>{label}</button>)}</nav>
    {view === 'queue' && (selected ? <CasePanel key={selected} id={selected} user={user} onBack={() => show('queue')} onChange={() => setRefresh(value => value + 1)} />
      : <RequestList refresh={refresh} onOpen={open} zone={user.time_zone} />)}
    {view === 'intake' && <StaffIntake onCreated={open} />}
    {view === 'collections' && <Collections user={user} />}
    {view === 'settings' && <Settings />}
  </>;
}

export default function DeskPage() {
  const [session, setSession] = useState(0);
  const [error, setError] = useState('');
  const account = useData('/staff/me', session);
  if (account.loading) return <div className="shell page"><Notice>Opening staff desk…</Notice></div>;
  if (account.error?.status === 401) return <SignIn onSignedIn={() => setSession(value => value + 1)} />;
  if (account.error) return <div className="shell page"><Notice tone="error">{account.error.message}</Notice></div>;
  const user = account.value;
  if (!user) return null;

  async function signOut() {
    try { await api('/session', { method: 'DELETE' }); setSession(value => value + 1); }
    catch (reason) { setError(reason.message); }
  }

  return <div className="shell page desk">
    <header className="page-heading desk-heading"><div><p className="eyebrow">{user.parish_id ? user.diocese_name : 'Diocesan oversight'}</p>
      <h1>{user.parish_name || user.diocese_name}</h1><p>{user.display_name}</p></div>
      <button className="button secondary" onClick={signOut}>Sign out</button>
    </header>
    <Notice tone="error">{error}</Notice>
    {user.role === 'diocese_observer' ? <DioceseDesk user={user} /> : <ParishDesk user={user} />}
  </div>;
}
