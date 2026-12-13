import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { PublicFooter } from '../components/Layout';

export default function Setup() {
  const [tab, setTab] = useState('create');
  const [name, setName] = useState('');
  const [entityType, setEntityType] = useState('llc');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { refreshMe, selectOrg } = useAuth();
  const navigate = useNavigate();

  const createOrg = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const org = await api('/api/orgs', {
        method: 'POST',
        body: { name, entity_type: entityType },
      });
      await refreshMe();
      selectOrg(org);
      navigate('/app');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const acceptInvite = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await api(`/api/invites/${code.trim()}/accept`, { method: 'POST' });
      await refreshMe();
      if (data.org) selectOrg(data.org);
      navigate('/app');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="public-page auth-page">
      <div className="auth-card auth-wide">
        <h1>Join ReceiptWise</h1>
        <div className="tabs">
          <button type="button" className={tab === 'create' ? 'active' : ''} onClick={() => setTab('create')}>
            Create organization
          </button>
          <button type="button" className={tab === 'invite' ? 'active' : ''} onClick={() => setTab('invite')}>
            Accept invite
          </button>
        </div>
        {error && <div className="alert alert-error">{error}</div>}

        {tab === 'create' ? (
          <form onSubmit={createOrg}>
            <label>
              Organization name
              <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
            </label>
            <label>
              Entity type
              <select value={entityType} onChange={(e) => setEntityType(e.target.value)}>
                <option value="sole_proprietor">Sole proprietor</option>
                <option value="llc">LLC</option>
                <option value="s_corp">S-Corp</option>
              </select>
            </label>
            <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
              {busy ? 'Creating…' : 'Create organization'}
            </button>
          </form>
        ) : (
          <form onSubmit={acceptInvite}>
            <label>
              Invite code
              <input value={code} onChange={(e) => setCode(e.target.value)} required placeholder="Paste invite code" />
            </label>
            <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
              {busy ? 'Joining…' : 'Accept invite'}
            </button>
          </form>
        )}
      </div>
      <PublicFooter />
    </div>
  );
}
