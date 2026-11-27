import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import { rs, money, fmtDate } from '../lib/util'

const today = () => new Date().toISOString().slice(0, 10)
const plus = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10) }
const BILL = { yearly: 'Yearly', half_yearly: 'Half-yearly', quarterly: 'Quarterly', monthly: 'Monthly' }
export const amcState = (a) => (a.status === 'cancelled' ? ['Cancelled', 'gray'] : a.end_date < today() ? ['Expired', 'red'] : a.start_date > today() ? ['Starts ' + fmtDate(a.start_date), 'blue'] : a.end_date <= plus(30) ? ['Renew by ' + fmtDate(a.end_date), 'amber'] : ['Active', 'green'])

export default function Amc() {
  const { me, lvl, lk, refresh } = useApp()
  const { data, err } = useLoad(() => api.listAmc())
  const { data: visits } = useLoad(() => api.listVisits())
  const [tab, setTab] = useState('Contracts')
  const [form, setForm] = useState(null)
  const [plan, setPlan] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const run = async (fn, ok) => { setMsg(''); try { await fn(); setMsg(ok); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  const act = data.filter((a) => amcState(a)[1] === 'green' || amcState(a)[1] === 'amber')
  const renew = data.filter((a) => amcState(a)[1] === 'amber' || (amcState(a)[1] === 'red' && !data.some((b) => b.renewed_from === a.id)))
  const pv = (visits || []).filter((v) => v.kind === 'preventive')
  const due = pv.filter((v) => v.status === 'planned' && v.planned_date <= plus(14))
  const missed = pv.filter((v) => v.status === 'planned' && v.planned_date < today())
  const uname = (id) => lk.users.find((u) => u.id === id)?.full_name

  return (
    <>
      <div className="phead">
        <div><h1>AMC Contracts</h1><p className="sub">Maintenance contracts, preventive visits scheduled automatically, renewals tracked</p></div>
        {lvl('service') >= 3 && <button className="primary" onClick={() => setForm({})}>New AMC</button>}
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <div className="kpis">
        <div className="kpi good"><span className="kl">Active contracts</span><span className="kv">{act.length}</span><span className="ks">{money(act.reduce((s, a) => s + Number(a.amount), 0))} per year</span></div>
        <div className={'kpi' + (renew.length ? ' warn' : '')}><span className="kl">To renew</span><span className="kv">{renew.length}</span><span className="ks">ending in 30 days or expired</span></div>
        <button className="kpi" onClick={() => setTab('Visits')}><span className="kl">Visits due in 14 days</span><span className="kv">{due.length}</span></button>
        <button className={'kpi' + (missed.length ? ' bad' : '')} onClick={() => setTab('Visits')}><span className="kl">Overdue visits</span><span className="kv">{missed.length}</span></button>
      </div>
      <div className="tabs">{['Contracts', 'Visits'].map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      {tab === 'Contracts' ? (
        <div className="tablewrap">
          <table className="tbl">
            <thead><tr><th>Contract</th><th>Client</th><th>Period</th><th className="num">Value</th><th>Billing</th><th>Equipment</th><th>Visits done</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.map((a) => {
                const s = amcState(a), done = a.visits.filter((v) => v.status === 'done').length
                return (
                  <tr key={a.id} style={{ cursor: 'default' }}>
                    <td className="mono"><b>{a.contract_no}</b></td><td>{a.company?.name}<div className="muted small">{a.scope}</div></td>
                    <td className="nowrap">{fmtDate(a.start_date)} to {fmtDate(a.end_date)}</td><td className="num mono">{rs(a.amount)}</td><td>{BILL[a.billing]}</td>
                    <td>{a.equipment.length} item{a.equipment.length === 1 ? '' : 's'}</td><td>{done} / {a.visits.filter((v) => v.status !== 'cancelled').length}</td>
                    <td><span className={'chip ' + s[1]}>{s[0]}</span></td>
                    <td className="nowrap">
                      {lvl('service') >= 3 && ['amber', 'red'].includes(s[1]) && <button className="secondary small" onClick={() => setForm({ renew: a })}>Renew</button>}{' '}
                      {lvl('service') >= 3 && a.status === 'active' && a.end_date >= today() && <button className="ghost small" onClick={async () => { const r = await ask('Reason for cancelling the AMC'); if (r?.trim()) run(() => api.cancelAmc(a.id, r), a.contract_no + ' cancelled.') }}>Cancel</button>}
                    </td>
                  </tr>
                )
              })}
              {data.length === 0 && <tr><td colSpan="9" className="muted pad">No AMC contracts yet</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="tablewrap">
          <table className="tbl">
            <thead><tr><th>Visit</th><th>Date</th><th>Client</th><th>Contract</th><th>Technician</th><th>Status</th><th>Report</th><th /></tr></thead>
            <tbody>
              {pv.filter((v) => v.status !== 'cancelled').map((v) => (
                <tr key={v.id} style={{ cursor: 'default' }}>
                  <td className="mono">{v.visit_no}</td>
                  <td className={'nowrap' + (v.status === 'planned' && v.planned_date < today() ? ' bad' : '')}>{fmtDate(v.planned_date)}</td>
                  <td>{v.company?.name}</td><td className="mono">{v.amc?.contract_no}</td><td>{uname(v.technician) || <span className="muted">—</span>}</td>
                  <td><span className={'chip ' + (v.status === 'done' ? 'green' : v.status === 'missed' ? 'red' : v.planned_date < today() ? 'red' : 'blue')}>{v.status === 'planned' && v.planned_date < today() ? 'Overdue' : v.status[0].toUpperCase() + v.status.slice(1)}</span></td>
                  <td className="small">{v.report || ''}</td>
                  <td className="nowrap">
                    {v.status === 'planned' && lvl('service') >= 3 && <button className="link small" onClick={() => setPlan(v)}>Plan</button>}
                    {v.status === 'planned' && (v.technician === me.id || lvl('service') >= 3) && <>
                      <button className="link small" onClick={async () => { const r = await ask('Visit report — what was checked / serviced'); if (r?.trim()) run(() => api.visitAction(v.id, 'done', r), v.visit_no + ' marked done.') }}>Done</button>
                      <button className="link small" onClick={() => run(() => api.visitAction(v.id, 'missed'), v.visit_no + ' marked missed.')}>Missed</button>
                    </>}
                  </td>
                </tr>
              ))}
              {pv.length === 0 && <tr><td colSpan="8" className="muted pad">No visits</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {form && <AmcForm renew={form.renew} onClose={() => setForm(null)} onSaved={() => { setForm(null); setMsg('AMC saved. Preventive visits have been scheduled.'); refresh() }} />}
      {plan && <PlanForm v={plan} users={lk.users} onClose={() => setPlan(null)} onSave={(t, d) => { const v = plan; setPlan(null); run(() => api.visitAction(v.id, 'plan', null, t, d), v.visit_no + ' planned.') }} />}
    </>
  )
}

function AmcForm({ renew, onClose, onSaved }) {
  const { data: comps } = useLoad(() => api.listCompanies())
  const { data: ins } = useLoad(() => api.listInstallations())
  const start = renew ? (renew.end_date >= today() ? addDays(renew.end_date, 1) : today()) : today()
  const [f, setF] = useState({ company_id: renew?.company_id || '', start_date: start, end_date: addDays(addYear(start), -1), visits_per_year: renew?.visits_per_year ?? 4,
    amount: renew?.amount || '', billing: renew?.billing || 'yearly', scope: renew?.scope?.split('\nCancelled')[0] || '', equipment: renew ? renew.equipment.map((e) => e.installation_id) : [], renewed_from: renew?.id || '' })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const mine = (ins || []).filter((i) => i.company_id === f.company_id && i.status === 'active')
  const nVis = Math.round(Number(f.visits_per_year || 0) * ((new Date(f.end_date) - new Date(f.start_date)) / 86400000) / 365)
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.saveAmc(f); onSaved() } catch (x) { setErr(x.message) } }
  return (
    <Modal title={renew ? 'Renew ' + renew.contract_no : 'New AMC contract'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid4">
          <label style={{ gridColumn: 'span 2' }}>Client<select value={f.company_id} onChange={(e) => setF({ ...f, company_id: e.target.value, equipment: [] })} required disabled={!!renew}><option value="">Select client</option>{(comps || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Start<input type="date" value={f.start_date} onChange={set('start_date')} /></label>
          <label>End<input type="date" value={f.end_date} onChange={set('end_date')} /></label>
          <label>Contract value (Rs / year)<input type="number" min="0" value={f.amount} onChange={set('amount')} /></label>
          <label>Billing<select value={f.billing} onChange={set('billing')}>{Object.entries(BILL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Preventive visits per year<input type="number" min="0" max="52" value={f.visits_per_year} onChange={set('visits_per_year')} /></label>
        </div>
        <label>Scope of work<input value={f.scope} onChange={set('scope')} placeholder="e.g. Quarterly PM, 24h breakdown response, parts extra" /></label>
        <fieldset><legend>Equipment covered</legend>
          {!f.company_id ? <p className="muted small" style={{ margin: 0 }}>Choose the client first.</p> : mine.length === 0 ? <p className="muted small" style={{ margin: 0 }}>No registered equipment for this client. Register it in Installed Equipment.</p> : (
            <div className="eqlist">{mine.map((i) => (
              <label key={i.id} className="chk"><input type="checkbox" checked={f.equipment.includes(i.id)} onChange={(e) => setF({ ...f, equipment: e.target.checked ? [...f.equipment, i.id] : f.equipment.filter((x) => x !== i.id) })} />
                {i.description}{i.serial_no ? ' · ' + i.serial_no : ''}</label>))}</div>
          )}
        </fieldset>
        <p className="muted small" style={{ margin: 0 }}>{nVis} preventive visit{nVis === 1 ? '' : 's'} will be scheduled automatically across the contract period.</p>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save AMC</button></div>
      </form>
    </Modal>
  )
}
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` }
const addYear = (d) => { const x = new Date(d + 'T00:00:00'); x.setFullYear(x.getFullYear() + 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` }

function PlanForm({ v, users, onClose, onSave }) {
  const [t, setT] = useState(v.technician || '')
  const [d, setD] = useState(v.planned_date)
  return (
    <Modal title={'Plan ' + v.visit_no} onClose={onClose}>
      <div className="form">
        <label>Technician<select value={t} onChange={(e) => setT(e.target.value)}><option value="">Select</option>{users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></label>
        <label>Date<input type="date" value={d} onChange={(e) => setD(e.target.value)} /></label>
        <div className="actions"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" onClick={() => onSave(t, d)}>Save</button></div>
      </div>
    </Modal>
  )
}
