import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, clearAccessToken, fetchCsrf } from '../api';
import { connectSocket, disconnectSocket, joinOrg } from '../socket';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [memberships, setMemberships] = useState([]);
  const [currentOrg, setCurrentOrg] = useState(null); // {id, name, role, ...}
  const [loading, setLoading] = useState(true);

  const refreshMe = useCallback(async () => {
    try {
      await fetchCsrf();
      const data = await api('/api/me');
      setUser(data.user);
      setMemberships(data.memberships || []);
      // Keep current org in sync with memberships
      setCurrentOrg((prev) => {
        if (!prev) {
          const saved = localStorage.getItem('rw_org_id');
          const found = (data.memberships || []).find((m) => String(m.id) === saved);
          return found || data.memberships?.[0] || null;
        }
        const updated = (data.memberships || []).find((m) => m.id === prev.id);
        return updated || data.memberships?.[0] || null;
      });
      connectSocket();
      return data;
    } catch {
      setUser(null);
      setMemberships([]);
      setCurrentOrg(null);
      disconnectSocket();
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  useEffect(() => {
    if (currentOrg?.id) {
      localStorage.setItem('rw_org_id', String(currentOrg.id));
      joinOrg(currentOrg.id);
    }
  }, [currentOrg?.id]);

  const selectOrg = (org) => setCurrentOrg(org);

  const logout = async () => {
    try {
      await api('/api/logout', { method: 'POST' });
    } catch { /* ignore */ }
    clearAccessToken();
    setUser(null);
    setMemberships([]);
    setCurrentOrg(null);
    disconnectSocket();
  };

  const role = currentOrg?.role || null;
  const isAdmin = role === 'owner' || role === 'admin';
  const canWrite = role === 'owner' || role === 'admin' || role === 'employee';
  const canExport = role === 'owner' || role === 'admin' || role === 'accountant';
  const canManageMembers = role === 'owner';
  const canViewAudit = isAdmin;

  return (
    <AuthContext.Provider
      value={{
        user,
        memberships,
        currentOrg,
        selectOrg,
        role,
        isAdmin,
        canWrite,
        canExport,
        canManageMembers,
        canViewAudit,
        loading,
        refreshMe,
        logout,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
