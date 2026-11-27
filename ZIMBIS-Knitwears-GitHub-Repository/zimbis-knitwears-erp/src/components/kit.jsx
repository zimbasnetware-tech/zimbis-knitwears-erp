// Small shared building blocks for the later modules (Import, Sales, Accounts, Projects, Tenders, Assets, Documents).
import { useState } from 'react'
import { api } from '../api'
import { useLoad } from './ui'

export const Chip = ({ map, s }) => { const [l, c] = map[s] || [s, 'gray']; return <span className={'chip ' + c}>{l}</span> }

export function Tabs({ list, on, set }) {
  return <div className="tabs">{list.map((t) => <button key={t} className={on === t ? 'on' : ''} onClick={() => set(t)}>{t}</button>)}</div>
}

export function Kpi({ label, value, sub, tone, onClick }) {
  const C = onClick ? 'button' : 'div'
  return <C className={'kpi' + (tone ? ' ' + tone : '')} onClick={onClick}><span className="kl">{label}</span><span className="kv">{value}</span>{sub != null && <span className="ks">{sub}</span>}</C>
}

// label / value pairs in a responsive grid
export function Facts({ rows }) {
  return <div className="facts">{rows.filter(Boolean).map(([k, v]) => <div key={k}><span>{k}</span><b>{v ?? '—'}</b></div>)}</div>
}

// item lines editor: [{item_id, qty, rate, ...extra}]
export function ItemLines({ items, lines, setLines, rateLabel = 'Rate', extra = [], allowText = false, units = true }) {
  const set = (i, k, v) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  const pick = (i, id) => {
    const it = items.find((x) => x.id === id)
    setLines(lines.map((l, j) => (j === i ? { ...l, item_id: id, description: l.description || '', rate: l.rate || (it?.sale_rate ?? '') } : l)))
  }
  return (
    <div className="lines-ed">
      <table className="tbl">
        <thead><tr><th>Item</th>{allowText && <th>Description</th>}{extra.map((e) => <th key={e.k}>{e.label}</th>)}<th className="num">Qty</th><th className="num">{rateLabel}</th><th /></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td><select value={l.item_id || ''} onChange={(e) => pick(i, e.target.value)}>
                <option value="">{allowText ? 'Service / other (no stock)' : 'Choose item'}</option>
                {items.filter((x) => x.active !== false || x.id === l.item_id).map((x) => <option key={x.id} value={x.id}>{x.item_code} · {x.name}{units && x.unit ? ' (' + x.unit + ')' : ''}</option>)}
              </select></td>
              {allowText && <td><input value={l.description || ''} onChange={(e) => set(i, 'description', e.target.value)} placeholder={l.item_id ? 'optional' : 'what is it'} /></td>}
              {extra.map((e) => <td key={e.k}>{e.render ? e.render(l, (v) => set(i, e.k, v)) : <input value={l[e.k] ?? ''} onChange={(ev) => set(i, e.k, ev.target.value)} />}</td>)}
              <td className="num"><input type="number" step="any" min="0" value={l.qty} onChange={(e) => set(i, 'qty', e.target.value)} style={{ width: 90 }} /></td>
              <td className="num"><input type="number" step="any" min="0" value={l.rate} onChange={(e) => set(i, 'rate', e.target.value)} style={{ width: 110 }} /></td>
              <td><button type="button" className="ghost small" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="secondary small" onClick={() => setLines([...lines, { item_id: '', qty: 1, rate: '' }])}>Add line</button>
    </div>
  )
}

// a small form in a modal driven by a field list
export function useForm(init) {
  const [f, setF] = useState(init)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }))
  return [f, set, setF]
}

export const downloadCsv = (name, rows) => {
  if (!rows.length) return
  const cols = Object.keys(rows[0])
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }))
  a.download = name + '.csv'; a.click()
}

// datalist of live project codes (store issues and expense claims type the code)
export function ProjectCodes({ id = 'prj-codes' }) {
  const { data } = useLoad(() => (api.projectCodes ? api.projectCodes().catch(() => []) : Promise.resolve([])))
  return <datalist id={id}>{(data || []).map((p) => <option key={p.id} value={p.code}>{p.name}</option>)}</datalist>
}
