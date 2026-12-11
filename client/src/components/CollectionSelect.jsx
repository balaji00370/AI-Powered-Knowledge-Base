import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function CollectionSelect({ value, onChange, disabled }) {
  const [collections, setCollections] = useState([]);

  useEffect(() => {
    api('/collections').then(setCollections).catch(() => {});
  }, []);

  return (
    <select aria-label="Search within" className="input max-w-44 text-slate-600 disabled:opacity-60" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="">All documents</option>
      {collections.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
    </select>
  );
}
