// Employee documents: CNIC, police verification, CV … one row per document type, click to attach / replace.
import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Modal } from './ui'
import { fmtDate, today } from '../lib/util'

const dleft = (d) => (d ? Math.round((new Date(d) - new Date(today())) / 86400000) : null)

export default function EmpDocs({ emp, self = false }) {
  const { lvl, me } = useApp()
  const { data: H } = useLoad(() => api.hrLookups())
  const [k, setK] = useState(0)
  const { data: docs } = useLoad(() => api.employeeDocs(emp.id), [emp.id, k])
  const [open, setOpen] = useState(null)
  const [types, setTypes] = useState(false)
  const [msg, setMsg] = useState('')
  if (!docs || !H) return <Loading />
  const T = H.settings?.doc_types || []
  const canEdit = lvl('hr') >= 2 || self
  const act = docs.filter((d) => d.status === 'active')
  const rows = [...T.map((t) => ({ type: t, doc: act.find((d) => d.doc_type === t.name) })), ...act.filter((d) => !T.some((t) => t.name === d.doc_type) || act.filter((x) => x.doc_type === d.doc_type).indexOf(d) > 0).map((d) => ({ type: { name: d.doc_type, expiry: true }, doc: d }))]
  const missing = T.filter((t) => t.required && !act.some((d) => d.doc_type === t.name && (d.file_path || d.file_name)))
  const view = async (d) => { setMsg(''); try { window.open(await api.hrDocUrl(d.file_path), '_blank', 'noopener') } catch (e) { setMsg('Error: ' + e.message) } }
  const done = (m) => { setOpen(null); setMsg(m); setK(k + 1) }
  return (
    <div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <span className={missing.length ? 'bad small' : 'good small'}>{missing.length ? `${missing.length} required document(s) missing: ${missing.map((t) => t.name).join(', ')}` : 'All required documents are attached'}</span>
        <span className="row">
          {(me.is_master || lvl('hr') >= 4) && !self && <button type="button" className="ghost small" onClick={() => setTypes(true)}>Document types</button>}
          {canEdit && <button type="button" className="primary small" onClick={() => setOpen({ new: true })}>Add new document</button>}
        </span>
      </div>
      <div className="scrollx"><table className="tbl">
        <thead><tr><th>Document</th><th>Number</th><th>Expiry</th><th>File</th><th>Status</th></tr></thead>
        <tbody>{rows.map(({ type, doc }, i) => { const n = dleft(doc?.expiry_date); return (
          <tr key={i} onClick={() => canEdit && setOpen({ type, doc })} style={{ cursor: canEdit ? 'pointer' : 'default' }}>
            <td><b>{doc?.title || type.name}</b>{type.required && <span className="muted small"> · required</span>}</td>
            <td className="mono small">{doc?.doc_no || '—'}</td>
            <td className={'nowrap small' + (n !== null && n < 0 ? ' bad' : n !== null && n <= 30 ? ' warnc' : '')}>{doc?.expiry_date ? fmtDate(doc.expiry_date) + (n < 0 ? ' (expired)' : n <= 30 ? ` (${n} days)` : '') : '—'}</td>
            <td onClick={(e) => e.stopPropagation()}>{doc?.file_path ? <button type="button" className="ghost small" onClick={() => view(doc)}>Open</button> : doc?.file_name ? <span className="small muted">{doc.file_name}</span> : canEdit ? <button type="button" className="secondary small" onClick={() => setOpen({ type, doc })}>Attach</button> : '—'}</td>
            <td>{!doc ? <span className={'chip ' + (type.required ? 'red' : 'gray')}>Missing</span> : doc.verified ? <span className="chip green">Verified</span> : <span className="chip amber">Not verified</span>}
              {doc && !doc.verified && lvl('hr') >= 3 && !self && <button type="button" className="link small" onClick={async (e) => { e.stopPropagation(); try { await api.verifyEmployeeDoc(doc.id, true); done('Document verified.') } catch (x) { setMsg('Error: ' + x.message) } }}> Verify</button>}</td>
          </tr>) })}</tbody>
      </table></div>
      {docs.some((d) => d.status === 'archived') && <p className="small muted">Old copies kept: {docs.filter((d) => d.status === 'archived').map((d) => (d.title || d.doc_type) + (d.expiry_date ? ' (exp. ' + fmtDate(d.expiry_date) + ')' : '')).join(', ')}</p>}
      {open && <DocForm emp={emp} T={T} o={open} onClose={() => setOpen(null)} onDone={done} />}
      {types && <TypesForm H={H} onClose={() => setTypes(false)} onDone={() => { setTypes(false); setMsg('Document types saved.'); setK(k + 1) }} />}
    </div>
  )
}

function DocForm({ emp, T, o, onClose, onDone }) {
  const d = o.doc || {}
  const [f, setF] = useState({ doc_type: o.type?.name || T[0]?.name || 'Other', title: d.title || '', doc_no: d.doc_no || '', issue_date: d.issue_date || '', expiry_date: d.expiry_date || '', notes: d.notes || '' })
  const [file, setFile] = useState(null)
  const [renew, setRenew] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      const fp = file ? { file_path: await api.uploadHrDoc(file), file_name: file.name } : {}
      if (d.id && renew) { await api.saveEmployeeDoc({ ...d, ...{ id: d.id, status: 'archived' } }); await api.saveEmployeeDoc({ ...f, ...fp, employee_id: emp.id }) }
      else await api.saveEmployeeDoc({ ...f, ...fp, id: d.id, employee_id: emp.id })
      onDone(d.id ? (renew ? 'New copy saved, old one kept in history.' : 'Document updated.') : 'Document added.')
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <Modal title={(d.id ? '' : 'Add ') + (o.type?.name || 'document') + ' · ' + emp.full_name} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          {!d.id && <label>Document type<select value={f.doc_type} onChange={set('doc_type')}>{T.map((t) => <option key={t.name}>{t.name}</option>)}<option value="Other">Other (write name)</option></select></label>}
          {(f.doc_type === 'Other' || d.title) && <label>Document name<input value={f.title} onChange={set('title')} required /></label>}
          <label>Number (CNIC / certificate no.)<input value={f.doc_no} onChange={set('doc_no')} /></label>
          <label>Issue date<input type="date" value={f.issue_date} onChange={set('issue_date')} /></label>
          <label>Expiry date<input type="date" value={f.expiry_date} onChange={set('expiry_date')} /></label>
          <label className="wide2">File (scan / photo / PDF){d.file_name && <em className="small muted"> current: {d.file_name}</em>}<input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files[0] || null)} /></label>
          <label className="wide2">Notes<input value={f.notes} onChange={set('notes')} /></label>
        </div>
        {d.id && <label className="chk"><input type="checkbox" checked={renew} onChange={(e) => setRenew(e.target.checked)} /> This is a renewed copy (keep the old one in history)</label>}
        <p className="small muted">A new or replaced file has to be verified again by the HR Manager. Expiry reminders go to HR and the employee 30 days before.</p>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
      </form>
    </Modal>
  )
}

function TypesForm({ H, onClose, onDone }) {
  const [rows, setRows] = useState((H.settings?.doc_types || []).map((t) => ({ ...t })))
  const [err, setErr] = useState('')
  const ch = (i, k, v) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const save = async () => { setErr(''); try { await api.saveHrSettings({ ...H.settings, doc_types: rows.filter((r) => r.name.trim()).map((r) => ({ ...r, name: r.name.trim() })) }); onDone() } catch (e) { setErr(e.message) } }
  return (
    <Modal title="Employee document types" onClose={onClose}>
      <div className="form">
        <table className="tbl"><thead><tr><th>Document</th><th>Required</th><th>Has expiry</th><th /></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}><td><input value={r.name} onChange={(e) => ch(i, 'name', e.target.value)} /></td><td><input type="checkbox" checked={!!r.required} onChange={(e) => ch(i, 'required', e.target.checked)} /></td>
            <td><input type="checkbox" checked={!!r.expiry} onChange={(e) => ch(i, 'expiry', e.target.checked)} /></td><td><button className="ghost small" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button></td></tr>)}</tbody></table>
        <button className="secondary small" onClick={() => setRows([...rows, { name: '', required: false, expiry: false }])}>Add type</button>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" onClick={save}>Save types</button></div>
      </div>
    </Modal>
  )
}
