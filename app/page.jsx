import Link from 'next/link';

export default function Home() {
  return <>
    <section className="welcome">
      <div className="shell welcome-grid">
        <div>
          <p className="eyebrow light">Parish services</p>
          <h1>Start your parish request.</h1>
          <p className="hero-text">Choose your parish and submit a service request. The parish office will review the details and confirm any booking.</p>
          <div className="actions"><Link className="button gold" href="/request">Request a service</Link><Link className="button on-dark" href="/track">Track a request</Link></div>
        </div>
        <aside className="welcome-note">
          <h2>Before you submit</h2>
          <ul><li>Choose the parish that will handle the service or holds the register you need.</li><li>Use an email address you can verify.</li><li>Keep your request reference and private tracking key.</li></ul>
        </aside>
      </div>
    </section>
    <section className="shell section">
      <h2>Services you can request</h2>
      <div className="card-grid">
        <article className="card"><h3>Sacraments and preparation</h3><p>Baptism, Confirmation, First Holy Communion, and church weddings.</p></article>
        <article className="card"><h3>Records and certificates</h3><p>Request a certificate from the parish that holds the original record.</p></article>
        <article className="card"><h3>Mass and pastoral services</h3><p>Mass intentions, funeral arrangements, blessings, and pastoral visits.</p></article>
      </div>
    </section>
  </>;
}
