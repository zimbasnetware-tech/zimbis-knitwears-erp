import { useEffect, useMemo, useState } from 'react'
import { ProjectCodes } from './kit'
import { api } from '../api'
import { useApp } from '../App'
import { Modal, Err } from './ui'

export const MOVE_TYPES = {
  in: { label: 'Stock In (GRN)', short: 'Stock In', party: 'Supplier / received from', hint: 'Goods received into the store' },
  out: { label: 'Stock Out (Issue)', short: 'Stock Out', party: 'Issued to (customer / site / person)', hint: 'Goods issued from the store' },
  transfer: { label: 'Store Transfer', short: 'Transfer', party: 'Carried by', hint: 'Move goods from one store to another' },
  adjust: { label: 'Stock Adjustment', short: 'Adjustment', party: 'Counted by', hint: 'Correct the balance after a physical count (+ or -)' },
}

const emptyLine = () => ({ item_id: '', qty: '', rate: '', remarks: '' })

export default function MoveForm({ type, onClose, onSaved, preset }) {
  const { lk } = useApp()
  const [stock, setStock] = useState(null)
  const [f, setF] = useState({
    store_id: preset?.store_id || lk.stores[0]?.id || '', to_store_id: '', move_date: new Date().toISOString().slice(0, 10),
    party: preset?.party || '', reference: preset?.reference || '', project: '', notes: '',
  })
  const [lines, setLines] = useState(preset?.lines?.length ? preset.lines : [emptyLine()])
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const meta = MOVE_TYPES[type]

  useEffect(() => { api.listStock().then(setStock).catch((e) => setErr(e.message)) }, [])
  const items = useMemo(() => (stock?.items || []).filter((i) => i.active), [stock])
  const avail = (itemId) => (stock?.balances || []).filter((b) => b.item_id === itemId && Number(b.store_id) === Number(f.store_id)).reduce((a, b) => a + Number(b.qty), 0)
  const filtered = q ? items.filter((i) => (i.name + ' ' + i.item_code).toLowerCase().includes(q.toLowerCase())) : items

  const setLine = (k, patch) => setLines(lines.map((l, i) => (i === k ? { ...l, ...patch } : l)))
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  const save = async (e) => {
    e.preventDefault()
    setErr('')
    const clean = lines.filter((l) => l.item_id || l.qty)
    if (!clean.length) return setErr('Add at least one item')
    if (clean.some((l) => !l.item_id || !Number(l.qty))) return setErr('Every line needs an item and a quantity')
    setBusy(true)
    try {
      const id = await api.postMove({
        type, ...f, store_id: Number(f.store_id), to_store_id: type === 'transfer' ? Number(f.to_store_id) : null,
        lines: clean.map((l) => ({ item_id: l.item_id, qty: Number(l.qty), rate: type === 'in' && l.rate ? Number(l.rate) : null, remarks: l.remarks || null })),
      })
      onSaved(id, type)
    } catch (x) { setErr(x.message); setBusy(false) }
  }

  return (
    <Modal title={meta.label} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <p className="muted small" style={{ margin: 0 }}>{meta.hint}</p>
        <div className="grid4">
          <label>{type === 'transfer' ? 'From store' : 'Store'}
            <select value={f.store_id} onChange={set('store_id')} required>
              {lk.stores.filter((s) => s.active !== false).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          {type === 'transfer' && (
            <label>To store
              <select value={f.to_store_id} onChange={set('to_store_id')} required>
                <option value="">Select</option>
                {lk.stores.filter((s) => s.active !== false && String(s.id) !== String(f.store_id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          )}
          <label>Date<input type="date" value={f.move_date} onChange={set('move_date')} required /></label>
          <label>{meta.party}<input value={f.party} onChange={set('party')} /></label>
          <label>Reference no.<input value={f.reference} onChange={set('reference')} placeholder={type === 'in' ? 'PO / bill no.' : 'MR / DC no.'} /></label>
          {type !== 'adjust' && <label>Project<input list="prj-codes" value={f.project} onChange={set('project')} placeholder="e.g. AIIAP BHS" /><ProjectCodes /></label>}
        </div>

        <fieldset>
          <legend>Items</legend>
          <input className="search" placeholder="Filter the item list (name or code)" value={q} onChange={(e) => setQ(e.target.value)} />
          {!stock && <p className="muted small">Loading items</p>}
          <table className="tbl lines">
            <thead>
              <tr>
                <th style={{ width: '42%' }}>Item</th>
                {type !== 'in' && <th>Available</th>}
                <th>Qty{type === 'adjust' ? ' (+/-)' : ''}</th>
                {type === 'in' && <th>Rate (Rs)</th>}
                <th>Remarks</th><th />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, k) => {
                const it = items.find((i) => i.id === l.item_id)
                const a = l.item_id ? avail(l.item_id) : null
                const short = type !== 'in' && it && Number(l.qty) > 0 && type !== 'adjust' && Number(l.qty) > a
                return (
                  <tr key={k}>
                    <td>
                      <select value={l.item_id} onChange={(e) => setLine(k, { item_id: e.target.value })}>
                        <option value="">Select item</option>
                        {(it && !filtered.includes(it) ? [it, ...filtered] : filtered).map((i) => <option key={i.id} value={i.id}>{i.item_code} · {i.name}</option>)}
                      </select>
                    </td>
                    {type !== 'in' && <td className={short ? 'bad' : 'muted'}>{a === null ? '—' : `${a} ${it?.unit || ''}`}</td>}
                    <td><input type="number" step="any" value={l.qty} onChange={(e) => setLine(k, { qty: e.target.value })} /></td>
                    {type === 'in' && <td><input type="number" step="any" min="0" value={l.rate} onChange={(e) => setLine(k, { rate: e.target.value })} /></td>}
                    <td><input value={l.remarks} onChange={(e) => setLine(k, { remarks: e.target.value })} /></td>
                    <td>{lines.length > 1 && <button type="button" className="link small" onClick={() => setLines(lines.filter((_, i) => i !== k))}>Remove</button>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <button type="button" className="secondary small" onClick={() => setLines([...lines, emptyLine()])}>Add line</button>
        </fieldset>
        <label>Notes<textarea rows="2" value={f.notes} onChange={set('notes')} /></label>
        <Err msg={err} />
        <div className="actions">
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy || !stock}>{busy ? 'Saving' : 'Post ' + meta.short}</button>
        </div>
      </form>
    </Modal>
  )
}
