import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal } from '../components/ui'
import MoveForm, { MOVE_TYPES } from '../components/MoveForm'
import { fmtDate } from '../lib/util'

export default function Stock() {
  const { lk, lvl, refresh } = useApp()
  const nav = useNavigate()
  const { data, err } = useLoad(() => api.listStock())
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [onlyLow, setOnlyLow] = useState(false)
  const [form, setForm] = useState(null)
  const [ledgerOf, setLedgerOf] = useState(null)
  const [ok, setOk] = useState('')
  if (err) return <Err msg={err} />
  if (!data) return <Loading />

  const stores = lk.stores
  const qty = (itemId, storeId) => data.balances.filter((b) => b.item_id === itemId && (storeId == null || Number(b.store_id) === storeId)).reduce((a, b) => a + Number(b.qty), 0)
  const ql = q.toLowerCase()
  const rows = data.items.filter((i) => i.active).map((i) => ({ ...i, total: qty(i.id) }))
    .map((i) => ({ ...i, state: i.total <= 0 ? 'out' : i.min_level > 0 && i.total < i.min_level ? 'low' : 'ok' }))
    .filter((i) => (!cat || String(i.category_id) === cat) && (!onlyLow || i.state !== 'ok') &&
      (!ql || (i.name + ' ' + i.item_code + ' ' + (i.rack || '')).toLowerCase().includes(ql)))
  const low = rows.filter((r) => r.state === 'low').length
  const out = rows.filter((r) => r.state === 'out').length

  return (
    <>
      <div className="phead">
        <div><h1>Stock</h1><p className="sub">Live balance of every item in every store</p></div>
        <div className="row">
          {lvl('store') >= 2 && ['in', 'out', 'transfer'].map((t) => <button key={t} className={t === 'in' ? 'primary' : 'secondary'} onClick={() => setForm(t)}>{MOVE_TYPES[t].short}</button>)}
          {lvl('store') >= 3 && <button className="secondary" onClick={() => setForm('adjust')}>Adjustment</button>}
        </div>
      </div>
      {ok && <div className="alert good">{ok} <button className="link small" onClick={() => nav('/moves')}>View movements</button></div>}
      <div className="kpis">
        <div className="kpi"><span className="kl">Items</span><span className="kv">{rows.length}</span></div>
        <div className={'kpi ' + (low ? 'warn' : '')}><span className="kl">Below minimum</span><span className="kv">{low}</span></div>
        <div className={'kpi ' + (out ? 'bad' : '')}><span className="kl">Out of stock</span><span className="kv">{out}</span></div>
        <div className="kpi"><span className="kl">Stores</span><span className="kv">{stores.length}</span></div>
      </div>
      <div className="filters">
        <input className="search" placeholder="Search item, code or rack" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All categories</option>
          {lk.itemCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label className="chk"><input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} /> Low and out of stock only</label>
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Code</th><th>Item</th><th>Unit</th>
              {stores.map((s) => <th key={s.id} className="num">{s.name}</th>)}
              <th className="num">Total</th><th className="num">Min</th><th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.id} onClick={() => setLedgerOf(i)}>
                <td className="mono">{i.item_code}</td>
                <td><b>{i.name}</b>{i.rack && <div className="muted small">Rack {i.rack}</div>}</td>
                <td>{i.unit}</td>
                {stores.map((s) => { const v = qty(i.id, s.id); return <td key={s.id} className={'num' + (v ? '' : ' muted')}>{v || '—'}</td> })}
                <td className="num"><b>{i.total}</b></td>
                <td className="num muted">{Number(i.min_level) || '—'}</td>
                <td><span className={'chip ' + (i.state === 'ok' ? 'green' : i.state === 'low' ? 'amber' : 'red')}>{i.state === 'ok' ? 'OK' : i.state === 'low' ? 'Low' : 'Out'}</span></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={stores.length + 6} className="muted pad">No items found</td></tr>}
          </tbody>
        </table>
      </div>
      {form && <MoveForm type={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); setOk(MOVE_TYPES[form].short + ' posted.'); refresh() }} />}
      {ledgerOf && <ItemLedger item={ledgerOf} onClose={() => setLedgerOf(null)} />}
    </>
  )
}

const TYPE_CHIP = { in: 'green', out: 'red', transfer: 'blue', adjust: 'amber' }

function ItemLedger({ item, onClose }) {
  const { lk } = useApp()
  const { data, err } = useLoad(() => api.itemLedger(item.id), [item.id])
  return (
    <Modal title={`${item.item_code} · ${item.name}`} onClose={onClose} wide>
      <div className="kpis" style={{ marginTop: 0 }}>
        {lk.stores.map((s) => {
          const v = (data || []).filter((l) => Number(l.store_id) === s.id).reduce((a, l) => a + Number(l.qty), 0)
          return <div key={s.id} className="kpi"><span className="kl">{s.name}</span><span className="kv">{v} <small>{item.unit}</small></span></div>
        })}
      </div>
      <Err msg={err} />
      {!data ? <Loading /> : (
        <div className="tablewrap">
          <table className="tbl">
            <thead><tr><th>Date</th><th>Document</th><th>Type</th><th>Store</th><th className="num">Qty</th><th>Party / Reference</th></tr></thead>
            <tbody>
              {data.map((l) => (
                <tr key={l.id} className={l.reversal || l.move?.status === 'cancelled' ? 'off' : ''}>
                  <td>{fmtDate(l.move?.move_date || l.at)}</td>
                  <td className="mono">{l.move?.move_no}{l.reversal && <span className="muted small"> (reversal)</span>}</td>
                  <td><span className={'chip ' + TYPE_CHIP[l.move?.type]}>{MOVE_TYPES[l.move?.type]?.short}</span></td>
                  <td>{lk.stores.find((s) => s.id === Number(l.store_id))?.name}</td>
                  <td className={'num ' + (Number(l.qty) < 0 ? 'bad' : 'good')}>{Number(l.qty) > 0 ? '+' : ''}{Number(l.qty)}</td>
                  <td className="small">{[l.move?.party, l.move?.reference].filter(Boolean).join(' · ') || '—'}</td>
                </tr>
              ))}
              {data.length === 0 && <tr><td colSpan="6" className="muted pad">No movements yet</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}
