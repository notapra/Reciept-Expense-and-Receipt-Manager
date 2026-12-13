import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';

export default function Categories() {
  const { currentOrg, isAdmin } = useAuth();
  const [categories, setCategories] = useState([]);
  const [name, setName] = useState('');
  const [taxLine, setTaxLine] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    if (!currentOrg) return;
    setLoading(true);
    try {
      const data = await api(`/api/orgs/${currentOrg.id}/categories`);
      setCategories(data.categories || []);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [currentOrg]);

  const add = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/orgs/${currentOrg.id}/categories`, {
        method: 'POST',
        body: { name, tax_line_label: taxLine || null },
      });
      setName('');
      setTaxLine('');
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const remove = async (id) => {
    if (!window.confirm('Delete this category?')) return;
    try {
      await api(`/api/orgs/${currentOrg.id}/categories/${id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  if (!isAdmin) {
    return (
      <div className="page">
        <h1>Categories</h1>
        <div className="alert alert-error">Only admins can manage categories.</div>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Categories</h1>
      {error && <div className="alert alert-error">{error}</div>}
      {loading ? (
        <div className="loading">Loading…</div>
      ) : (
        <ul className="simple-list">
          {categories.map((c) => (
            <li key={c.id}>
              <span>
                {c.name}
                {c.tax_line_label && <em className="muted"> · {c.tax_line_label}</em>}
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(c.id)}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}

      <form className="panel" onSubmit={add}>
        <h2>Add category</h2>
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
        </label>
        <label>
          Tax line label (optional)
          <input value={taxLine} onChange={(e) => setTaxLine(e.target.value)} maxLength={100} />
        </label>
        <button type="submit" className="btn btn-primary">Add</button>
      </form>
    </div>
  );
}
