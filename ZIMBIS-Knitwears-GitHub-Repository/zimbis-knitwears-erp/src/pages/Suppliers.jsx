import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal } from '../components/ui'
import { rs, telLink } from '../lib/util'

export default function Suppliers() {
  const { lvl, refresh } = useApp()
  const { data, err } = useLoad(() => api.listSuppliers())
  const { data: pay } = useLoad(() => api.payables())
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const due = (id) => (pay || []).filter((p) => p.supplier_id === id).reduce((a, p) => a + Number(p.balance), 0)
  const ql = q.toLowerCase()
  const rows = data.filter((s) => !ql || [s.name, s.supplier_code, s.city, s.categories, s.contact_person, s.ntn].some((x) => x && x.toLowerCase().includes(ql)))
  return (
    <>
      <div className="phead">
        <div><h1>Suppliers</h1><p className="sub">Everyone ASG buys from — local and foreign</p></div>
        {(lvl('purchase') >= 2 || lvl('import') >= 2) && <button className="primary" onClick={() => setEdit({})}>Add supplier</button>}
      </div>
      {msg && <div className="alert good">{msg}</div>}
      <div className="filters"><input className="search" placeholder="Search name, city, what they supply, NTN" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Code</th><th>Supplier</th><th>Supplies</th><th>Contact</th><th>City</th><th>Terms</th><th className="num">We owe</th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} className={s.active ? '' : 'off'} onClick={() => (lvl('purchase') >= 2 || lvl('import') >= 2) && setEdit(s)}>
                <td className="mono">{s.supplier_code}</td>
                <td><b>{s.name}</b>{s.kind === 'foreign' && <span className="chip blue" style={{ marginLeft: 6 }}>Foreign</span>}{s.ntn && <div className="muted small">NTN {s.ntn}</div>}</td>
                <td className="small">{s.categories}</td>
                <td>{s.contact_person}{s.phone && <div className="small" onClick={(e) => e.stopPropagation()}><a href={telLink(s.phone)}>{s.phone}</a></div>}</td>
                <td>{s.city}</td><td className="nowrap">{s.payment_days} days</td>
                <td className={'num mono' + (due(s.id) > 0 ? ' bad' : '')}>{due(s.id) ? rs(due(s.id)) : '—'}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan="7" className="muted pad">No suppliers yet</td></tr>}
          </tbody>
        </table>
      </div>
      {edit && <SupplierForm s={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); setMsg('Supplier saved.'); refresh() }} />}
    </>
  )
}

function SupplierForm({ s, onClose, onSaved }) {
  const [f, setF] = useState({ name: '', kind: 'local', contact_person: '', phone: '', email: '', address: '', city: '', country: 'Pakistan', ntn: '', strn: '', payment_days: 30, bank_details: '', categories: '', notes: '', active: true,
    ...Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v ?? ''])) })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.saveSupplier({ ...f, id: s.id }); onSaved() } catch (x) { setErr(x.message) } }
  return (
    <Modal title={s.id ? s.supplier_code + ' · ' + s.name : 'Add supplier'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          <label>Name<input value={f.name} onChange={set('name')} required /></label>
          <label>Type<select value={f.kind} onChange={set('kind')}><option value="local">Local</option><option value="foreign">Foreign (import)</option></select></label>
          <label>What they supply<input value={f.categories} onChange={set('categories')} placeholder="e.g. motors, sensors" /></label>
          <label>Contact person<input value={f.contact_person} onChange={set('contact_person')} /></label>
          <label>Phone<input value={f.phone} onChange={set('phone')} /></label>
          <label>Email<input value={f.email} onChange={set('email')} /></label>
          <label>Address<input value={f.address} onChange={set('address')} /></label>
          <label>City<input value={f.city} onChange={set('city')} /></label>
          <label>Country<input value={f.country} onChange={set('country')} /></label>
          <label>NTN<input value={f.ntn} onChange={set('ntn')} /></label>
          <label>STRN (sales tax)<input value={f.strn} onChange={set('strn')} /></label>
          <label>Payment terms (days)<input type="number" min="0" max="365" value={f.payment_days} onChange={set('payment_days')} /></label>
        </div>
        <label>Bank details<input value={f.bank_details} onChange={set('bank_details')} placeholder="Bank, account title, IBAN" /></label>
        <label>Notes<input value={f.notes} onChange={set('notes')} /></label>
        {s.id && <label className="chk"><input type="checkbox" checked={!!f.active} onChange={set('active')} /> Active (untick to stop new POs to this supplier)</label>}
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save supplier</button></div>
      </form>
    </Modal>
  )
}
