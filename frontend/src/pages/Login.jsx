import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, fetchCsrf } from '../api';
import { useAuth } from '../context/AuthContext';
import { PublicFooter } from '../components/Layout';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { refreshMe } = useAuth();
  const navigate = useNavigate();

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await fetchCsrf();
      await api('/api/login', { method: 'POST', body: { email, password } });
      const data = await refreshMe();
      if (data?.memberships?.length) navigate('/app');
      else navigate('/setup');
    } catch (err) {
      setError(err.message || 'Invalid email or password');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="public-page auth-page">
      <div className="auth-card">
        <h1>Log in</h1>
        <p className="muted">Welcome back to ReceiptWise</p>
        {error && <div className="alert alert-error">{error}</div>}
        <form onSubmit={onSubmit}>
          <label>
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label>
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
          </label>
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Signing in…' : 'Log in'}
          </button>
        </form>
        <p className="auth-switch">
          No account? <Link to="/signup">Sign up</Link>
        </p>
      </div>
      <PublicFooter />
    </div>
  );
}
