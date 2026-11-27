import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal } from '../components/ui'
import { fmtDate } from '../lib/util'
import { TicketForm } from './Service'

const today = () => new Date().toISOString().slice(0, 10)
const plus = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10) }
export function warrantyState(i, amcs) {
  const t = today()
  const amc = (amcs || []).find((a) => a.status === 'active' && a.start_date <= t && a.end_date >= t && a.equipment.some((e) => e.installation_id === i.id))
  if (i.status === 'removed') return ['Removed', 'gray']
  if (i.warranty_end >= t) return i.warranty_end <= plus(30) ? ['Warranty ends ' + fmtDate(i.warranty_end), 'amber'] : ['In warranty', 'green']
  if (amc) return ['Under AMC ' + amc.contract_no, 'blue']
  return ['Out of warranty', 'red']
}

export default function Equipment() {
  const { lvl } = useApp()
  const nav = useNavigate()
  const { data, err } = useLoad(() => api.listInstallations())
  const { data: amcs } = useLoad(() => api.listAmc())
  const [q, setQ] = useState('')
  const [st, setSt] = useState('')
  const [edit, setEdit] = useState(null)
  const [tk, setTk] = useState(null)
  const [msg, setMsg] = useState('')
  const { refresh } = useApp()
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const rows0 = data.map((i) => ({ ...i, ws: warrantyState(i, amcs) }))
  const cnt = (c) => rows0.filter((i) => i.ws[1] === c).length
  const ql = q.toLowerCase()
  const rows = rows0.filter((i) => (!st || i.ws[1] === st) && (!ql || [i.asset_no, i.serial_no, i.description, i.company?.name, i.location].some((x) => x && x.toLowerCase().includes(ql))))
  return (
    <>
      <div className="phead">
        <div><h1>Installed Equipment</h1><p className="sub">Everything installed at client sites, with serial numbers and warranty</p></div>
        {lvl('service') >= 2 && <button className="primary" onClick={() => setEdit({})}>Register equipment</button>}
      </div>
      {msg && <div className="alert good">{msg}</div>}
      <div className="kpis">
        <button className="kpi good" onClick={() => setSt('green')}><span className="kl">In warranty</span><span className="kv">{cnt('green')}</span></button>
        <button className={'kpi' + (cnt('amber') ? ' warn' : '')} onClick={() => setSt('amber')}><span className="kl">Warranty ending in 30 days</span><span className="kv">{cnt('amber')}</span><span className="ks">offer an AMC now</span></button>
        <button className="kpi" onClick={() => setSt('blue')}><span className="kl">Under AMC</span><span className="kv">{cnt('blue')}</span></button>
        <button className={'kpi' + (cnt('red') ? ' bad' : '')} onClick={() => setSt('red')}><span className="kl">Out of warranty, no AMC</span><span className="kv">{cnt('red')}</span><span className="ks">AMC sales opportunity</span></button>
      </div>
      <div className="filters">
        <input className="search" placeholder="Search serial no., client, equipment, location" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={st} onChange={(e) => setSt(e.target.value)}><option value="">All</option><option value="green">In warranty</option><option value="amber">Warranty ending soon</option><option value="blue">Under AMC</option><option value="red">Out of warranty</option></select>
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Asset</th><th>Client</th><th>Equipment</th><th>Serial no.</th><th>Location</th><th>Installed</th><th>Warranty until</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.id} className={i.status === 'removed' ? 'off' : ''} onClick={() => lvl('service') >= 3 && setEdit(i)}>
                <td className="mono">{i.asset_no}</td><td>{i.company?.name}</td><td><b>{i.description}</b>{i.item && <div className="muted small">{i.item.item_code}</div>}</td>
                <td className="mono">{i.serial_no || '—'}</td><td>{i.location || '—'}</td><td className="nowrap">{fmtDate(i.install_date)}</td><td className="nowrap">{fmtDate(i.warranty_end)}</td>
                <td><span className={'chip ' + i.ws[1]}>{i.ws[0]}</span></td>
                <td onClick={(e) => e.stopPropagation()}><button className="link small" onClick={() => setTk(i)}>Log complaint</button></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan="9" className="muted pad">No equipment registered</td></tr>}
          </tbody>
        </table>
      </div>
      {edit && <InstallForm ins={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); setMsg('Equipment saved.'); refresh() }} />}
      {tk && <TicketForm preset={{ company_id: tk.company_id, installation_id: tk.id }} onClose={() => setTk(null)} onSaved={(id) => nav('/service/' + id)} />}
    </>
  )
}

function InstallForm({ ins, onClose, onSaved }) {
  const { data: comps } = useLoad(() => api.listCompanies())
  const { data: items } = useLoad(() => api.listItems())
  const { data: S } = useLoad(() => api.svcSettings())
  const { data: quotes } = useLoad(() => api.listQuotes().catch(() => []))
  const [f, setF] = useState({ company_id: '', quotation_id: '', item_id: '', description: '', serial_no: '', location: '', install_date: today(), warranty_months: '', notes: '', status: 'active',
    ...Object.fromEntries(Object.entries(ins).map(([k, v]) => [k, v ?? ''])) })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const accepted = (quotes || []).filter((q) => q.status === 'accepted' && (!f.company_id || q.company_id === f.company_id))
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.saveInstallation({ ...f, id: ins.id }); onSaved() } catch (x) { setErr(x.message) } }
  return (
    <Modal title={ins.id ? ins.asset_no + ' · ' + ins.description : 'Register installed equipment'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          <label>Client<select value={f.company_id} onChange={set('company_id')} required><option value="">Select client</option>{(comps || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          {!ins.id && <label>From accepted quotation (optional)<select value={f.quotation_id} onChange={set('quotation_id')}><option value="">—</option>{accepted.map((q) => <option key={q.id} value={q.id}>{q.quote_no}{q.revision ? ' Rev ' + q.revision : ''} · {q.subject}</option>)}</select></label>}
          <label>Item from list (optional)<select value={f.item_id} onChange={(e) => { const it = items?.find((x) => x.id === e.target.value); setF({ ...f, item_id: e.target.value, description: f.description || it?.name || '' }) }}>
            <option value="">—</option>{(items || []).map((i) => <option key={i.id} value={i.id}>{i.item_code} · {i.name}</option>)}</select></label>
          <label>Equipment description<input value={f.description} onChange={set('description')} placeholder="e.g. Boom barrier 4m — main gate" /></label>
          <label>Serial no.<input value={f.serial_no} onChange={set('serial_no')} /></label>
          <label>Location at site<input value={f.location} onChange={set('location')} placeholder="Gate 1 / Basement 2" /></label>
          <label>Installation date<input type="date" value={f.install_date} onChange={set('install_date')} /></label>
          <label>Warranty (months)<input type="number" min="0" max="240" value={f.warranty_months} onChange={set('warranty_months')} placeholder={S ? 'default ' + S.default_warranty_months : ''} /></label>
          {ins.id && <label>Status<select value={f.status} onChange={set('status')}><option value="active">Active</option><option value="removed">Removed from site</option></select></label>}
        </div>
        <label>Notes<input value={f.notes} onChange={set('notes')} /></label>
        <p className="muted small" style={{ margin: 0 }}>Warranty end date is worked out automatically. Complaints on this equipment check it before charging the client.</p>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save</button></div>
      </form>
    </Modal>
  )
}
