import Link from 'next/link';
import './styles.css';

export const metadata = {
  title: { default: 'Parish Office', template: '%s | Parish Office' },
  description: 'Public parish services and the staff parish management workspace.',
};

export default function RootLayout({ children }) {
  return <html lang="en">
    <body>
      <a href="#main" className="skip">Skip to main content</a>
      <header className="topbar">
        <div className="shell header-row">
          <Link className="wordmark" href="/"><span className="crest" aria-hidden="true">✦</span> Parish Office</Link>
          <nav aria-label="Main navigation">
            <Link href="/request">Request a service</Link>
            <Link href="/track">Track a request</Link>
            <Link className="desk-nav" href="/desk">Staff desk</Link>
          </nav>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className="site-footer"><div className="shell">Parish Management System</div></footer>
    </body>
  </html>;
}
