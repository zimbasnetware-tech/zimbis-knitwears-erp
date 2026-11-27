import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal } from '../components/ui'
import { Kpi, useForm } from '../components/kit'
import { fmtDate, today } from '../lib/util'

const CAT = { contract: 'Client contract', drawing: 'Drawing', approval: 'Approval', license: 'License / registration', agreement: 'Supplier agreement', warranty: 'Warranty', insurance: 'Insurance', tax: 'Tax', hr: 'HR', tender: 'Tender', other: 'Other' }
const MOD = { any: 'Everyone', crm: 'CRM / sales', store: 'Store', purchase: 'Purchase', import: 'Import', accounts: 'Accounts', hr: 'HR', projects: 'Projects', service: 'Service', assets: 'Assets', cms: 'Client Management' }
const dleft = (d) => (d ? Math.round((new Date(d) - new Date(today())) / 86400000) : null)

export default function Documents() {
  const { refresh } = useApp()
  const { data, err } = useLoad(() => api.listDocuments())
  const [cat, setCat] = useState('')
  const [q, setQ] = useState('')
  const [show, setShow] = useState('active')
  const [form, setForm] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const act = data.filter((d) => d.status === 'active')
  const due = act.filter((d) => d.expiry_date && dleft(d.expiry_date) <= d.remind_days)
  const ql = q.toLowerCase()
  const rows = data.filter((d) => (show === 'due' ? due.includes(d) : d.status === show) && (!cat || d.category === cat) && (!ql || [d.title, d.party, d.ref_no, d.notes].some((x) => x && x.toLowerCase().includes(ql))))
  const open = async (d) => { setMsg(''); try { const u = await api.docUrl(d.file_path); window.open(u, '_blank', 'noopener') } catch (e) { setMsg('Error: ' + e.message) } }
  return (
    <>
      <div className="phead">
        <div><h1>Documents</h1><p className="sub">Contracts, drawings, approvals, licenses, agreements and warranties, with expiry reminders</p></div>
        <button className="primary" onClick={() => setForm({})}>Upload document</button>
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <div className="kpis">
        <Kpi label="Documents" value={act.length} sub="active" onClick={() => setShow('active')} />
        <Kpi label="Expiring / expired" value={due.length} sub="inside the reminder period" tone={due.length ? 'bad' : ''} onClick={() => setShow('due')} />
        <Kpi label="Confidential" value={act.filter((d) => d.confidential).length} sub="Master Admin and uploader only" />
      </div>
      <div className="filters">
        <input className="search" placeholder="Search title, party, reference" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{Object.entries(CAT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select value={show} onChange={(e) => setShow(e.target.value)}><option value="active">Active</option><option value="due">Expiring</option><option value="archived">Archived</option></select>
      </div>
      <div className="tablewrap"><table className="tbl">
        <thead><tr><th>Document</th><th>Category</th><th>Party / ref</th><th>Visible to</th><th>Expiry</th><th>File</th></tr></thead>
        <tbody>{rows.map((d) => { const n = dleft(d.expiry_date); return (
          <tr key={d.id} onClick={() => setForm(d)}>
            <td><b>{d.title}</b>{d.confidential && <span className="chip red" style={{ marginLeft: 6 }}>Confidential</span>}<div className="small muted">{d.uploader?.full_name} · {fmtDate(d.created_at)}</div></td>
            <td>{CAT[d.category]}</td><td>{d.party || '—'}{d.ref_no && <div className="small muted">{d.ref_no}</div>}</td><td className="small">{d.confidential ? 'Master Admin' : MOD[d.module] || d.module}</td>
            <td className={'nowrap' + (n !== null && n <= d.remind_days ? (n < 0 ? ' bad' : ' warnc') : '')}>{fmtDate(d.expiry_date)}{n !== null && n <= d.remind_days && <div className="small">{n < 0 ? 'expired' : n + ' days left'}</div>}</td>
            <td onClick={(e) => e.stopPropagation()}>{d.file_path ? <button className="ghost small" onClick={() => open(d)}>Open</button> : <span className="small muted">{d.file_name || 'no file'}</span>}</td>
          </tr>) })}{rows.length === 0 && <tr><td colSpan="6" className="muted pad">No documents</td></tr>}</tbody>
      </table></div>
      {form && <DocForm d={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); setMsg('Document saved.'); refresh() }} />}
    </>
  )
}

function DocForm({ d, onClose, onSaved }) {
  const { me, lvl } = useApp()
  const [f, set] = useForm({ title: '', category: 'contract', module: 'any', party: '', ref_no: '', issue_date: '', expiry_date: '', remind_days: 30, confidential: false, notes: '', status: 'active', ...Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'uploader').map(([k, v]) => [k, v ?? ''])) })
  const [file, setFile] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const mods = Object.entries(MOD).filter(([k]) => k === 'any' || me.is_master || lvl(k) >= 2)
  const save = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { let fp = {}; if (file) fp = { file_path: await api.uploadDoc(file), file_name: file.name }; await api.saveDocument({ ...f, ...fp, id: d.id }); onSaved() } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <Modal title={d.id ? d.title : 'Upload document'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          <label className="wide2">Title<input value={f.title} onChange={set('title')} required /></label>
          <label>Category<select value={f.category} onChange={set('category')}>{Object.entries(CAT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Party (client / supplier / authority)<input value={f.party} onChange={set('party')} /></label><label>Reference no.<input value={f.ref_no} onChange={set('ref_no')} /></label>
          <label>Visible to<select value={f.module} onChange={set('module')}>{mods.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Issue date<input type="date" value={f.issue_date} onChange={set('issue_date')} /></label><label>Expiry date<input type="date" value={f.expiry_date} onChange={set('expiry_date')} /></label>
          <label>Remind (days before expiry)<input type="number" value={f.remind_days} onChange={set('remind_days')} /></label>
          <label className="wide2">File (PDF, image, Word, Excel){d.file_name && <em className="small muted"> current: {d.file_name}</em>}<input type="file" onChange={(e) => setFile(e.target.files[0] || null)} /></label>
          <label>Notes<input value={f.notes} onChange={set('notes')} /></label>
          {d.id && <label>Status<select value={f.status} onChange={set('status')}><option value="active">Active</option><option value="archived">Archived</option></select></label>}
        </div>
        <label className="chk"><input type="checkbox" checked={!!f.confidential} onChange={set('confidential')} /> Confidential (only Master Admin and you can see it)</label>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
      </form>
    </Modal>
  )
}
