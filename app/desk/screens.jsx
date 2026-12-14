'use client';

import { useRef, useState } from 'react';
import { api, Field, Notice, pesos, RequestFields, requestBody, Status, useData, when } from '../ui';

function useAction(onSuccess) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(path, options) {
    if (busy) return false;
    setBusy(true);
    setError('');
    try {
      const value = await api(path, options);
      onSuccess(value);
      return true;
    } catch (problem) { setError(problem.message); return false; }
    finally { setBusy(false); }
  }
  return { run, busy, error };
}

function Booking({ onBook, busy }) {
  return <form className="form plain" onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onBook({ startsAt: `${data.get('start')}:00+08:00`, endsAt: `${data.get('end')}:00+08:00`, venue: data.get('venue') });
  }}>
    <div className="fields two"><Field label="Start (Philippine time)"><input name="start" type="datetime-local" required /></Field>
      <Field label="End (Philippine time)"><input name="end" type="datetime-local" required /></Field></div>
    <Field label="Venue"><input name="venue" required maxLength={120} /></Field>
    <div><button className="button primary" disabled={busy}>Confirm booking</button></div>
  </form>;
}

function AccessGrants({ id }) {
  const [version, setVersion] = useState(0);
  const grants = useData(`/staff/requests/${id}/grants`, version);
  const observers = useData('/staff/observers');
  const action = useAction(() => setVersion(value => value + 1));
  return <div className="form plain">
    <p>Case access is read-only and expires after seven days.</p>
    <Notice tone="error">{action.error || grants.error?.message || observers.error?.message}</Notice>
    {grants.value?.map(grant => <div className="row" key={grant.observer_id}>
      <span>{grant.display_name} · {grant.revoked_at ? 'Revoked' : `Expires ${when(grant.expires_at)}`}</span>
      {!grant.revoked_at && <button className="button secondary" disabled={action.busy}
        onClick={() => action.run(`/staff/requests/${id}/grants/${grant.observer_id}`, { method: 'DELETE' })}>Revoke access</button>}
    </div>)}
    <form className="form plain" onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      if (await action.run(`/staff/requests/${id}/grants`, { method: 'POST', body: { observerId: fields.get('observer'), reason: fields.get('reason') } })) form.reset();
    }}>
      <Field label="Diocesan reviewer"><select name="observer" required><option value="">Select a reviewer</option>
        {observers.value?.map(row => <option key={row.id} value={row.id}>{row.display_name}</option>)}
      </select></Field>
      <Field label="Reason for access"><input name="reason" required maxLength={400} /></Field>
      <div><button className="button secondary" disabled={action.busy || !observers.value?.length}>Grant case access</button></div>
    </form>
  </div>;
}

function CaseControls({ record, admin, onRefresh }) {
  const [selected, setSelected] = useState(record.completed_steps);
  const referralOptions = useData(['received', 'in_review', 'needs_info'].includes(record.status) ? '/staff/referrals' : null);
  const action = useAction(onRefresh);
  const id = record.id;
  const endpoint = `/staff/requests/${id}`;
  const open = ['received', 'in_review', 'needs_info'].includes(record.status);
  const canReview = ['in_review', 'needs_info'].includes(record.status);
  const allChecked = record.steps.every(step => record.completed_steps.includes(step));
  const change = (status, values = {}) => action.run(endpoint, { method: 'PATCH', body: { action: status, revision: record.revision, ...values } });

  return <div className="panel">
    <Notice tone="error">{action.error || referralOptions.error?.message}</Notice>
    <div className="actions">
      {['received', 'needs_info'].includes(record.status) && <button className="button primary" disabled={action.busy} onClick={() => change('in_review')}>Open review</button>}
      {record.status === 'confirmed' && <button className="button secondary" disabled={action.busy} onClick={() => change('in_review')}>Release booking for rescheduling</button>}
      {(record.status === 'confirmed' || (!record.booking_required && record.status === 'in_review')) &&
        <button className="button primary" disabled={action.busy || !allChecked} onClick={() => change('completed')}>Mark completed</button>}
    </div>
    {canReview && <section className="subsection"><h3>Review checklist</h3>
      {record.steps.length ? <form className="form plain" onSubmit={event => { event.preventDefault(); change('checklist', { steps: selected }); }}>
        {record.steps.map(step => <label className="check" key={step}><input type="checkbox" checked={selected.includes(step)}
          onChange={event => setSelected(current => event.target.checked ? [...current, step] : current.filter(item => item !== step))} />{step}</label>)}
        <div><button className="button secondary" disabled={action.busy}>Save checklist</button></div>
      </form> : <p>This service has no review steps.</p>}
    </section>}
    {record.status === 'in_review' && record.booking_required && <section className="subsection"><h3>Booking</h3>
      {allChecked ? <Booking busy={action.busy} onBook={values => change('confirmed', values)} /> : <p>Save the completed checklist before confirming the booking.</p>}
    </section>}
    {open && <details className="expand"><summary>Edit intake details</summary>
      <form className="form plain" onSubmit={event => { event.preventDefault(); change('intake', requestBody(new FormData(event.currentTarget), record)); }}>
        <RequestFields service={record} record={record} disabled={action.busy} />
        <div><button className="button secondary" disabled={action.busy}>Save intake details</button></div>
      </form>
    </details>}
    {(open || record.status === 'confirmed') && <details className="expand"><summary>Request more information or cancel</summary>
      <form className="form plain" onSubmit={event => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        change(values.get('status'), { reason: values.get('reason') });
      }}>
        <Field label="Action"><select name="status">
          {record.status === 'in_review' && <option value="needs_info">Request more information</option>}
          <option value="canceled">Cancel request</option>
        </select></Field>
        <Field label="Office reason"><input name="reason" maxLength={400} required /></Field>
        <div><button className="button secondary" disabled={action.busy}>Update status</button></div>
      </form>
    </details>}
    {open && referralOptions.value?.length > 0 && <details className="expand"><summary>Refer to another parish</summary>
      <form className="form plain" onSubmit={event => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        action.run(`${endpoint}/referral`, { method: 'POST', body: { serviceId: values.get('service'), reason: values.get('reason'), revision: record.revision } });
      }}>
        <Field label="Destination service"><select name="service" required><option value="">Select a parish and service</option>
          {referralOptions.value.map(row => <option value={row.service_id} key={row.service_id}>{row.name} · {row.title}</option>)}
        </select></Field>
        <Field label="Reason for referral"><input name="reason" maxLength={400} required /></Field>
        <div><button className="button secondary" disabled={action.busy}>Refer request</button></div>
      </form>
    </details>}
    {admin && <details className="expand"><summary>Diocesan case access</summary><AccessGrants id={id} /></details>}
  </div>;
}

export function CasePanel({ id, user, onBack, onChange = () => {} }) {
  const [version, setVersion] = useState(0);
  const item = useData(`/staff/requests/${id}`, version);
  const record = item.value;
  return <div className="panel">
    <div className="actions"><button className="button secondary" onClick={onBack}>Back to requests</button><button className="button secondary" onClick={() => setVersion(value => value + 1)}>Refresh</button></div>
    <Notice tone="error">{item.error?.message}</Notice>
    {item.loading && <Notice>Loading request…</Notice>}
    {record && <div className="detail-grid">
      <article className="card panel">
        <div className="row"><div><p className="eyebrow">{record.reference}</p><h2>{record.service_title}</h2></div><Status status={record.status} /></div>
        <dl className="details-list"><dt>Parish</dt><dd>{record.parish_name}</dd><dt>Requester</dt><dd>{record.requester_name}</dd>
          <dt>Contact email</dt><dd>{record.email || '—'}</dd><dt>Preferred date</dt><dd>{record.preferred_on || '—'}</dd>
          {record.starts_at && <><dt>Confirmed slot</dt><dd>{when(record.starts_at, record.time_zone)} at {record.venue}</dd></>}
          {record.fields.map(field => <div className="definition-pair" key={field.key}><dt>{field.label}</dt><dd>{record.answers[field.key] || '—'}</dd></div>)}
        </dl>
        {user.role !== 'diocese_observer' && <CaseControls key={version} record={record} admin={user.role === 'parish_admin'}
          onRefresh={() => { setVersion(value => value + 1); onChange(); }} />}
      </article>
      <aside className="card panel"><h3>Activity</h3><ol className="timeline">{record.events.map((entry, index) => <li key={index}>
        <strong>{entry.action.replaceAll('_', ' ')}</strong><span>{when(entry.created_at, record.time_zone)}{entry.display_name && ` · ${entry.display_name}`}</span>
        {entry.detail && <p>{entry.detail}</p>}
      </li>)}</ol></aside>
    </div>}
  </div>;
}

export function DioceseDesk({ user }) {
  const [selected, setSelected] = useState(null);
  const data = useData('/staff/diocese');
  if (selected) return <CasePanel id={selected} user={user} onBack={() => setSelected(null)} />;
  return <div className="panel">
    <Notice tone="error">{data.error?.message}</Notice>
    {data.loading && <Notice>Loading diocesan totals…</Notice>}
    {data.value && <>
      <section className="card panel"><h2>Parish request totals</h2><div className="table-scroll"><table>
        <thead><tr>{['Parish', 'Total', 'In progress', 'Confirmed', 'Completed'].map(title => <th scope="col" key={title}>{title}</th>)}</tr></thead>
        <tbody>{data.value.summary.map(row => <tr key={row.name}><td>{row.name}</td><td>{row.total}</td><td>{row.active}</td><td>{row.confirmed}</td><td>{row.completed}</td></tr>)}</tbody>
      </table></div></section>
      <section className="card panel"><h2>Granted case access</h2>
        {data.value.grants.length ? data.value.grants.map(row => <div className="row" key={row.id}>
          <span>{row.parish_name} · Access ends {when(row.expires_at)}</span><button className="text-action" onClick={() => setSelected(row.id)}>{row.reference}</button>
        </div>) : <p>No parish has granted you access to an individual case.</p>}
      </section>
    </>}
  </div>;
}

export function Collections({ user }) {
  const [date, setDate] = useState('');
  const [version, setVersion] = useState(0);
  const [method, setMethod] = useState('cash');
  const submission = useRef(null);
  const report = useData(`/staff/collections${date ? `?date=${encodeURIComponent(date)}` : ''}`, version);
  const action = useAction(() => { setDate(''); setVersion(value => value + 1); });
  return <div className="detail-grid">
    <section className="card panel"><div className="row"><h2>Daily collections</h2><Field label="Report date">
      <input type="date" value={date || report.value?.date || ''} onChange={event => setDate(event.target.value)} />
    </Field></div>
      <Notice tone="error">{report.error?.message}</Notice>
      {report.loading && <Notice>Loading collections…</Notice>}
      {report.value && <>
        <div className="totals"><div><span>Cash</span><strong>{pesos(report.value.totals.cash)}</strong></div>
          <div><span>Verified transfers</span><strong>{pesos(report.value.totals.verified_transfer)}</strong></div></div>
        {report.value.entries.length ? <div className="table-scroll"><table><thead><tr><th scope="col">Category</th><th scope="col">Amount</th><th scope="col">Reference</th><th scope="col">Status</th></tr></thead>
          <tbody>{report.value.entries.map(row => <tr key={row.id}><td>{row.category.replaceAll('_', ' ')}</td><td>{pesos(row.amount_minor)}</td>
            <td>{row.payment_reference || row.request_reference || '—'}</td><td>{row.voided_at ? `Voided · ${row.void_reason}` : 'Recorded'}
              {!row.voided_at && user.role === 'parish_admin' && <details className="expand compact"><summary>Void</summary>
                <form className="form plain" onSubmit={event => { event.preventDefault(); action.run(`/staff/collections/${row.id}/void`,
                  { method: 'POST', body: { reason: new FormData(event.currentTarget).get('reason') } }); }}>
                  <Field label="Void reason"><input required maxLength={400} name="reason" /></Field><button className="button secondary" disabled={action.busy}>Confirm void</button>
                </form>
              </details>}
            </td></tr>)}</tbody></table></div> : <Notice>No collections recorded for this date.</Notice>}
      </>}
    </section>
    <section className="card panel"><h2>Record a collection</h2><Notice tone="error">{action.error}</Notice>
      <form className="form plain" onSubmit={async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const values = Object.fromEntries(new FormData(form));
        submission.current ||= crypto.randomUUID();
        if (await action.run('/staff/collections', { method: 'POST', body: { ...values, submissionId: submission.current } })) {
          form.reset();
          setMethod('cash');
          submission.current = null;
        }
      }}>
        <Field label="Method"><select name="method" value={method} onChange={event => setMethod(event.target.value)}>
          <option value="cash">Cash</option><option value="verified_transfer">Verified external transfer</option>
        </select></Field>
        <Field label="Category"><select name="category"><option value="donation">Donation</option><option value="offering">Offering</option><option value="approved_charge">Approved charge</option></select></Field>
        <Field label="Amount in PHP"><input name="amount" required inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" /></Field>
        <Field label={method === 'cash' ? 'Payment reference (optional)' : 'External payment reference'}><input name="paymentReference" required={method !== 'cash'} maxLength={120} /></Field>
        <Field label="Request reference (optional)"><input name="requestReference" maxLength={40} /></Field>
        <div><button className="button primary" disabled={action.busy}>Record amount</button></div>
      </form>
    </section>
  </div>;
}

function ServiceEditor({ service, onSaved }) {
  const [fields, setFields] = useState(service.fields);
  const action = useAction(onSaved);
  function update(index, field) { setFields(values => values.map((value, i) => i === index ? { ...value, ...field } : value)); }
  return <form className="form plain" onSubmit={event => {
    event.preventDefault();
    const value = new FormData(event.currentTarget);
    action.run(`/staff/services/${service.id}`, { method: 'PUT', body: {
      version: service.version, title: value.get('title'), description: value.get('description'),
      bookingRequired: value.has('booking'), publicIntake: value.has('public'), fields,
      steps: value.get('steps').split('\n').map(line => line.trim()).filter(Boolean),
    } });
  }}>
    <Notice tone="error">{action.error}</Notice>
    <Field label="Service name"><input name="title" required maxLength={100} defaultValue={service.title} /></Field>
    <Field label="Public instructions"><textarea name="description" maxLength={700} defaultValue={service.description} /></Field>
    <label className="check"><input type="checkbox" name="booking" defaultChecked={service.booking_required} />Staff confirm a booking before completion</label>
    <label className="check"><input type="checkbox" name="public" defaultChecked={service.public_intake} />Offer this service in public intake</label>
    <fieldset className="fields"><legend>Intake fields</legend>
      {fields.map((field, index) => <div key={field.key} className="field-editor">
        <Field label="Field label"><input value={field.label} maxLength={100} required onChange={event => update(index, { label: event.target.value })} /></Field>
        <Field label="Field type"><select value={field.type} onChange={event => update(index, { type: event.target.value })}><option value="text">Text</option><option value="date">Date</option></select></Field>
        <label className="check"><input type="checkbox" checked={field.required} onChange={event => update(index, { required: event.target.checked })} />Required</label>
        <button className="button secondary" type="button" aria-label={`Remove ${field.label || 'field'}`} onClick={() => setFields(values => values.filter(value => value.key !== field.key))}>Remove</button>
      </div>)}
      <div><button type="button" className="button secondary" disabled={fields.length >= 20}
        onClick={() => setFields(values => [...values, { key: `f_${crypto.randomUUID().replaceAll('-', '')}`, label: '', type: 'text', required: false }])}>Add field</button></div>
    </fieldset>
    <Field label="Review steps" hint="Enter one step per line in the order staff should see them."><textarea name="steps" rows={5} defaultValue={service.steps.join('\n')} /></Field>
    <div><button className="button primary" disabled={action.busy}>Publish next version</button></div>
  </form>;
}

export function Settings() {
  const [selected, setSelected] = useState('');
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState('');
  const services = useData('/staff/services', version);
  const policy = useData('/staff/register-policy');
  const action = useAction(() => setNotice('Register settings saved.'));
  const service = services.value?.find(item => item.id === selected);
  return <div className="panel">
    <Notice>{notice}</Notice>
    <Notice tone="error">{policy.error?.message || services.error?.message || action.error}</Notice>
    <section className="card panel"><h2>Parish service settings</h2>
      <Field label="Service"><select value={selected} onChange={event => { setSelected(event.target.value); setNotice(''); }}>
        <option value="">Choose a service to update</option>{services.value?.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select></Field>
      {service && <><p>Version {service.version}. Existing requests keep the version used at intake.</p>
        <ServiceEditor key={`${service.id}-${service.version}`} service={service}
          onSaved={result => { setNotice(`Published service version ${result.version}.`); setVersion(value => value + 1); }} /></>}
    </section>
    {policy.value && <section className="card panel"><h2>Register policy</h2><form className="form plain" onSubmit={event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget));
      action.run('/staff/register-policy', { method: 'PUT', body: values });
    }}>
      <Field label="Authoritative register"><select name="authority" defaultValue={policy.value.register_authority}>
        <option value="paper">Paper register</option><option value="digital">Digital register</option>
      </select></Field>
      <Field label="Transition date (optional)"><input type="date" name="transitionOn" defaultValue={policy.value.register_transition_on || ''} /></Field>
      <div><button className="button secondary" disabled={action.busy}>Save register settings</button></div>
    </form></section>}
  </div>;
}
