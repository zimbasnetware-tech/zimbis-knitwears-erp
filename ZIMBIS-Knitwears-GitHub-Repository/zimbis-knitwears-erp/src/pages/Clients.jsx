import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useLoad, Loading, Err } from '../components/ui'
import { money } from '../lib/util'

export default function Clients() {
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [only, setOnly] = useState('')
  const { data, err } = useLoad(() => api.listCompanies())
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const ql = q.toLowerCase()
  const rows = data.filter((c) => (!only || (only === 'client' ? c.is_client : !c.is_client)) &&
    (!ql || [c.name, c.city, c.area, c.type].some((x) => x && x.toLowerCase().includes(ql))))
  return (
    <>
      <h1>Clients + Companies <span className="muted">({rows.length})</span></h1>
      <div className="filters">
        <input className="search" placeholder="Search: name, city, area, type…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={only} onChange={(e) => setOnly(e.target.value)}>
          <option value="">All</option><option value="client">Clients only (won)</option><option value="prospect">Prospects only</option>
        </select>
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Name</th><th>Type</th><th>City / Area</th><th>Contacts</th><th>Leads</th><th>Won value</th><th></th></tr></thead>
          <tbody>
            {rows.map((c) => {
              const won = (c.leads || []).filter((l) => l.status === 'won')
              return (
                <tr key={c.id} onClick={() => nav(`/clients/${c.id}`)}>
                  <td><b>{c.name}</b></td><td>{c.type || '—'}</td><td>{[c.area, c.city].filter(Boolean).join(', ')}</td>
                  <td>{c.contacts?.[0]?.count ?? 0}</td><td>{(c.leads || []).length}</td>
                  <td>{won.length ? money(won.reduce((a, l) => a + Number(l.est_value || 0), 0)) : '—'}</td>
                  <td>{c.is_client ? <span className="badge won">Client</span> : <span className="badge">Prospect</span>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
