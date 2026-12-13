import { Link } from 'react-router-dom';
import { PublicFooter } from '../components/Layout';

export default function NotFound() {
  return (
    <div className="public-page error-page">
      <h1>404</h1>
      <p>That page was not found.</p>
      <Link to="/" className="btn btn-primary">Go home</Link>
      <PublicFooter />
    </div>
  );
}

export function Forbidden() {
  return (
    <div className="public-page error-page">
      <h1>403</h1>
      <p>You do not have permission to view this page.</p>
      <Link to="/app" className="btn btn-primary">Back to dashboard</Link>
      <PublicFooter />
    </div>
  );
}
