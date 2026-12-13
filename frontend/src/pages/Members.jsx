import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';

const ROLES = ['admin', 'employee', 'accountant'];

export default function Members() {
  const { currentOrg, canManageMembers, role } = useAuth();
  const [members, setMembers] = useState([]);
  const [inviteRole, setInviteRole] = useState('employee');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    if (!currentOrg) return;
    setLoading(true);
    try {
      const data = await api(`/api/orgs/${currentOrg.id}/members`);
      setMembers(data.members || []);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [currentOrg]);

  const createInvite = async () => {
    setError('');
    setMsg('');
    try {
      const inv = await api(`/api/orgs/${currentOrg.id}/invites`, {
        method: 'POST',
        body: { role: inviteRole },
      });
      setInviteCode(inv.code);
      setMsg(`Invite created. Share code: ${inv.code}`);
    } catch (err) {
      setError(err.message);
    }
  };

  const changeRole = async (userId, newRole) => {
    setError('');
    try {
      await api(`/api/orgs/${currentOrg.id}/members/${userId}`, {
        method: 'PATCH',
        body: { role: newRole },
      });
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const removeMember = async (userId) => {
    if (!window.confirm('Remove this member?')) return;
    try {
      await api(`/api/orgs/${currentOrg.id}/members/${userId}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="page">
      <h1>Members</h1>
      <p className="muted">Your role: <strong>{role}</strong></p>
      {error && <div className="alert alert-error">{error}</div>}
      {msg && <div className="alert alert-ok">{msg}</div>}

      {loading ? (
        <div className="loading">Loading…</div>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Email</th>
              <th>Role</th>
              {canManageMembers && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id}>
                <td>{m.email}</td>
                <td>
                  {canManageMembers && m.role !== 'owner' ? (
                    <select
                      value={m.role}
                      onChange={(e) => changeRole(m.user_id, e.target.value)}
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                      <option value="owner">owner</option>
                    </select>
                  ) : (
                    <span className={`role-badge role-${m.role}`}>{m.role}</span>
                  )}
                </td>
                {canManageMembers && (
                  <td>
                    {m.role !== 'owner' && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeMember(m.user_id)}>
                        Remove
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {canManageMembers && (
        <div className="panel">
          <h2>Invite member</h2>
          <div className="inline-form">
            <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <button type="button" className="btn btn-primary" onClick={createInvite}>
              Create invite
            </button>
          </div>
          {inviteCode && (
            <p className="invite-code">Code: <code>{inviteCode}</code></p>
          )}
        </div>
      )}

      {!canManageMembers && (
        <p className="muted">Only the owner can invite, change roles, or remove members.</p>
      )}
    </div>
  );
}
