import { useEffect, useState } from 'react'
import { api } from '../api'
import { Modal, Err } from './ui'
import { calcQuote, rs, today } from '../lib/util'

const emptyLine = () => ({ item_id: '', description: '', details: '', qty: 1, unit: 'pcs', rate: '' })

// New quotation (leadId optional) or edit an existing draft (quote with items)
export default function QuoteForm({ quote, leadId, onClose, onSaved }) {
  const [S, setS] = useState(null)
  const [items, setItems] = useState([])
  const [leads, setLeads] = useState([])
  const [f, setF] = useState(() => quote
    ? { lead_id: quote.lead_id, subject: quote.subject || '', quote_date: quote.quote_date, valid_until: quote.valid_until || '',
        discount_percent: quote.discount_percent ?? 0, tax_percent: quote.tax_percent ?? '', terms: quote.terms || '', notes: quote.notes || '' }
    : { lead_id: leadId || '', subject: '', quote_date: today(), valid_until: '', discount_percent: 0, tax_percent: '', terms: null, notes: '' })
  const [lines, setLines] = useState(() => quote?.items?.length
    ? quote.items.map((i) => ({ item_id: i.item_id || '', description: i.description, details: i.details || '', qty: i.qty, unit: i.unit, rate: i.rate }))
    : [emptyLine()])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.quoteSettings().then((s) => {
      setS(s)
      setF((x) => ({ ...x, tax_percent: x.tax_percent === '' ? s.tax_percent ?? 0 : x.tax_percent, terms: x.terms ?? s.terms ?? '' }))
    }).catch((e) => setErr(e.message))
    api.listItems().then((r) => setItems((r || []).filter((i) => i.active !== false))).catch(() => setItems([]))
    if (!quote) api.listLeads().then((r) => setLeads(r.filter((l) => l.status === 'open' || l.id === leadId))).catch(() => setLeads([]))
  }, [quote, leadId])

  useEffect(() => {
    if (quote || f.subject || !f.lead_id) return
    const l = leads.find((x) => x.id === f.lead_id)
    if (l) setF((x) => ({ ...x, subject: l.title }))
  }, [f.lead_id, leads, quote, f.subject])

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const setLine = (k, patch) => setLines(lines.map((l, i) => (i === k ? { ...l, ...patch } : l)))
  const pickItem = (k, id) => {
    const it = items.find((i) => i.id === id)
    setLine(k, it ? { item_id: id, description: it.name + (it.brand ? ` (${it.brand}${it.model ? ' ' + it.model : ''})` : ''), unit: it.unit, rate: it.sale_rate ?? lines[k].rate } : { item_id: '' })
  }
  const move = (k, d) => {
    const j = k + d; if (j < 0 || j >= lines.length) return
    const n = [...lines];[n[k], n[j]] = [n[j], n[k]]; setLines(n)
  }

  const t = calcQuote(lines, f.discount_percent, f.tax_percent)
  const why = []
  if (S && Number(f.discount_percent) > Number(S.approval_discount_pct)) why.push(`discount above ${S.approval_discount_pct}%`)
  if (S && t.total > Number(S.approval_amount)) why.push(`total above ${rs(S.approval_amount)}`)

  const save = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      const id = await api.saveQuote({ ...f, id: quote?.id, lines: lines.filter((l) => l.description.trim() || l.item_id) })
      onSaved(id)
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }

  return (
    <Modal title={quote ? `Edit ${quote.quote_no}${quote.revision ? ' Rev ' + quote.revision : ''}` : 'New quotation'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid4">
          {!quote && (
            <label style={{ gridColumn: 'span 2' }}>Lead
              <select value={f.lead_id} onChange={set('lead_id')} required>
                <option value="">Select lead</option>
                {leads.map((l) => <option key={l.id} value={l.id}>{l.lead_no} · {l.title}{l.company ? ' · ' + l.company.name : ''}</option>)}
              </select>
            </label>
          )}
          <label style={{ gridColumn: quote ? 'span 2' : 'span 2' }}>Subject<input value={f.subject} onChange={set('subject')} placeholder="e.g. Supply and installation of boom barriers" /></label>
          <label>Date<input type="date" value={f.quote_date} onChange={set('quote_date')} required /></label>
          <label>Valid until<input type="date" value={f.valid_until} onChange={set('valid_until')} placeholder="auto" /></label>
          <label>Discount %<input type="number" step="any" min="0" max="100" value={f.discount_percent} onChange={set('discount_percent')} /></label>
          <label>GST / tax %<input type="number" step="any" min="0" max="100" value={f.tax_percent} onChange={set('tax_percent')} /></label>
        </div>
        {!f.valid_until && S && <p className="muted small" style={{ margin: 0 }}>Valid-until is set automatically to {S.validity_days} days after the date if left empty.</p>}

        <fieldset>
          <legend>Lines</legend>
          <div className="tablewrap" style={{ boxShadow: 'none' }}>
            <table className="tbl lines qlines">
              <thead><tr><th style={{ width: 28 }}>#</th><th style={{ width: '19%' }}>Item from list</th><th style={{ width: '34%' }}>Description</th><th style={{ width: 80 }}>Qty</th><th style={{ width: 80 }}>Unit</th><th style={{ width: 120 }}>Rate (Rs)</th><th className="num" style={{ width: 120 }}>Amount</th><th style={{ width: 92 }} /></tr></thead>
              <tbody>
                {lines.map((l, k) => (
                  <tr key={k}>
                    <td className="muted">{k + 1}</td>
                    <td>
                      <select value={l.item_id} onChange={(e) => pickItem(k, e.target.value)}>
                        <option value="">Custom line</option>
                        {items.map((i) => <option key={i.id} value={i.id}>{i.item_code} · {i.name}</option>)}
                      </select>
                    </td>
                    <td>
                      <input value={l.description} onChange={(e) => setLine(k, { description: e.target.value })} placeholder="Description *" />
                      <input className="qdetail" value={l.details} onChange={(e) => setLine(k, { details: e.target.value })} placeholder="Specs / details (optional)" />
                    </td>
                    <td><input type="number" step="any" min="0" value={l.qty} onChange={(e) => setLine(k, { qty: e.target.value })} /></td>
                    <td><input value={l.unit} onChange={(e) => setLine(k, { unit: e.target.value })} /></td>
                    <td><input type="number" step="any" min="0" value={l.rate} onChange={(e) => setLine(k, { rate: e.target.value })} /></td>
                    <td className="num mono">{rs((Number(l.qty) || 0) * (Number(l.rate) || 0))}</td>
                    <td className="lineops">
                      <button type="button" className="link small" onClick={() => move(k, -1)} disabled={k === 0}>Up</button>
                      <button type="button" className="link small" onClick={() => move(k, 1)} disabled={k === lines.length - 1}>Down</button>
                      {lines.length > 1 && <button type="button" className="link small" onClick={() => setLines(lines.filter((_, i) => i !== k))}>Remove</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <button type="button" className="secondary small" onClick={() => setLines([...lines, emptyLine()])}>Add line</button>
            <table className="qtot">
              <tbody>
                <tr><td>Subtotal</td><td>{rs(t.subtotal)}</td></tr>
                {Number(f.discount_percent) > 0 && <tr><td>Discount {f.discount_percent}%</td><td>- {rs(t.discount_amount)}</td></tr>}
                {Number(f.tax_percent) > 0 && <tr><td>GST {f.tax_percent}%</td><td>{rs(t.tax_amount)}</td></tr>}
                <tr className="grand"><td>Total</td><td>{rs(t.total)}</td></tr>
              </tbody>
            </table>
          </div>
        </fieldset>
        {why.length > 0 && <div className="alert">This quotation will need CRM manager approval before sending ({why.join(', ')}).</div>}

        <div className="cols2">
          <label>Terms and conditions<textarea rows={6} value={f.terms ?? ''} onChange={set('terms')} /></label>
          <label>Internal notes (not printed)<textarea rows={6} value={f.notes} onChange={set('notes')} /></label>
        </div>
        <Err msg={err} />
        <div className="actions">
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy || !S}>{busy ? 'Saving' : 'Save draft'}</button>
        </div>
      </form>
    </Modal>
  )
}
