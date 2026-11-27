import { useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import { Chip, Tabs, Kpi, Facts, ItemLines, useForm, downloadCsv } from '../components/kit'
import { rs, money, fmtDate, today, amountInWords } from '../lib/util'

export const SOST = { open: ['Open', 'blue'], partial: ['Part delivered', 'amber'], delivered: ['Delivered', 'green'], closed: ['Closed', 'gray'], cancelled: ['Cancelled', 'gray'] }
export const INVST = { unpaid: ['Unpaid', 'amber'], partial: ['Part paid', 'blue'], paid: ['Paid', 'green'], cancelled: ['Cancelled', 'gray'] }
const soTotal = (o) => Number(o.total ?? 0)

export default function Sales() {
  const { lvl, refresh } = useApp()
  const nav = useNavigate()
  const [tab, setTab] = useState('Sales orders')
  const { data: sos, err } = useLoad(() => api.listSOs())
  const { data: inv } = useLoad(() => api.listInvoices())
  const { data: dcs } = useLoad(() => api.listDCs())
  const { data: rec } = useLoad(() => api.salesReceivables())
  const [form, setForm] = useState(null)
  const [q, setQ] = useState('')
  if (err) return <Err msg={err} />
  if (!sos) return <Loading />
  const ql = q.toLowerCase()
  const open = sos.filter((o) => ['open', 'partial'].includes(o.status))
  const toInv = sos.filter((o) => o.status !== 'cancelled').reduce((a, o) => a + (o.lines || []).reduce((s, l) => s + Math.max((l.item_id ? l.delivered_qty : l.qty) - l.invoiced_qty, 0) * l.rate, 0), 0)
  const recT = (rec || []).reduce((a, r) => a + Number(r.balance), 0), over = (rec || []).filter((r) => r.days_overdue > 0)
  const canInv = lvl('sales') >= 2 || lvl('accounts') >= 2 || lvl('crm') >= 3
  const tabs = ['Sales orders', 'Delivery challans', ...(inv && (lvl('sales') || lvl('accounts') || lvl('crm') >= 3) ? ['Invoices', 'Receivables'] : [])]
  return (
    <>
      <div className="phead">
        <div><h1>Sales</h1><p className="sub">Sales orders, delivery challans, tax invoices and customer payments</p></div>
        <div className="row">
          {canInv && <button className="secondary" onClick={() => setForm('invoice')}>Direct invoice</button>}
          {(lvl('sales') >= 2 || lvl('crm') >= 2) && <button className="primary" onClick={() => setForm('so')}>New sales order</button>}
        </div>
      </div>
      <div className="kpis">
        <Kpi label="Open orders" value={open.length} sub={money(open.reduce((a, o) => a + soTotal(o), 0))} onClick={() => setTab('Sales orders')} />
        <Kpi label="To deliver" value={open.filter((o) => (o.lines || []).some((l) => l.item_id && l.delivered_qty < l.qty)).length} sub="orders with items pending" />
        <Kpi label="Ready to invoice" value={money(toInv)} sub="delivered, not invoiced (before tax)" tone={toInv > 0 ? 'warn' : ''} />
        <Kpi label="Receivable" value={money(recT)} sub={over.length ? `${over.length} invoice(s) overdue` : 'nothing overdue'} tone={over.length ? 'bad' : ''} onClick={() => setTab('Receivables')} />
      </div>
      <Tabs list={tabs} on={tab} set={setTab} />
      <div className="filters"><input className="search" placeholder="Search number, customer, customer PO" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {tab === 'Sales orders' && <div className="tablewrap"><table className="tbl">
        <thead><tr><th>Order</th><th>Customer</th><th>Date</th><th>From</th><th className="num">Total</th><th>Progress</th><th>Status</th></tr></thead>
        <tbody>{sos.filter((o) => !ql || [o.so_no, o.company?.name, o.customer_po].some((x) => x && x.toLowerCase().includes(ql))).map((o) => {
          const L = o.lines || [], it = L.filter((l) => l.item_id)
          return <tr key={o.id} onClick={() => nav('/sales/' + o.id)}>
            <td className="mono"><b>{o.so_no}</b>{o.customer_po && <div className="muted small">PO {o.customer_po}</div>}</td><td>{o.company?.name}</td><td className="nowrap">{fmtDate(o.so_date)}</td>
            <td className="small">{o.quotation ? o.quotation.quote_no + (o.quotation.revision ? ' Rev ' + o.quotation.revision : '') : 'Direct'}</td><td className="num mono">{money(o.total)}</td>
            <td className="small">{it.length ? `Delivered ${it.filter((l) => l.delivered_qty >= l.qty).length}/${it.length}` : 'Service only'} · Invoiced {L.filter((l) => l.invoiced_qty >= l.qty).length}/{L.length}</td>
            <td><Chip map={SOST} s={o.status} /></td></tr>
        })}{sos.length === 0 && <tr><td colSpan="7" className="muted pad">No sales orders yet. Accepted quotations can be turned into orders.</td></tr>}</tbody>
      </table></div>}
      {tab === 'Delivery challans' && <div className="tablewrap"><table className="tbl">
        <thead><tr><th>Challan</th><th>Order</th><th>Customer</th><th>Date</th><th>Vehicle</th><th>Received by</th><th>Status</th></tr></thead>
        <tbody>{(dcs || []).filter((d) => !ql || [d.dc_no, d.so?.so_no, d.company?.name].some((x) => x && x.toLowerCase().includes(ql))).map((d) => <tr key={d.id} onClick={() => nav('/dc/' + d.id)}>
          <td className="mono"><b>{d.dc_no}</b></td><td className="mono">{d.so?.so_no}</td><td>{d.company?.name}</td><td>{fmtDate(d.dc_date)}</td><td>{d.vehicle_no || '—'}</td><td>{d.received_by || '—'}</td>
          <td>{d.status === 'cancelled' ? <span className="chip gray">Cancelled</span> : <span className="chip green">Delivered</span>}</td></tr>)}
          {!dcs?.length && <tr><td colSpan="7" className="muted pad">No challans yet</td></tr>}</tbody>
      </table></div>}
      {tab === 'Invoices' && <div className="tablewrap"><table className="tbl">
        <thead><tr><th>Invoice</th><th>Customer</th><th>Date</th><th>Due</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th></tr></thead>
        <tbody>{(inv || []).filter((i) => !ql || [i.inv_no, i.company?.name, i.so?.so_no].some((x) => x && x.toLowerCase().includes(ql))).map((i) => <tr key={i.id} onClick={() => nav('/invoices/' + i.id)}>
          <td className="mono"><b>{i.inv_no}</b>{i.so && <div className="muted small">{i.so.so_no}</div>}</td><td>{i.company?.name}</td><td className="nowrap">{fmtDate(i.inv_date)}</td>
          <td className={'nowrap' + (['unpaid', 'partial'].includes(i.status) && i.due_date < today() ? ' bad' : '')}>{fmtDate(i.due_date)}</td>
          <td className="num mono">{money(i.total)}</td><td className="num mono">{Number(i.balance) ? money(i.balance) : '—'}</td><td><Chip map={INVST} s={i.status} /></td></tr>)}
          {!inv?.length && <tr><td colSpan="7" className="muted pad">No invoices yet</td></tr>}</tbody>
      </table></div>}
      {tab === 'Receivables' && <Receivables rows={rec || []} />}
      {form === 'so' && <SOForm o={{}} onClose={() => setForm(null)} onSaved={(id) => { setForm(null); refresh(); nav('/sales/' + id) }} />}
      {form === 'invoice' && <DirectInvoice onClose={() => setForm(null)} onSaved={(id) => { setForm(null); refresh(); nav('/invoices/' + id) }} />}
    </>
  )
}

function Receivables({ rows }) {
  const nav = useNavigate()
  const B = [['Not due', (r) => r.days_overdue === 0], ['1-30 days', (r) => r.days_overdue > 0 && r.days_overdue <= 30], ['31-60', (r) => r.days_overdue > 30 && r.days_overdue <= 60], ['61-90', (r) => r.days_overdue > 60 && r.days_overdue <= 90], ['Over 90', (r) => r.days_overdue > 90]]
  const by = {}
  rows.forEach((r) => { by[r.company] = by[r.company] || { company: r.company, total: 0, b: B.map(() => 0) }; by[r.company].total += Number(r.balance); B.forEach(([, f], k) => { if (f(r)) by[r.company].b[k] += Number(r.balance) }) })
  return (
    <>
      <div className="card scrollx"><h2>Ageing by customer</h2><table className="tbl">
        <thead><tr><th>Customer</th>{B.map(([l]) => <th key={l} className="num">{l}</th>)}<th className="num">Total</th></tr></thead>
        <tbody>{Object.values(by).sort((a, b) => b.total - a.total).map((c) => <tr key={c.company}><td>{c.company}</td>{c.b.map((v, k) => <td key={k} className={'num mono' + (k > 1 && v ? ' bad' : '')}>{v ? money(v) : '—'}</td>)}<td className="num mono"><b>{money(c.total)}</b></td></tr>)}
          {rows.length === 0 && <tr><td colSpan="7" className="muted pad">Nothing receivable</td></tr>}</tbody>
      </table>
        {rows.length > 0 && <button className="ghost small" onClick={() => downloadCsv('receivables', rows.map((r) => ({ invoice: r.inv_no, customer: r.company, date: r.inv_date, due: r.due_date, total: r.total, paid: r.paid, balance: r.balance, days_overdue: r.days_overdue })))}>Download CSV</button>}</div>
      <div className="card scrollx"><h2>Open invoices</h2><table className="tbl">
        <thead><tr><th>Invoice</th><th>Customer</th><th>Due</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Balance</th><th className="num">Overdue</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.invoice_id} onClick={() => nav('/invoices/' + r.invoice_id)} style={{ cursor: 'pointer' }}><td className="mono">{r.inv_no}</td><td>{r.company}</td><td>{fmtDate(r.due_date)}</td>
          <td className="num mono">{money(r.total)}</td><td className="num mono">{money(r.paid)}</td><td className="num mono"><b>{money(r.balance)}</b></td><td className={'num' + (r.days_overdue ? ' bad' : '')}>{r.days_overdue ? r.days_overdue + ' days' : '—'}</td></tr>)}</tbody>
      </table></div>
    </>
  )
}

function CustomerSelect({ value, onChange }) {
  const { data } = useLoad(() => api.listCompanies())
  return <select value={value || ''} onChange={onChange} required><option value="">Choose customer</option>{(data || []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.city ? ' · ' + c.city : ''}</option>)}</select>
}

function SOForm({ o, onClose, onSaved }) {
  const { lk } = useApp()
  const { data: stock } = useLoad(() => api.listStock())
  const [f, set] = useForm({ company_id: '', customer_po: '', so_date: today(), delivery_date: '', store_id: 1, site_address: '', tax_percent: 18, discount_percent: 0, notes: '',
    ...Object.fromEntries(Object.entries(o).filter(([k]) => !['lines', 'company', 'dcs', 'invoices', 'advances', 'quotation', 'contact', 'author'].includes(k)).map(([k, v]) => [k, v ?? ''])) })
  const locked = o.id && o.lines.some((l) => l.delivered_qty > 0 || l.invoiced_qty > 0)
  const [lines, setLines] = useState(o.lines ? o.lines.map((l) => ({ item_id: l.item_id || '', description: l.description, unit: l.unit, qty: l.qty, rate: l.rate })) : [{ item_id: '', description: '', qty: 1, rate: '' }])
  const [err, setErr] = useState('')
  if (!stock) return <Modal title="Sales order" onClose={onClose}><Loading /></Modal>
  const sub = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0), da = sub * (Number(f.discount_percent) || 0) / 100, tx = (sub - da) * (Number(f.tax_percent) || 0) / 100
  const save = async (e) => { e.preventDefault(); setErr(''); try { onSaved(await api.saveSO({ ...f, id: o.id, ...(locked ? {} : { lines }) })) } catch (x) { setErr(x.message) } }
  return (
    <Modal title={o.id ? 'Edit ' + o.so_no : 'New sales order'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          <label>Customer<CustomerSelect value={f.company_id} onChange={set('company_id')} /></label>
          <label>Customer PO no.<input value={f.customer_po} onChange={set('customer_po')} /></label>
          <label>Order date<input type="date" value={f.so_date} onChange={set('so_date')} /></label>
          <label>Delivery by<input type="date" value={f.delivery_date} onChange={set('delivery_date')} /></label>
          <label>Deliver from store<select value={f.store_id || ''} onChange={set('store_id')}><option value="">Choose at delivery</option>{lk.stores.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Site / delivery address<input value={f.site_address} onChange={set('site_address')} /></label>
          {!locked && <><label>Discount %<input type="number" step="any" min="0" value={f.discount_percent} onChange={set('discount_percent')} /></label><label>GST %<input type="number" step="any" min="0" value={f.tax_percent} onChange={set('tax_percent')} /></label></>}
          <label>Notes<input value={f.notes} onChange={set('notes')} /></label>
        </div>
        {locked ? <p className="muted small">Items are locked because something is delivered or invoiced.</p> : <>
          <ItemLines items={stock.items} lines={lines} setLines={setLines} allowText />
          <p className="small">Subtotal {rs(sub)} · Discount {rs(da)} · GST {rs(tx)} · <b>Total {rs(sub - da + tx)}</b></p>
        </>}
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save order</button></div>
      </form>
    </Modal>
  )
}

function DirectInvoice({ onClose, onSaved, preset = {} }) {
  const { data: stock } = useLoad(() => api.listStock())
  const { data: S } = useLoad(() => api.salesSettings())
  const [f, set] = useForm({ company_id: preset.company_id || '', inv_date: today(), tax_percent: '', discount_percent: 0, notes: preset.notes || '' })
  const [lines, setLines] = useState(preset.lines || [{ item_id: '', description: '', qty: 1, rate: '' }])
  const [err, setErr] = useState('')
  if (!stock || !S) return <Modal title="Invoice" onClose={onClose}><Loading /></Modal>
  const tx = f.tax_percent === '' ? Number(S.tax_percent ?? 18) : Number(f.tax_percent)
  const sub = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0), da = sub * (Number(f.discount_percent) || 0) / 100
  const save = async (e) => { e.preventDefault(); setErr(''); try { onSaved(await api.createInvoice({ ...f, tax_percent: tx, lines, project_id: preset.project_id, milestone_id: preset.milestone_id })) } catch (x) { setErr(x.message) } }
  return (
    <Modal title={preset.title || 'Direct invoice (no sales order)'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          <label>Customer<CustomerSelect value={f.company_id} onChange={set('company_id')} /></label>
          <label>Invoice date<input type="date" value={f.inv_date} onChange={set('inv_date')} max={today()} /></label>
          <label>GST %<input type="number" step="any" min="0" value={f.tax_percent === '' ? S.tax_percent ?? 18 : f.tax_percent} onChange={set('tax_percent')} /></label>
          <label>Discount %<input type="number" step="any" min="0" value={f.discount_percent} onChange={set('discount_percent')} /></label>
          <label className="wide2">Notes<input value={f.notes} onChange={set('notes')} /></label>
        </div>
        <p className="muted small">Use a direct invoice for services, milestones and items already delivered. Item lines here do not move stock.</p>
        <ItemLines items={stock.items} lines={lines} setLines={setLines} allowText />
        <p className="small">Subtotal {rs(sub)} · GST {rs((sub - da) * tx / 100)} · <b>Total {rs(sub - da + (sub - da) * tx / 100)}</b></p>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Make invoice</button></div>
      </form>
    </Modal>
  )
}
export { DirectInvoice }

export function SODetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const { lvl, lk, refresh } = useApp()
  const { data: o, err } = useLoad(() => api.getSO(id), [id])
  const [modal, setModal] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!o) return <Loading />
  const run = async (fn, ok) => { setMsg(''); try { const r = await fn(); setMsg(ok); setModal(null); refresh(); return r } catch (e) { setMsg('Error: ' + e.message) } }
  const live = !['closed', 'cancelled'].includes(o.status)
  const toDeliver = o.lines.filter((l) => l.item_id && l.delivered_qty < l.qty)
  const toInvoice = o.lines.filter((l) => (l.item_id ? l.delivered_qty : l.qty) > l.invoiced_qty)
  const canInv = lvl('sales') >= 2 || lvl('accounts') >= 2 || lvl('crm') >= 3, sell = lvl('sales') >= 2 || lvl('crm') >= 2, mgr = lvl('sales') >= 3 || lvl('crm') >= 3
  return (
    <>
      <div className="crumb"><Link to="/sales">Sales</Link> / {o.so_no}</div>
      <div className="phead">
        <div><h1>{o.so_no} <Chip map={SOST} s={o.status} /></h1><p className="sub">{o.company?.name}{o.customer_po ? ' · Customer PO ' + o.customer_po : ''}{o.quotation ? ' · from ' + o.quotation.quote_no + (o.quotation.revision ? ' Rev ' + o.quotation.revision : '') : ''}</p></div>
        <div className="row">
          {live && lvl('store') >= 2 && toDeliver.length > 0 && <button className="primary" onClick={() => setModal('dc')}>Deliver (challan)</button>}
          {live && canInv && toInvoice.length > 0 && <button className="primary" onClick={() => setModal('inv')}>Make invoice</button>}
          {live && sell && <button className="secondary" onClick={() => setModal('edit')}>Edit</button>}
          {o.quotation && <Link className="btn ghost" to={'/quotations/' + o.quotation.id}>Open quotation</Link>}
          {live && mgr && o.status !== 'open' && <button className="ghost" onClick={async () => { const n = await ask('Close this order? Note (optional)'); if (n !== null) run(() => api.soAction(o.id, 'close', n), 'Order closed.') }}>Close order</button>}
          {o.status === 'closed' && mgr && <button className="ghost" onClick={() => run(() => api.soAction(o.id, 'reopen'), 'Order reopened.')}>Reopen</button>}
          {live && sell && o.status === 'open' && <button className="ghost danger" onClick={async () => { const n = await ask('Reason for cancelling'); if (n?.trim()) run(() => api.soAction(o.id, 'cancel', n), 'Order cancelled.') }}>Cancel order</button>}
        </div>
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <div className="card"><Facts rows={[['Order date', fmtDate(o.so_date)], ['Delivery by', fmtDate(o.delivery_date)], ['Store', lk.stores.find((s) => s.id === o.store_id)?.name], ['Site', o.site_address],
        ['Contact', o.contact?.full_name], ['Subtotal', rs(o.subtotal)], ['Discount', Number(o.discount_percent) ? `${Number(o.discount_percent)}% · ${rs(o.discount_amount)}` : '—'], ['GST', `${Number(o.tax_percent)}% · ${rs(o.tax_amount)}`], ['Total', rs(o.total)], ['Made by', o.author?.full_name]]} />
        {o.notes && <p className="muted small" style={{ marginBottom: 0, whiteSpace: 'pre-line' }}>{o.notes}</p>}</div>
      <div className="card scrollx"><h2>Items</h2><table className="tbl">
        <thead><tr><th>#</th><th>Item / service</th><th className="num">Ordered</th><th className="num">Rate</th><th className="num">Amount</th><th className="num">Delivered</th><th className="num">Invoiced</th></tr></thead>
        <tbody>{o.lines.map((l, k) => <tr key={l.id}><td>{k + 1}</td><td>{l.description}{l.item ? <span className="muted small"> · {l.item.item_code}</span> : <span className="muted small"> · service</span>}</td>
          <td className="num mono">{Number(l.qty)} {l.unit}</td><td className="num mono">{Number(l.rate).toLocaleString('en-US')}</td><td className="num mono">{money(l.qty * l.rate)}</td>
          <td className={'num mono' + (l.item_id && l.delivered_qty >= l.qty ? ' good' : '')}>{l.item_id ? Number(l.delivered_qty) : '—'}</td><td className={'num mono' + (l.invoiced_qty >= l.qty ? ' good' : '')}>{Number(l.invoiced_qty)}</td></tr>)}</tbody>
      </table></div>
      <div className="cols2">
        <div className="card scrollx"><h2>Delivery challans</h2><table className="tbl"><tbody>{o.dcs.map((d) => <tr key={d.id} onClick={() => nav('/dc/' + d.id)} style={{ cursor: 'pointer' }}><td className="mono">{d.dc_no}</td><td>{fmtDate(d.dc_date)}</td><td className="small">{d.move?.move_no}</td><td>{d.status === 'cancelled' ? <span className="chip gray">Cancelled</span> : <span className="chip green">Delivered</span>}</td></tr>)}
          {o.dcs.length === 0 && <tr><td className="muted">Nothing delivered yet</td></tr>}</tbody></table></div>
        <div className="card scrollx"><h2>Invoices</h2><table className="tbl"><tbody>{o.invoices.map((i) => <tr key={i.id} onClick={() => nav('/invoices/' + i.id)} style={{ cursor: 'pointer' }}><td className="mono">{i.inv_no}</td><td>{fmtDate(i.inv_date)}</td><td className="num mono">{money(i.total)}</td><td><Chip map={INVST} s={i.status} /></td></tr>)}
          {o.invoices.length === 0 && <tr><td className="muted">No invoice yet</td></tr>}</tbody></table>
          {o.advances?.length > 0 && <p className="small muted">Advance received and not yet applied: {o.advances.map((a) => `${a.receipt_no} ${rs(a.amount)}`).join(', ')}. Apply it on the invoice.</p>}</div>
      </div>
      {modal === 'edit' && <SOForm o={o} onClose={() => setModal(null)} onSaved={() => { setModal(null); setMsg('Saved.'); refresh() }} />}
      {modal === 'dc' && <QtyForm title={'Delivery challan · ' + o.so_no} lines={toDeliver.map((l) => ({ ...l, max: l.qty - l.delivered_qty }))} dc store={o.store_id} onClose={() => setModal(null)}
        onDone={async (p) => { const did = await run(() => api.createDC({ ...p, so_id: o.id }), 'Delivered. Stock is out of the store.'); if (did) nav('/dc/' + did) }} />}
      {modal === 'inv' && <QtyForm title={'Invoice · ' + o.so_no} lines={toInvoice.map((l) => ({ ...l, max: (l.item_id ? l.delivered_qty : l.qty) - l.invoiced_qty }))} onClose={() => setModal(null)}
        onDone={async (p) => { const iid = await run(() => api.createInvoice({ ...p, so_id: o.id }), 'Invoice made.'); if (iid) nav('/invoices/' + iid) }} />}
    </>
  )
}

function QtyForm({ title, lines, dc, store, onClose, onDone }) {
  const { lk } = useApp()
  const [q, setQ] = useState(Object.fromEntries(lines.map((l) => [l.id, String(l.max)])))
  const [f, set] = useForm({ store_id: store || 1, dc_date: today(), inv_date: today(), vehicle_no: '', driver: '', received_by: '', notes: '' })
  return (
    <Modal title={title} onClose={onClose} wide>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onDone({ ...f, lines: lines.map((l) => ({ line_id: l.id, qty: q[l.id] })) }) }}>
        {dc ? <div className="grid3">
          <label>From store<select value={f.store_id} onChange={set('store_id')}>{lk.stores.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Date<input type="date" value={f.dc_date} onChange={set('dc_date')} max={today()} /></label><label>Vehicle no.<input value={f.vehicle_no} onChange={set('vehicle_no')} /></label>
          <label>Driver<input value={f.driver} onChange={set('driver')} /></label><label>Received by (customer)<input value={f.received_by} onChange={set('received_by')} /></label><label>Notes<input value={f.notes} onChange={set('notes')} /></label>
        </div> : <div className="grid3"><label>Invoice date<input type="date" value={f.inv_date} onChange={set('inv_date')} max={today()} /></label><label className="wide2">Notes<input value={f.notes} onChange={set('notes')} /></label></div>}
        <table className="tbl"><thead><tr><th>Item</th><th className="num">Can {dc ? 'deliver' : 'invoice'}</th><th className="num">Now</th></tr></thead>
          <tbody>{lines.map((l) => <tr key={l.id}><td>{l.description}</td><td className="num mono">{Number(l.max)} {l.unit}</td>
            <td className="num"><input type="number" step="any" min="0" max={l.max} value={q[l.id]} onChange={(e) => setQ({ ...q, [l.id]: e.target.value })} style={{ width: 100 }} /></td></tr>)}</tbody></table>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">{dc ? 'Post delivery' : 'Make invoice'}</button></div>
      </form>
    </Modal>
  )
}

function DocHead({ title, no, S }) {
  return (
    <div className="doc-head qhead">
      <div><div className="doc-brand">ASG <span>Systems</span></div><div className="muted small">{S?.company_tagline || 'Security & Automation Solutions'} · {S?.company_web || 'asg.com.pk'}</div>
        <div className="muted small">{[S?.company_address, S?.company_phone, S?.company_email].filter(Boolean).join(' · ')}</div>
        {(S?.company_ntn || S?.company_strn) && <div className="muted small">{S.company_ntn && 'NTN ' + S.company_ntn}{S.company_strn && ' · STRN ' + S.company_strn}</div>}</div>
      <div className="doc-title"><div>{title}</div><b className="mono" style={{ fontSize: 20 }}>{no}</b></div>
    </div>
  )
}

export function DCDoc() {
  const { id } = useParams()
  const { lvl, lk, refresh } = useApp()
  const { data: d, err } = useLoad(() => api.getDC(id), [id])
  const { data: S } = useLoad(() => api.quoteSettings())
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!d) return <Loading />
  const c = d.company || {}
  return (
    <>
      <div className="crumb noprint"><Link to="/sales">Sales</Link> / <Link to={'/sales/' + d.so_id}>{d.so?.so_no}</Link> / {d.dc_no}</div>
      <div className="row noprint" style={{ marginBottom: 12 }}>
        <button className="secondary" onClick={() => window.print()}>Print / Save PDF</button>
        {lvl('store') >= 3 && d.status === 'posted' && <button className="ghost danger" onClick={async () => { const n = await ask('Reason for cancelling this challan (stock comes back)'); if (n?.trim()) { try { await api.cancelDC(d.id, n); setMsg('Challan cancelled, stock returned.'); refresh() } catch (e) { setMsg('Error: ' + e.message) } } }}>Cancel challan</button>}
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err noprint' : 'alert good noprint'}>{msg}</div>}
      <div className="doc">
        {d.status === 'cancelled' && <div className="wmark">CANCELLED</div>}
        <DocHead title="DELIVERY CHALLAN" no={d.dc_no} S={S} />
        <div className="doc-grid">
          <div className="wide2"><span>Customer</span><b>{c.name}</b><em>{[c.house_no, c.street, c.area, c.city].filter(Boolean).join(', ')}</em></div>
          <div><span>Date</span><b>{fmtDate(d.dc_date)}</b></div><div><span>Sales order</span><b>{d.so?.so_no}</b></div>
          <div><span>Customer PO</span><b>{d.so?.customer_po || '—'}</b></div><div><span>From store</span><b>{lk.stores.find((s) => s.id === d.store_id)?.name}</b></div>
          <div><span>Vehicle</span><b>{d.vehicle_no || '—'}</b></div><div><span>Driver</span><b>{d.driver || '—'}</b></div>
          {d.so?.site_address && <div className="wide"><span>Deliver to</span><b>{d.so.site_address}</b></div>}
        </div>
        <table className="tbl doc-lines"><thead><tr><th style={{ width: 34 }}>#</th><th>Description</th><th className="num">Qty</th><th>Unit</th></tr></thead>
          <tbody>{d.lines.map((l, k) => <tr key={l.id}><td>{k + 1}</td><td>{l.line?.description}</td><td className="num mono">{Number(l.qty)}</td><td>{l.line?.unit}</td></tr>)}</tbody></table>
        {d.notes && <div className="qterms"><span>Notes</span><p>{d.notes}</p></div>}
        <p className="small muted">Goods received in good condition. {d.move?.move_no && 'Store ref ' + d.move.move_no}</p>
        <div className="doc-sign"><div><span>Prepared by</span><b>{d.author?.full_name}</b></div><div><span>Store keeper</span><b /></div><div><span>Driver</span><b>{d.driver}</b></div><div><span>Received by (name, sign, stamp)</span><b>{d.received_by}</b></div></div>
      </div>
    </>
  )
}

export function InvoiceDoc() {
  const { id } = useParams()
  const { lvl, refresh } = useApp()
  const { data: i, err } = useLoad(() => api.getInvoice(id), [id])
  const { data: S } = useLoad(() => api.quoteSettings())
  const { data: SS } = useLoad(() => api.salesSettings())
  const { data: accs } = useLoad(() => (lvl('accounts') >= 2 ? api.cashAccounts() : Promise.resolve([])))
  const [modal, setModal] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!i) return <Loading />
  const c = i.company || {}
  const run = async (fn, ok) => { setMsg(''); try { await fn(); setMsg(ok); setModal(null); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  const open = ['unpaid', 'partial'].includes(i.status)
  return (
    <>
      <div className="crumb noprint"><Link to="/sales">Sales</Link>{i.so && <> / <Link to={'/sales/' + i.so.id}>{i.so.so_no}</Link></>} / {i.inv_no}</div>
      <div className="row noprint" style={{ marginBottom: 12 }}>
        <button className="secondary" onClick={() => window.print()}>Print / Save PDF</button>
        {open && lvl('accounts') >= 2 && <button className="primary" onClick={() => setModal('pay')}>Receive payment</button>}
        {open && lvl('accounts') >= 2 && i.advances?.length > 0 && <button className="secondary" onClick={() => setModal('apply')}>Apply advance ({i.advances.length})</button>}
        {i.status === 'unpaid' && (lvl('accounts') >= 3 || lvl('sales') >= 3) && <button className="ghost danger" onClick={async () => { const n = await ask('Reason for cancelling this invoice'); if (n?.trim()) run(() => api.cancelInvoice(i.id, n), 'Invoice cancelled.') }}>Cancel invoice</button>}
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err noprint' : 'alert good noprint'}>{msg}</div>}
      <div className="qwrap">
        <div className="doc quote">
          {i.status === 'cancelled' && <div className="wmark">CANCELLED</div>}
          <DocHead title={Number(i.tax_amount) > 0 ? 'SALES TAX INVOICE' : 'INVOICE'} no={i.inv_no} S={S} />
          <div className="doc-grid qgrid">
            <div className="wide2"><span>Bill to</span><b>{c.name}</b><em>{[c.house_no, c.street, c.area, c.city].filter(Boolean).join(', ')}</em>{c.ntn && <em>NTN {c.ntn}</em>}{c.strn && <em>STRN {c.strn}</em>}</div>
            <div><span>Invoice date</span><b>{fmtDate(i.inv_date)}</b></div><div><span>Due date</span><b>{fmtDate(i.due_date)}</b></div>
            {i.so && <><div><span>Our order</span><b>{i.so.so_no}</b></div><div><span>Your PO</span><b>{i.so.customer_po || '—'}</b></div></>}
          </div>
          <table className="tbl doc-lines qtable"><thead><tr><th style={{ width: 34 }}>#</th><th>Description</th><th className="num">Qty</th><th>Unit</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
            <tbody>{i.lines.map((l, k) => <tr key={l.id}><td>{k + 1}</td><td>{l.description}</td><td className="num mono">{Number(l.qty)}</td><td>{l.unit}</td><td className="num mono">{Number(l.rate).toLocaleString('en-US')}</td><td className="num mono">{Number(l.amount ?? l.qty * l.rate).toLocaleString('en-US')}</td></tr>)}</tbody></table>
          <div className="qsum">
            <div className="words"><span>Amount in words</span><b>{amountInWords(i.total)}</b></div>
            <table className="qtot"><tbody>
              <tr><td>Value excluding tax</td><td>{rs(i.subtotal)}</td></tr>
              {Number(i.discount_amount) > 0 && <tr><td>Discount {Number(i.discount_percent)}%</td><td>- {rs(i.discount_amount)}</td></tr>}
              <tr><td>Sales tax {Number(i.tax_percent)}%</td><td>{rs(i.tax_amount)}</td></tr>
              <tr className="grand"><td>Total</td><td>{rs(i.total)}</td></tr>
              {Number(i.paid) > 0 && <><tr><td>Received</td><td>- {rs(i.paid)}</td></tr><tr><td><b>Balance</b></td><td><b>{rs(i.balance)}</b></td></tr></>}
            </tbody></table>
          </div>
          {i.notes && <div className="qterms"><span>Notes</span><p>{i.notes}</p></div>}
          {SS?.invoice_terms && <div className="qterms"><span>Terms</span><p>{SS.invoice_terms}</p></div>}
          {S?.bank_details && <div className="qterms"><span>Bank details</span><p>{S.bank_details}</p></div>}
          <div className="doc-sign qsign"><div><span>Prepared by</span><b>{i.author?.full_name}</b></div><div><span>Authorised signature</span><b /></div><div><span>Customer</span><b /></div></div>
        </div>
        <div className="card noprint">
          <h2>Status</h2><p><Chip map={INVST} s={i.status} /></p>
          <h2 style={{ marginTop: 14 }}>Payments</h2>
          {i.receipts.length ? <table className="tbl"><tbody>{i.receipts.map((r) => <tr key={r.id} className={r.status === 'cancelled' ? 'off' : ''}><td className="mono small">{r.receipt_no}</td><td className="small">{fmtDate(r.receipt_date)}</td><td className="num mono">{money(r.amount)}</td></tr>)}</tbody></table> : <p className="muted small">No payment yet</p>}
        </div>
      </div>
      {modal === 'pay' && <PayIn i={i} accs={accs || []} onClose={() => setModal(null)} onDone={(p) => run(() => api.receiveInvoicePayment({ ...p, invoice_id: i.id }), 'Payment received and posted to the cash book.')} />}
      {modal === 'apply' && <Modal title="Apply an advance to this invoice" onClose={() => setModal(null)}>
        <table className="tbl"><tbody>{i.advances.map((a) => <tr key={a.id}><td className="mono">{a.receipt_no}</td><td>{fmtDate(a.receipt_date)}</td><td className="num mono">{rs(a.amount)}</td>
          <td><button className="primary small" onClick={() => run(() => api.applyReceipt(a.id, i.id), 'Advance applied to the invoice.')}>Apply</button></td></tr>)}</tbody></table>
      </Modal>}
    </>
  )
}

function PayIn({ i, accs, onClose, onDone }) {
  const [p, set] = useForm({ account_id: '', amount: i.balance, mode: 'bank_transfer', instrument_no: '', receipt_date: today() })
  return (
    <Modal title={'Receive payment · ' + i.inv_no} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onDone(p) }}>
        <div className="grid3">
          <label>Amount (balance {money(i.balance)})<input type="number" step="any" min="0" max={i.balance} value={p.amount} onChange={set('amount')} required /></label>
          <label>Mode<select value={p.mode} onChange={set('mode')}><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="bank_transfer">Bank transfer</option><option value="online">Online</option></select></label>
          <label>Into account<select value={p.account_id} onChange={set('account_id')} required><option value="">Choose</option>{accs.filter((a) => a.active && (p.mode === 'cash' || a.kind === 'bank')).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          <label>Cheque / transaction no.<input value={p.instrument_no} onChange={set('instrument_no')} /></label>
          <label>Date<input type="date" value={p.receipt_date} onChange={set('receipt_date')} max={today()} /></label>
        </div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Receive</button></div>
      </form>
    </Modal>
  )
}
