import { Link } from 'react-router-dom';
import { PublicFooter } from '../components/Layout';

export default function Landing() {
  return (
    <div className="public-page landing">
      <header className="public-header">
        <span className="brand-mark">ReceiptWise</span>
        <div className="public-nav">
          <Link to="/login">Log in</Link>
          <Link to="/signup" className="btn btn-primary">Sign up</Link>
        </div>
      </header>
      <section className="hero">
        <h1 className="brand-hero">ReceiptWise</h1>
        <p className="hero-sub">
          Multi-user business expense tracking with receipts, approvals, and export-ready reports.
        </p>
        <div className="hero-cta">
          <Link to="/signup" className="btn btn-primary btn-lg">Get started</Link>
          <Link to="/login" className="btn btn-ghost btn-lg">Log in</Link>
        </div>
      </section>
      <PublicFooter />
    </div>
  );
}
