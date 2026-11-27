import { useEffect, useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { Modal, Err } from './ui'

// fromMove: create the gate pass for a stock issue / transfer (lines + store pre-filled)
export default function GatePassForm({ fromMove, onClose, onSaved }) {
  const { lk } = useApp()
  const [items, setItems] = useState([])
  const due = new Date(); due.setDate(due.getDate() + 7)
  const [f, setF] = useState({
    direction: 'out', returnable: false, expected_return: due.toISOString().slice(0, 10),
    store_id: fromMove?.store_id || lk.stores[0]?.id || '', party: fromMove?.party || '', person: '', person_phone: '',
    vehicle_no: '', destination: fromMove?.type === 'transfer' ? lk.stores.find((s) => s.id === Number(fromMove.to_store_id))?.name || '' : fromMove?.project || '',
    purpose: fromMove ? `Against ${fromMove.move_no}` : '', notes: '',
  })
  const [lines, setLines] = useState(fromMove ? fromMove.lines.map((l) => ({ item_id: l.item_id, description: '', qty: Number(l.qty) })) : [{ item_id: '', description: '', qty: '' }])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.listStock().then((d) => setItems(d.items.filter((i) => i.active))).catch(() => {}) }, [])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const setLine = (k, p) => setLines(lines.map((l, i) => (i === k ? { ...l, ...p } : l)))

  const save = async (e) => {
    e.preventDefault()
    setErr('')
    const clean = lines.filter((l) => (l.item_id || l.description) && Number(l.qty) > 0)
    if (!clean.length) return setErr('Add at least one item with a quantity')
    setBusy(true)
    try {
      const id = await api.createGatePass({
        ...f, store_id: f.store_id ? Number(f.store_id) : null, expected_return: f.returnable ? f.expected_return : null,
        move_id: fromMove?.id || null,
        lines: clean.map((l) => ({ item_id: l.item_id || null, description: l.description || null, qty: Number(l.qty) })),
      })
      onSaved(id)
    } catch (x) { setErr(x.message); setBusy(false) }
  }

  return (
    <Modal title={fromMove ? `Gate pass for ${fromMove.move_no}` : 'New gate pass'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid4">
          <label>Direction
            <select value={f.direction} onChange={set('direction')} disabled={!!fromMove}>
              <option value="out">Outward (leaving)</option><option value="in">Inward (coming in)</option>
            </select>
          </label>
          <label>Store
            <select value={f.store_id} onChange={set('store_id')} disabled={!!fromMove}>
              {lk.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="chk" style={{ alignSelf: 'end' }}><input type="checkbox" checked={f.returnable} onChange={set('returnable')} /> Returnable</label>
          {f.returnable && <label>Expected return<input type="date" value={f.expected_return} onChange={set('expected_return')} required /></label>}
        </div>
        <div className="grid3">
          <label>{f.direction === 'out' ? 'Issued to' : 'Received from'}<input value={f.party} onChange={set('party')} /></label>
          <label>Destination<input value={f.destination} onChange={set('destination')} /></label>
          <label>Purpose<input value={f.purpose} onChange={set('purpose')} /></label>
          <label>Person carrying<input value={f.person} onChange={set('person')} required /></label>
          <label>Person mobile<input value={f.person_phone} onChange={set('person_phone')} /></label>
          <label>Vehicle no.<input value={f.vehicle_no} onChange={set('vehicle_no')} placeholder="e.g. LEA-4512" /></label>
        </div>
        <fieldset>
          <legend>Items</legend>
          <table className="tbl lines">
            <thead><tr><th style={{ width: '45%' }}>Item (from list)</th><th>Or description</th><th>Qty</th><th /></tr></thead>
            <tbody>
              {lines.map((l, k) => (
                <tr key={k}>
                  <td><select value={l.item_id} onChange={(e) => setLine(k, { item_id: e.target.value })} disabled={!!fromMove}>
                    <option value="">Not in item list</option>
                    {items.map((i) => <option key={i.id} value={i.id}>{i.item_code} · {i.name}</option>)}
                  </select></td>
                  <td><input value={l.description} onChange={(e) => setLine(k, { description: e.target.value })} disabled={!!l.item_id} placeholder="e.g. Testing kit" /></td>
                  <td><input type="number" step="any" min="0" value={l.qty} onChange={(e) => setLine(k, { qty: e.target.value })} /></td>
                  <td>{!fromMove && lines.length > 1 && <button type="button" className="link small" onClick={() => setLines(lines.filter((_, i) => i !== k))}>Remove</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!fromMove && <button type="button" className="secondary small" onClick={() => setLines([...lines, { item_id: '', description: '', qty: '' }])}>Add line</button>}
        </fieldset>
        <label>Notes<textarea rows="2" value={f.notes} onChange={set('notes')} /></label>
        {fromMove && f.returnable && <p className="muted small" style={{ margin: 0 }}>When returned items are recorded, they are added back to stock automatically.</p>}
        <Err msg={err} />
        <div className="actions">
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>{busy ? 'Saving' : 'Create gate pass'}</button>
        </div>
      </form>
    </Modal>
  )
}
