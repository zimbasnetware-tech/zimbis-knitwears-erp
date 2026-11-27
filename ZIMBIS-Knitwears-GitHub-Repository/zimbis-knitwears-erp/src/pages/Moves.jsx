import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import MoveForm, { MOVE_TYPES } from '../components/MoveForm'
import GatePassForm from '../components/GatePassForm'
import { fmtDate, fmtDT, money } from '../lib/util'

const TYPE_CHIP = { in: 'green', out: 'red', transfer: 'blue', adjust: 'amber' }

export default function Moves() {
  const { lk, lvl, refresh } = useApp()
  const nav = useNavigate()
  const { data, err } = useLoad(() => api.listMoves())
  const [type, setType] = useState('')
  const [store, setStore] = useState('')
  const [q, setQ] = useState('')
  const [form, setForm] = useState(null)
  const [open, setOpen] = useState(null)
  const [gpFrom, setGpFrom] = useState(null)
  const [ok, setOk] = useState('')
  if (err) return <Err msg={err} />
  if (!data) return <Loading />

  const sname = (id) => lk.stores.find((s) => s.id === Number(id))?.name || '—'
  const ql = q.toLowerCase()
  const rows = data.filter((m) => (!type || m.type === type) && (!store || String(m.store_id) === store || String(m.to_store_id) === store) &&
    (!ql || [m.move_no, m.party, m.reference, m.project, ...m.lines.map((l) => l.item?.name)].some((x) => x && x.toLowerCase().includes(ql))))

  return (
    <>
      <div className="phead">
        <div><h1>Stock Movements</h1><p className="sub">Every receipt, issue, transfer and adjustment</p></div>
        <div className="row">
          {lvl('store') >= 2 && ['in', 'out', 'transfer'].map((t) => <button key={t} className={t === 'in' ? 'primary' : 'secondary'} onClick={() => setForm(t)}>{MOVE_TYPES[t].short}</button>)}
          {lvl('store') >= 3 && <button className="secondary" onClick={() => setForm('adjust')}>Adjustment</button>}
        </div>
      </div>
      {ok && <div className="alert good">{ok}</div>}
      <div className="filters">
        <input className="search" placeholder="Search document, party, reference or item" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All types</option>
          {Object.entries(MOVE_TYPES).map(([k, v]) => <option key={k} value={k}>{v.short}</option>)}
        </select>
        <select value={store} onChange={(e) => setStore(e.target.value)}>
          <option value="">All stores</option>
          {lk.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Document</th><th>Date</th><th>Type</th><th>Store</th><th>Party</th><th>Items</th><th>By</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} onClick={() => setOpen(m)} className={m.status === 'cancelled' ? 'off' : ''}>
                <td className="mono"><b>{m.move_no}</b>{m.reference && <div className="muted small">{m.reference}</div>}</td>
                <td>{fmtDate(m.move_date)}</td>
                <td><span className={'chip ' + TYPE_CHIP[m.type]}>{MOVE_TYPES[m.type].short}</span></td>
                <td>{sname(m.store_id)}{m.to_store_id && <span className="muted"> to {sname(m.to_store_id)}</span>}</td>
                <td>{m.party || '—'}{m.project && <div className="muted small">{m.project}</div>}</td>
                <td className="small">{m.lines.slice(0, 2).map((l) => `${l.item?.name} (${Number(l.qty)})`).join(', ')}{m.lines.length > 2 ? ` +${m.lines.length - 2} more` : ''}</td>
                <td className="small">{m.author?.full_name || '—'}</td>
                <td><span className={'chip ' + (m.status === 'posted' ? 'gray' : 'red')}>{m.status === 'posted' ? 'Posted' : 'Cancelled'}</span></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan="8" className="muted pad">No movements found</td></tr>}
          </tbody>
        </table>
      </div>
      {form && <MoveForm type={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); setOk(MOVE_TYPES[form].short + ' posted.'); refresh() }} />}
      {open && <MoveDetail m={open} sname={sname} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); refresh() }}
        onGatePass={() => { setGpFrom(open); setOpen(null) }} />}
      {gpFrom && <GatePassForm fromMove={gpFrom} onClose={() => setGpFrom(null)} onSaved={(id) => { setGpFrom(null); nav('/gatepasses/' + id) }} />}
    </>
  )
}

function MoveDetail({ m, sname, onClose, onChanged, onGatePass }) {
  const { lvl } = useApp()
  const [err, setErr] = useState('')
  const total = m.lines.reduce((a, l) => a + (l.rate ? Number(l.rate) * Number(l.qty) : 0), 0)
  const cancel = async () => {
    const r = await ask('Reason for cancelling ' + m.move_no + '?', { placeholder: 'e.g. Wrong store selected' })
    if (!r) return
    try { await api.cancelMove(m.id, r); onChanged() } catch (e) { setErr(e.message) }
  }
  return (
    <Modal title={`${m.move_no} · ${MOVE_TYPES[m.type].label}`} onClose={onClose} wide>
      <dl className="dl">
        <dt>Date</dt><dd>{fmtDate(m.move_date)}</dd>
        <dt>Store</dt><dd>{sname(m.store_id)}{m.to_store_id ? ' to ' + sname(m.to_store_id) : ''}</dd>
        {m.party && <><dt>Party</dt><dd>{m.party}</dd></>}
        {m.reference && <><dt>Reference</dt><dd>{m.reference}</dd></>}
        {m.project && <><dt>Project</dt><dd>{m.project}</dd></>}
        {m.notes && <><dt>Notes</dt><dd>{m.notes}</dd></>}
        <dt>Posted by</dt><dd>{m.author?.full_name || '—'} · {fmtDT(m.created_at)}</dd>
        {m.status === 'cancelled' && <><dt>Cancelled</dt><dd className="bad">{m.cancel_reason}</dd></>}
      </dl>
      <div className="tablewrap" style={{ marginTop: 12 }}>
        <table className="tbl">
          <thead><tr><th>Code</th><th>Item</th><th className="num">Qty</th>{m.type === 'in' && <th className="num">Rate</th>}<th>Remarks</th></tr></thead>
          <tbody>
            {m.lines.map((l) => (
              <tr key={l.id}><td className="mono">{l.item?.item_code}</td><td>{l.item?.name}</td><td className="num">{Number(l.qty)} {l.item?.unit}</td>
                {m.type === 'in' && <td className="num">{l.rate ? money(l.rate) : '—'}</td>}<td>{l.remarks || ''}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {m.type === 'in' && total > 0 && <p className="muted small">Value of this receipt: <b>{money(total)}</b></p>}
      <Err msg={err} />
      <div className="actions">
        {m.status === 'posted' && ['out', 'transfer'].includes(m.type) && lvl('store') >= 2 && <button className="secondary" onClick={onGatePass}>Create gate pass</button>}
        {m.status === 'posted' && lvl('store') >= 3 && <button className="ghost danger" onClick={cancel}>Cancel movement</button>}
        <button className="primary" onClick={onClose}>Close</button>
      </div>
    </Modal>
  )
}
