import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, StageBadge, PriorityBadge, ScoreChip, Untouched, useScore } from '../components/ui'
import LeadForm from '../components/LeadForm'
import { money, fmtDT, isUntouched, PRIORITIES, startOfToday } from '../lib/util'

export default function Leads() {
  const { lk, refresh } = useApp()
  const nav = useNavigate()
  const [sp] = useSearchParams()
  const score = useScore()
  const [q, setQ] = useState('')
  const [stage, setStage] = useState('open')
  const [pr, setPr] = useState('')
  const [who, setWho] = useState('')
  const [onlyUntouched, setOnlyUntouched] = useState(sp.get('f') === 'untouched')
  const [sort, setSort] = useState('new')
  const [showForm, setShowForm] = useState(false)
  const { data, err } = useLoad(() => api.listLeads())
  if (err) return <Err msg={err} />
  if (!data) return <Loading />

  const ql = q.toLowerCase()
  let rows = data.filter((l) =>
    (stage === '' || (stage === 'open' ? l.status === 'open' : String(l.stage_id) === stage)) &&
    (pr === '' || l.priority === pr) &&
    (who === '' || l.assigned_to === who) &&
    (!onlyUntouched || isUntouched(l)) &&
    (!ql || [l.lead_no, l.title, l.company?.name, l.contact?.full_name, l.contact?.mobile, l.city].some((x) => x && x.toLowerCase().includes(ql))))
  rows = rows.map((l) => ({ ...l, sc: score(l) }))
  if (sort === 'score') rows.sort((a, b) => b.sc - a.sc)
  if (sort === 'value') rows.sort((a, b) => Number(b.est_value || 0) - Number(a.est_value || 0))
  if (sort === 'followup') rows.sort((a, b) => (a.next_followup_at || '9').localeCompare(b.next_followup_at || '9'))

  return (
    <>
      <div className="phead">
        <h1>Leads <span className="muted">({rows.length})</span></h1>
        <button className="primary" onClick={() => setShowForm(true)}>+ New Lead</button>
      </div>
      <div className="filters">
        <input className="search" placeholder="Search: name, number, company, lead no…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={stage} onChange={(e) => setStage(e.target.value)}>
          <option value="open">Open only</option><option value="">All</option>
          {lk.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select value={pr} onChange={(e) => setPr(e.target.value)}>
          <option value="">All priorities</option>{PRIORITIES.map((p) => <option key={p.v} value={p.v}>{p.label}</option>)}
        </select>
        <select value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Everyone</option>{lk.users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="new">Newest first</option><option value="score">Score</option><option value="value">Value</option><option value="followup">Follow-up date</option>
        </select>
        <label className="chk"><input type="checkbox" checked={onlyUntouched} onChange={(e) => setOnlyUntouched(e.target.checked)} /> Untouched 7+ days</label>
      </div>
      <div className="tablewrap">
        <table className="tbl leads">
          <thead><tr><th>Lead</th><th>Client</th><th>Stage</th><th>Score</th><th>Priority</th><th>Value</th><th>Next follow-up</th><th>Assigned</th></tr></thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id} onClick={() => nav(`/leads/${l.id}`)}>
                <td><b>{l.title}</b><div className="muted small">{l.lead_no} <Untouched lead={l} /></div></td>
                <td>{l.company?.name || '—'}<div className="muted small">{l.contact?.full_name} · {l.contact?.mobile}</div></td>
                <td><StageBadge stageId={l.stage_id} /></td>
                <td><ScoreChip lead={l} /></td>
                <td><PriorityBadge p={l.priority} /></td>
                <td>{l.est_value ? money(l.est_value) : '—'}</td>
                <td className={l.next_followup_at && new Date(l.next_followup_at) < startOfToday() ? 'bad' : ''}>{fmtDT(l.next_followup_at)}</td>
                <td>{l.assignee?.full_name || '—'}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan="8" className="muted pad">No leads found</td></tr>}
          </tbody>
        </table>
      </div>
      {showForm && <LeadForm onClose={() => setShowForm(false)} onSaved={(id) => { setShowForm(false); refresh(); nav(`/leads/${id}`) }} />}
    </>
  )
}
