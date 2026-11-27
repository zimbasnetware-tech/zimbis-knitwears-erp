import { useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import { Chip, Tabs, Kpi, Facts, ItemLines, useForm, downloadCsv } from '../components/kit'
import { rs, money, fmtDate, fmtDT, today } from '../lib/util'
import { IMP_HEADS, impHead } from '../api/demoErp'

export const IMPST = { pi: ['PI received', 'amber'], payment: ['LC / TT done', 'blue'], shipped: ['Shipped', 'blue'], arrived: ['At port', 'amber'], cleared: ['Cleared', 'blue'],
  received: ['In store', 'green'], closed: ['Closed', 'gray'], cancelled: ['Cancelled', 'gray'] }
const STEPS = ['pi', 'payment', 'shipped', 'arrived', 'cleared', 'received', 'closed']
const fc = (v, cur) => (cur || '') + ' ' + Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })

export default function Import() {
  const { lvl, refresh } = useApp()
  const nav = useNavigate()
  const { data, err } = useLoad(() => api.listImports())
  const { data: al } = useLoad(() => api.importAlerts())
  const [form, setForm] = useState(null)
  const [st, setSt] = useState('open')
  const [q, setQ] = useState('')
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const open = data.filter((f) => !['closed', 'cancelled'].includes(f.status))
  const transit = data.filter((f) => f.status === 'shipped'), port = data.filter((f) => f.status === 'arrived')
  const unpaid = open.reduce((a, f) => a + Number(f.unpaid || 0), 0)
  const ql = q.toLowerCase()
  const rows = data.filter((f) => (st === 'open' ? !['closed', 'cancelled'].includes(f.status) : !st || f.status === st) &&
    (!ql || [f.imp_no, f.supplier?.name, f.pi_no, f.bl_no, f.lc_no, f.gd_no].some((x) => x && x.toLowerCase().includes(ql))))
  const sendAlerts = async () => { try { const n = await api.notifyImportAlerts(); setMsg(n ? `${n} alert(s) sent to the import team.` : 'All alerts were already sent today.'); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  return (
    <>
      <div className="phead">
        <div><h1>Import</h1><p className="sub">PI, LC / TT, shipment, port, customs clearing and landed cost</p></div>
        <div className="row">
          {lvl('import') >= 1 && <button className="secondary" onClick={() => nav('/import-setup')}>HS codes and agents</button>}
          {lvl('import') >= 2 && <button className="primary" onClick={() => setForm({})}>New import</button>}
        </div>
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <div className="kpis">
        <Kpi label="Open files" value={open.length} sub="not closed yet" onClick={() => setSt('open')} />
        <Kpi label="On the sea / air" value={transit.length} sub={transit.length ? 'next ETA ' + fmtDate(transit.map((f) => f.eta).sort()[0]) : 'none'} onClick={() => setSt('shipped')} />
        <Kpi label="At port" value={port.length} sub="clear before free days end" tone={port.length ? 'warn' : ''} onClick={() => setSt('arrived')} />
        <Kpi label="Costs unpaid" value={money(unpaid)} sub="duty, freight, charges" tone={unpaid ? 'bad' : ''} />
      </div>
      {al?.length > 0 && (
        <div className="card scrollx">
          <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Alerts</h2>{lvl('import') >= 2 && <button className="ghost small" onClick={sendAlerts}>Send alerts to the team</button>}</div>
          <table className="tbl"><tbody>
            {al.map((a, i) => (
              <tr key={i} onClick={() => nav('/import/' + a.import_id)} style={{ cursor: 'pointer' }}>
                <td className="mono nowrap">{a.imp_no}</td><td>{a.title}</td><td className="nowrap">{fmtDate(a.due)}</td>
                <td className={'nowrap ' + (['lc_expiry', 'eta', 'free_days'].includes(a.kind) ? (a.days <= 2 ? 'bad' : '') : a.days > 3 ? 'bad' : '')}>
                  {['lc_expiry', 'eta', 'free_days'].includes(a.kind) ? (a.days < 0 ? `${-a.days} day(s) over` : `${a.days} day(s) left`) : `${a.days} day(s) ago`}</td>
              </tr>))}
          </tbody></table>
        </div>
      )}
      <div className="filters">
        <input className="search" placeholder="Search file, supplier, PI, B/L, LC or GD number" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={st} onChange={(e) => setSt(e.target.value)}><option value="open">Not closed</option>{Object.entries(IMPST).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}<option value="">All</option></select>
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>File</th><th>Supplier</th><th>PI</th><th className="num">Invoice value</th><th>Payment</th><th>ETA / arrival</th><th className="num">Costs (Rs)</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((f) => (
              <tr key={f.id} onClick={() => nav('/import/' + f.id)}>
                <td className="mono"><b>{f.imp_no}</b></td>
                <td>{f.supplier?.name}<div className="muted small">{f.lines_count} item line(s)</div></td>
                <td>{f.pi_no || '—'}<div className="muted small">{fmtDate(f.pi_date)}</div></td>
                <td className="num mono">{fc(f.fc_total, f.currency)}<div className="muted small">@ {Number(f.fx_rate)}</div></td>
                <td>{f.pay_mode === 'lc' ? 'LC ' + (f.lc_no || '') : f.pay_mode.toUpperCase()}{f.lc_expiry && <div className="muted small">expiry {fmtDate(f.lc_expiry)}</div>}</td>
                <td className="nowrap">{f.arrival_date ? 'Arrived ' + fmtDate(f.arrival_date) : f.eta ? 'ETA ' + fmtDate(f.eta) : '—'}</td>
                <td className="num mono">{money(f.cost_total)}{Number(f.unpaid) > 0 && <div className="bad small">unpaid {money(f.unpaid)}</div>}</td>
                <td><Chip map={IMPST} s={f.status} /></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan="8" className="muted pad">No import files</td></tr>}
          </tbody>
        </table>
      </div>
      {form && <ImportForm f={form} onClose={() => setForm(null)} onSaved={(id) => { setForm(null); refresh(); nav('/import/' + id) }} />}
    </>
  )
}

function ImportForm({ f: f0, onClose, onSaved }) {
  const { lk } = useApp()
  const { data: sups } = useLoad(() => api.listSuppliers())
  const { data: stock } = useLoad(() => api.listStock())
  const { data: L } = useLoad(() => api.importLookups())
  const { data: pos } = useLoad(() => api.listPOs())
  const [f, set] = useForm({ supplier_id: '', po_id: '', currency: 'USD', fx_rate: '', incoterm: 'FOB', pi_no: '', pi_date: today(), ready_date: '', ship_mode: 'sea', store_id: 1, agent_id: '', notes: '',
    ...Object.fromEntries(Object.entries(f0).filter(([k]) => !['lines', 'costs', 'log', 'receipts', 'supplier', 'agent'].includes(k)).map(([k, v]) => [k, v ?? ''])) })
  const [lines, setLines] = useState(f0.lines ? f0.lines.map((l) => ({ item_id: l.item_id, qty: l.qty, rate: l.fc_rate, hs_code_id: l.hs_code_id || '' })) : [{ item_id: '', qty: 1, rate: '', hs_code_id: '' }])
  const [err, setErr] = useState('')
  const locked = f0.id && !['pi', 'payment'].includes(f0.status)
  if (!sups || !stock || !L || !pos) return <Modal title="Import file" onClose={onClose}><Loading /></Modal>
  const supPOs = pos.filter((p) => p.supplier_id === f.supplier_id && ['approved', 'sent', 'partial'].includes(p.status))
  const tot = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0)
  const save = async (e) => {
    e.preventDefault(); setErr('')
    try {
      const p = { ...f, id: f0.id }
      if (!locked && !(f.po_id && !f0.id && lines.every((l) => !l.item_id))) p.lines = lines.filter((l) => l.item_id).map((l) => ({ item_id: l.item_id, qty: l.qty, fc_rate: l.rate, hs_code_id: l.hs_code_id }))
      onSaved(await api.saveImport(p))
    } catch (x) { setErr(x.message) }
  }
  return (
    <Modal title={f0.id ? 'Edit ' + f0.imp_no : 'New import file'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          <label>Supplier<select value={f.supplier_id} onChange={set('supplier_id')} required><option value="">Choose</option>
            {[...sups].sort((a, b) => (a.kind === 'foreign' ? 0 : 1) - (b.kind === 'foreign' ? 0 : 1)).filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}{s.kind === 'foreign' ? ' (foreign)' : ''}</option>)}</select></label>
          <label>Against PO (optional)<select value={f.po_id || ''} onChange={set('po_id')}><option value="">No PO</option>{supPOs.map((p) => <option key={p.id} value={p.id}>{p.po_no}</option>)}</select></label>
          <label>PI number<input value={f.pi_no} onChange={set('pi_no')} /></label>
          <label>PI date<input type="date" value={f.pi_date} onChange={set('pi_date')} /></label>
          <label>Currency<select value={f.currency} onChange={set('currency')}>{['USD', 'EUR', 'GBP', 'CNY', 'AED', 'JPY', 'TRY'].map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Exchange rate (Rs per 1 {f.currency})<input type="number" step="any" min="0" value={f.fx_rate} onChange={set('fx_rate')} required /></label>
          <label>Incoterm<select value={f.incoterm} onChange={set('incoterm')}>{['FOB', 'CIF', 'CFR', 'EXW', 'FCA', 'DAP'].map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Supplier ready date<input type="date" value={f.ready_date} onChange={set('ready_date')} /></label>
          <label>Shipment by<select value={f.ship_mode} onChange={set('ship_mode')}><option value="sea">Sea</option><option value="air">Air</option><option value="road">Road</option><option value="courier">Courier</option></select></label>
          <label>Receive in store<select value={f.store_id} onChange={set('store_id')}>{lk.stores.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Clearing agent<select value={f.agent_id || ''} onChange={set('agent_id')}><option value="">Later</option>{L.agents.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          <label>Notes<input value={f.notes} onChange={set('notes')} /></label>
        </div>
        {locked ? <p className="muted small">Items are locked after shipment.</p> : <>
          <h2 style={{ marginTop: 8 }}>Items ({f.currency} rates){f.po_id && !f0.id && <span className="muted small" style={{ textTransform: 'none', marginLeft: 8 }}>leave empty to copy the PO lines</span>}</h2>
          <ItemLines items={stock.items} lines={lines} setLines={setLines} rateLabel={'Rate ' + f.currency}
            extra={[{ k: 'hs_code_id', label: 'HS code', render: (l, s) => <select value={l.hs_code_id || ''} onChange={(e) => s(e.target.value)}><option value="">From item</option>{L.hs.map((h) => <option key={h.id} value={h.id}>{h.code}</option>)}</select> }]} />
          <p className="muted small">Invoice value {fc(tot, f.currency)} = {rs(tot * (Number(f.fx_rate) || 0))}</p>
        </>}
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save</button></div>
      </form>
    </Modal>
  )
}

export function ImportDetail() {
  const { id } = useParams()
  const { lvl, lk, refresh } = useApp()
  const { data: f, err } = useLoad(() => api.getImport(id), [id])
  const { data: L } = useLoad(() => api.importLookups())
  const { data: land } = useLoad(() => api.importLanded(id), [id])
  const { data: duty } = useLoad(() => api.importDuty(id), [id])
  const { data: accs } = useLoad(() => (lvl('accounts') >= 2 ? api.cashAccounts() : Promise.resolve([])))
  const [tab, setTab] = useState('Items')
  const [modal, setModal] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!f || !L) return <Loading />
  const off = lvl('import') >= 2
  const run = async (fn, ok) => { setMsg(''); try { await fn(); setMsg(ok); setModal(null); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  const cur = STEPS.indexOf(f.status)
  const nextStep = { pi: ['payment', 'Set payment (LC / TT)'], payment: ['ship', 'Enter shipment'], shipped: ['arrive', 'Arrived at port'], arrived: ['clear', 'Customs cleared'] }[f.status]
  const freeLeft = f.status === 'arrived' && f.arrival_date ? Math.round((new Date(f.arrival_date).getTime() + (f.free_days || 0) * 86400000 - new Date(today()).getTime()) / 86400000) : null
  const costs = f.costs.filter((c) => c.status !== 'cancelled')
  const sum = (fn) => costs.filter(fn).reduce((a, c) => a + Number(c.amount), 0)
  const invPkr = Number(f.fc_total) * Number(f.fx_rate)
  return (
    <>
      <div className="crumb"><Link to="/import">Import</Link> / {f.imp_no}</div>
      <div className="phead">
        <div><h1>{f.imp_no} <Chip map={IMPST} s={f.status} /></h1><p className="sub">{f.supplier?.name} · PI {f.pi_no || '—'} · {fc(f.fc_total, f.currency)} @ {Number(f.fx_rate)} = {rs(invPkr)}</p></div>
        <div className="row">
          {off && nextStep && <button className="primary" onClick={() => setModal(nextStep[0])}>{nextStep[1]}</button>}
          {lvl('store') >= 2 && ['cleared', 'received'].includes(f.status) && f.lines.some((l) => l.received_qty < l.qty) && <button className="primary" onClick={() => setModal('receive')}>Receive into store</button>}
          {(off || lvl('accounts') >= 2) && !['closed', 'cancelled'].includes(f.status) && <button className="secondary" onClick={() => setModal('cost')}>Add cost / payment</button>}
          {off && !['received', 'closed', 'cancelled'].includes(f.status) && <button className="secondary" onClick={() => setModal('edit')}>Edit</button>}
          {off && <button className="ghost" onClick={async () => { const n = await ask('Note for this file'); if (n?.trim()) run(() => api.importAction(f.id, 'note', { note: n }), 'Note added.') }}>Add note</button>}
          {lvl('import') >= 3 && ['received', 'cleared'].includes(f.status) && f.lines.every((l) => l.received_qty >= l.qty) && <button className="secondary" onClick={() => run(() => api.importAction(f.id, 'close', {}), 'File closed.')}>Close file</button>}
          {lvl('import') >= 3 && !['received', 'closed', 'cancelled'].includes(f.status) && <button className="ghost danger" onClick={async () => { const n = await ask('Reason for cancelling'); if (n?.trim()) run(() => api.importAction(f.id, 'cancel', { note: n }), 'File cancelled.') }}>Cancel file</button>}
        </div>
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      {f.status !== 'cancelled' && <div className="stepper">{STEPS.map((s, i) => <button key={s} className={(i === cur ? 'cur ' : '') + (i < cur ? 'done' : '')}>{IMPST[s][0]}</button>)}</div>}
      {freeLeft !== null && <div className={freeLeft <= 2 ? 'err' : 'alert'}>Port free days: {freeLeft < 0 ? `${-freeLeft} day(s) over, demurrage is running` : `${freeLeft} day(s) left`}. Clear the goods quickly.</div>}
      <div className="card">
        <Facts rows={[
          ['Payment', f.pay_mode === 'lc' ? `LC ${f.lc_no || ''}${f.lc_bank ? ' · ' + f.lc_bank : ''}` : f.pay_mode.toUpperCase() + (f.tt_date ? ' · ' + fmtDate(f.tt_date) : '')],
          f.lc_expiry && ['LC expiry', fmtDate(f.lc_expiry)], ['Incoterm', f.incoterm], ['Ready date', fmtDate(f.ready_date)],
          ['Shipment', [f.ship_mode, f.vessel].filter(Boolean).join(' · ')], ['B/L or AWB', f.bl_no], f.container_no && ['Container', f.container_no], ['ETD / ETA', `${fmtDate(f.etd)} / ${fmtDate(f.eta)}`],
          ['Arrived', fmtDate(f.arrival_date)], ['Free days', f.free_days], ['Clearing agent', f.agent?.name], ['GD', f.gd_no ? `${f.gd_no} · ${fmtDate(f.gd_date)}` : null],
          ['Store', lk.stores.find((s) => s.id === f.store_id)?.name], ['Created by', f.author?.full_name],
        ]} />
        {f.notes && <p className="muted small" style={{ marginBottom: 0 }}>{f.notes}</p>}
      </div>
      <div className="kpis">
        <Kpi label="Invoice (Rs)" value={money(invPkr)} sub={fc(f.fc_total, f.currency)} />
        <Kpi label="Paid to supplier" value={money(sum((c) => c.head === 'supplier_payment' && c.status === 'paid'))} sub={money(Math.max(invPkr - sum((c) => c.head === 'supplier_payment'), 0)) + ' still to pay'} />
        <Kpi label="Other costs in landed" value={money(sum((c) => !c.claimable && c.head !== 'supplier_payment'))} sub="duty, freight, charges" />
        <Kpi label="Unpaid" value={money(sum((c) => c.status === 'unpaid'))} tone={sum((c) => c.status === 'unpaid') ? 'bad' : ''} sub="waiting for the cashier" />
      </div>
      <Tabs list={['Items', 'Costs', 'Landed cost', 'Duty estimate', 'History']} on={tab} set={setTab} />
      {tab === 'Items' && <div className="card scrollx"><table className="tbl">
        <thead><tr><th>#</th><th>Item</th><th>HS code</th><th className="num">Qty</th><th className="num">Rate {f.currency}</th><th className="num">Value {f.currency}</th><th className="num">Received</th><th className="num">Landed / unit</th></tr></thead>
        <tbody>{f.lines.map((l, k) => <tr key={l.id}><td>{k + 1}</td><td>{l.item?.name}<span className="muted small"> · {l.item?.item_code}</span></td><td className="mono">{l.hs?.code || '—'}</td>
          <td className="num mono">{Number(l.qty)} {l.item?.unit}</td><td className="num mono">{Number(l.fc_rate).toLocaleString('en-US')}</td><td className="num mono">{(l.qty * l.fc_rate).toLocaleString('en-US', { maximumFractionDigits: 2 })}</td>
          <td className={'num mono' + (l.received_qty >= l.qty ? ' good' : '')}>{Number(l.received_qty)}</td><td className="num mono">{l.landed_rate ? rs(l.landed_rate) : '—'}</td></tr>)}</tbody>
      </table>{f.receipts.length > 0 && <p className="small muted">Received: {f.receipts.map((r) => r.move?.move_no).join(', ')}</p>}</div>}
      {tab === 'Costs' && <div className="card scrollx"><table className="tbl">
        <thead><tr><th>Head</th><th>Paid to / ref</th><th>Date</th><th className="num">Amount</th><th>In landed cost</th><th>Status</th><th /></tr></thead>
        <tbody>{f.costs.map((c) => <tr key={c.id} className={c.status === 'cancelled' ? 'off' : ''}>
          <td>{impHead(c.head)}{c.fc_amount && <div className="muted small">{fc(c.fc_amount, f.currency)}</div>}</td><td>{c.paid_to || '—'}{c.ref_no && <div className="muted small">{c.ref_no}</div>}</td>
          <td className="nowrap">{fmtDate(c.cost_date)}</td><td className="num mono">{rs(c.amount)}</td>
          <td>{c.head === 'supplier_payment' ? 'Invoice value' : c.claimable ? 'No — claimable tax' : 'Yes'}</td>
          <td>{c.status === 'paid' ? <span className="chip green">Paid · {c.account?.name}</span> : c.status === 'unpaid' ? <span className="chip amber">Unpaid</span> : <span className="chip gray">Cancelled</span>}</td>
          <td className="nowrap">{c.status === 'unpaid' && lvl('accounts') >= 2 && <button className="primary small" onClick={() => setModal({ pay: c })}>Pay</button>}
            {c.status !== 'cancelled' && (c.status === 'unpaid' ? off || lvl('accounts') >= 2 : lvl('accounts') >= 3) && <button className="ghost small" onClick={async () => { const n = await ask('Reason for cancelling this cost'); if (n?.trim()) run(() => api.cancelImportCost(c.id, n), 'Cost cancelled.') }}>Cancel</button>}</td>
        </tr>)}{f.costs.length === 0 && <tr><td colSpan="7" className="muted pad">No costs yet</td></tr>}</tbody>
      </table></div>}
      {tab === 'Landed cost' && <div className="card scrollx">
        <p className="small muted">Landed cost = invoice × rate + freight + insurance + duty and non-claimable taxes + LC / bank + port / agent + transport, shared by invoice value. Claimable sales tax and income tax are kept out.</p>
        <table className="tbl"><thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Invoice Rs</th><th className="num">Share of costs</th><th className="num">Landed total</th><th className="num">Landed / unit</th></tr></thead>
          <tbody>{(land || []).map((l) => <tr key={l.line_id}><td>{l.item}</td><td className="num mono">{Number(l.qty)}</td><td className="num mono">{money(l.value_pkr)}</td><td className="num mono">{money(l.cost_share)}</td><td className="num mono">{money(l.landed_total)}</td><td className="num mono"><b>{rs(l.landed_rate)}</b></td></tr>)}</tbody>
          <tfoot><tr><td>Total</td><td /><td className="num mono">{money((land || []).reduce((a, l) => a + Number(l.value_pkr), 0))}</td><td className="num mono">{money((land || []).reduce((a, l) => a + Number(l.cost_share), 0))}</td><td className="num mono">{money((land || []).reduce((a, l) => a + Number(l.landed_total), 0))}</td><td /></tr></tfoot>
        </table>
        <button className="ghost small" onClick={() => downloadCsv(f.imp_no + '-landed-cost', (land || []).map((l) => ({ item: l.item, qty: l.qty, invoice_pkr: l.value_pkr, cost_share: l.cost_share, landed_total: l.landed_total, landed_rate: l.landed_rate })))}>Download CSV</button>
      </div>}
      {tab === 'Duty estimate' && <div className="card scrollx">
        <p className="small muted">Estimate from the HS code register (assessable value = invoice + freight + insurance + {L.settings.landing_charge_percent ?? 1}% landing charge). Final duty is what customs assesses on the GD.</p>
        <table className="tbl"><thead><tr><th>Item</th><th>HS</th><th className="num">Assessable</th><th className="num">CD</th><th className="num">ACD</th><th className="num">RD</th><th className="num">Sales tax</th><th className="num">Income tax</th></tr></thead>
          <tbody>{(duty || []).map((d) => <tr key={d.line_id}><td>{d.item}</td><td className="mono">{d.hs_code || '—'}</td>{['assessable', 'cd', 'acd', 'rd', 'sales_tax', 'income_tax'].map((k) => <td key={k} className="num mono">{money(d[k])}</td>)}</tr>)}</tbody>
          <tfoot><tr><td colSpan="2">Total</td>{['assessable', 'cd', 'acd', 'rd', 'sales_tax', 'income_tax'].map((k) => <td key={k} className="num mono">{money((duty || []).reduce((a, d) => a + Number(d[k]), 0))}</td>)}</tr></tfoot>
        </table>
      </div>}
      {tab === 'History' && <div className="card"><table className="tbl"><tbody>{f.log.map((g) => <tr key={g.id}><td className="nowrap small">{fmtDT(g.at)}</td><td><b>{g.action.replace('_', ' ')}</b> {g.note}</td><td className="small muted">{g.who?.full_name}</td></tr>)}</tbody></table></div>}

      {modal === 'edit' && <ImportForm f={f} onClose={() => setModal(null)} onSaved={() => { setModal(null); setMsg('Saved.'); refresh() }} />}
      {['payment', 'ship', 'arrive', 'clear'].includes(modal) && <StepForm step={modal} f={f} L={L} onClose={() => setModal(null)} onDone={(p) => run(() => api.importAction(f.id, modal, p), 'Updated: ' + nextStep[1] + '.')} />}
      {modal === 'cost' && <CostForm f={f} accs={accs || []} canPay={lvl('accounts') >= 2} duty={duty} onClose={() => setModal(null)} onDone={(p) => run(() => api.addImportCost({ ...p, import_id: f.id }), 'Cost added.')} />}
      {modal?.pay && <PayForm c={modal.pay} accs={accs || []} onClose={() => setModal(null)} onDone={(acc, d, ins) => run(() => api.payImportCost(modal.pay.id, acc, d, ins), 'Paid and posted to the cash book.')} />}
      {modal === 'receive' && <ReceiveForm f={f} land={land || []} onClose={() => setModal(null)} onDone={(lines) => run(() => api.receiveImport(f.id, lines), 'Goods received into the store at landed cost.')} />}
    </>
  )
}

function StepForm({ step, f, L, onClose, onDone }) {
  const { lk } = useApp()
  const [p, set] = useForm({ pay_mode: f.pay_mode || 'tt', lc_no: f.lc_no || '', lc_bank: f.lc_bank || '', lc_open_date: f.lc_open_date || today(), lc_expiry: f.lc_expiry || '', tt_date: f.tt_date || today(), fx_rate: f.fx_rate,
    bl_no: '', vessel: '', container_no: '', etd: today(), eta: '', ship_mode: f.ship_mode, arrival_date: today(), free_days: L.settings.default_free_days ?? 7, agent_id: f.agent_id || '',
    gd_no: '', gd_date: today(), store_id: f.store_id || 1 })
  const T = { payment: 'Payment terms', ship: 'Shipment details', arrive: 'Arrival at port', clear: 'Customs clearing' }
  return (
    <Modal title={T[step] + ' · ' + f.imp_no} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onDone(p) }}>
        {step === 'payment' && <div className="grid3">
          <label>Mode<select value={p.pay_mode} onChange={set('pay_mode')}><option value="lc">LC (letter of credit)</option><option value="tt">TT (advance transfer)</option><option value="open">Open account</option></select></label>
          {p.pay_mode === 'lc' ? <>
            <label>LC number<input value={p.lc_no} onChange={set('lc_no')} required /></label><label>Bank<input value={p.lc_bank} onChange={set('lc_bank')} /></label>
            <label>LC opened<input type="date" value={p.lc_open_date} onChange={set('lc_open_date')} /></label><label>LC expiry<input type="date" value={p.lc_expiry} onChange={set('lc_expiry')} required /></label>
          </> : <label>TT / payment date<input type="date" value={p.tt_date} onChange={set('tt_date')} /></label>}
          <label>Exchange rate<input type="number" step="any" value={p.fx_rate} onChange={set('fx_rate')} /></label>
        </div>}
        {step === 'ship' && <div className="grid3">
          <label>B/L or AWB number<input value={p.bl_no} onChange={set('bl_no')} required /></label><label>Vessel / flight<input value={p.vessel} onChange={set('vessel')} /></label>
          <label>Container no.<input value={p.container_no} onChange={set('container_no')} /></label><label>ETD (sailed)<input type="date" value={p.etd} onChange={set('etd')} /></label>
          <label>ETA (expected)<input type="date" value={p.eta} onChange={set('eta')} required /></label>
          <label>By<select value={p.ship_mode} onChange={set('ship_mode')}><option value="sea">Sea</option><option value="air">Air</option><option value="road">Road</option><option value="courier">Courier</option></select></label>
        </div>}
        {step === 'arrive' && <div className="grid3">
          <label>Arrival date<input type="date" value={p.arrival_date} onChange={set('arrival_date')} /></label><label>Port free days<input type="number" min="0" value={p.free_days} onChange={set('free_days')} /></label>
          <label>Clearing agent<select value={p.agent_id} onChange={set('agent_id')}><option value="">Choose</option>{L.agents.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        </div>}
        {step === 'clear' && <div className="grid3">
          <label>GD number<input value={p.gd_no} onChange={set('gd_no')} required /></label><label>GD date<input type="date" value={p.gd_date} onChange={set('gd_date')} /></label>
          <label>Receive in store<select value={p.store_id} onChange={set('store_id')}>{lk.stores.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        </div>}
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save</button></div>
      </form>
    </Modal>
  )
}

function CostForm({ f, accs, canPay, duty, onClose, onDone }) {
  const [p, set, setP] = useForm({ head: 'freight', amount: '', fc_amount: '', paid_to: '', ref_no: '', cost_date: today(), account_id: '', instrument_no: '', claimable: false })
  const dsum = (k) => (duty || []).reduce((a, d) => a + Number(d[k]), 0)
  const est = { customs_duty: dsum('cd'), acd: dsum('acd'), rd: dsum('rd'), sales_tax: dsum('sales_tax'), income_tax: dsum('income_tax') }[p.head]
  return (
    <Modal title={'Add cost · ' + f.imp_no} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onDone(p) }}>
        <div className="grid3">
          <label>Head<select value={p.head} onChange={(e) => setP({ ...p, head: e.target.value, claimable: ['sales_tax', 'income_tax'].includes(e.target.value) })}>{IMP_HEADS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Amount (Rs)<input type="number" step="any" min="0" value={p.amount} onChange={set('amount')} required />{est > 0 && <em className="small muted">estimate {rs(est)}</em>}</label>
          {p.head === 'supplier_payment' && <label>Amount in {f.currency}<input type="number" step="any" value={p.fc_amount} onChange={(e) => setP({ ...p, fc_amount: e.target.value, amount: e.target.value ? String(Math.round(e.target.value * f.fx_rate)) : p.amount })} /></label>}
          <label>Paid to<input value={p.paid_to} onChange={set('paid_to')} placeholder="e.g. shipping line, bank" /></label>
          <label>Reference (PSID, invoice)<input value={p.ref_no} onChange={set('ref_no')} /></label>
          <label>Date<input type="date" value={p.cost_date} onChange={set('cost_date')} max={today()} /></label>
        </div>
        <label className="chk"><input type="checkbox" checked={p.claimable} onChange={set('claimable')} /> Claimable tax (not part of landed cost)</label>
        {canPay ? <div className="grid3">
          <label>Pay now from<select value={p.account_id} onChange={set('account_id')}><option value="">Not paid yet</option>{accs.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.name} · {money(a.balance)}</option>)}</select></label>
          {p.account_id && <label>Cheque / transaction no.<input value={p.instrument_no} onChange={set('instrument_no')} /></label>}
        </div> : <p className="muted small">Accounts will see this as unpaid and pay it from the cash book.</p>}
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save cost</button></div>
      </form>
    </Modal>
  )
}

function PayForm({ c, accs, onClose, onDone }) {
  const [p, set] = useForm({ acc: '', d: today(), ins: '' })
  return (
    <Modal title={'Pay ' + impHead(c.head) + ' · ' + rs(c.amount)} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onDone(p.acc, p.d, p.ins) }}>
        <label>From account<select value={p.acc} onChange={set('acc')} required><option value="">Choose</option>{accs.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.name} · {money(a.balance)}</option>)}</select></label>
        <div className="grid3"><label>Date<input type="date" value={p.d} onChange={set('d')} max={today()} /></label><label>Cheque / transaction no.<input value={p.ins} onChange={set('ins')} /></label></div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Pay and post</button></div>
      </form>
    </Modal>
  )
}

function ReceiveForm({ f, land, onClose, onDone }) {
  const [q, setQ] = useState(Object.fromEntries(f.lines.map((l) => [l.id, String(l.qty - l.received_qty)])))
  return (
    <Modal title={'Receive into store · ' + f.imp_no} onClose={onClose} wide>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onDone(f.lines.map((l) => ({ line_id: l.id, qty: q[l.id] }))) }}>
        <table className="tbl"><thead><tr><th>Item</th><th className="num">Imported</th><th className="num">Already in</th><th className="num">Receive now</th><th className="num">Landed / unit</th></tr></thead>
          <tbody>{f.lines.map((l) => <tr key={l.id}><td>{l.item?.name}</td><td className="num mono">{Number(l.qty)}</td><td className="num mono">{Number(l.received_qty)}</td>
            <td className="num"><input type="number" step="any" min="0" max={l.qty - l.received_qty} value={q[l.id]} onChange={(e) => setQ({ ...q, [l.id]: e.target.value })} style={{ width: 90 }} /></td>
            <td className="num mono">{rs(land.find((x) => x.line_id === l.id)?.landed_rate)}</td></tr>)}</tbody></table>
        <p className="muted small">A GRN is posted in Store at the landed cost. Count the goods before saving.</p>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Receive</button></div>
      </form>
    </Modal>
  )
}

export function ImportSetup() {
  const { lvl, refresh } = useApp()
  const { data: L, err } = useLoad(() => api.importLookups())
  const [tab, setTab] = useState('HS codes')
  const [edit, setEdit] = useState(null)
  const [msg, setMsg] = useState('')
  const [S, setS] = useState(null)
  if (err) return <Err msg={err} />
  if (!L) return <Loading />
  const s = S || L.settings
  const ed = lvl('import') >= 2
  const save = async (fn, ok) => { setMsg(''); try { await fn(); setEdit(null); setMsg(ok); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  return (
    <>
      <div className="crumb"><Link to="/import">Import</Link> / Setup</div>
      <div className="phead"><div><h1>Import setup</h1><p className="sub">HS code duty rates, clearing agents and alert rules</p></div>
        {ed && tab !== 'Alert rules' && <button className="primary" onClick={() => setEdit(tab === 'HS codes' ? { kind: 'hs' } : { kind: 'agent' })}>{tab === 'HS codes' ? 'Add HS code' : 'Add agent'}</button>}</div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <Tabs list={['HS codes', 'Clearing agents', 'Alert rules']} on={tab} set={setTab} />
      {tab === 'HS codes' && <div className="card scrollx"><table className="tbl"><thead><tr><th>HS code</th><th>Description</th><th className="num">CD %</th><th className="num">ACD %</th><th className="num">RD %</th><th className="num">Sales tax %</th><th className="num">Income tax %</th><th>Note</th></tr></thead>
        <tbody>{L.hs.map((h) => <tr key={h.id} className={h.active ? '' : 'off'} onClick={() => ed && setEdit({ kind: 'hs', ...h })} style={{ cursor: ed ? 'pointer' : 'default' }}><td className="mono">{h.code}</td><td>{h.description}</td>
          {['cd', 'acd', 'rd', 'st', 'wht'].map((k) => <td key={k} className="num mono">{Number(h[k])}</td>)}<td className="small muted">{h.note}</td></tr>)}</tbody></table></div>}
      {tab === 'Clearing agents' && <div className="card scrollx"><table className="tbl"><thead><tr><th>Agent</th><th>License</th><th>Contact</th><th className="num">Per GD</th><th className="num">Per container</th><th>Notes</th></tr></thead>
        <tbody>{L.agents.map((a) => <tr key={a.id} className={a.active ? '' : 'off'} onClick={() => ed && setEdit({ kind: 'agent', ...a })} style={{ cursor: ed ? 'pointer' : 'default' }}><td><b>{a.name}</b></td><td>{a.license_no}</td><td>{a.contact_person}<div className="small muted">{a.phone}</div></td>
          <td className="num mono">{a.rate_per_gd ? money(a.rate_per_gd) : '—'}</td><td className="num mono">{a.rate_per_container ? money(a.rate_per_container) : '—'}</td><td className="small muted">{a.notes}</td></tr>)}</tbody></table></div>}
      {tab === 'Alert rules' && <div className="card"><div className="form"><div className="grid3">
        {[['lc_alert_days', 'LC expiry alert (days before)'], ['eta_alert_days', 'ETA alert (days before)'], ['default_free_days', 'Default port free days'], ['landing_charge_percent', 'Landing charge % (duty estimate)']].map(([k, l]) =>
          <label key={k}>{l}<input type="number" step="any" value={s[k] ?? ''} disabled={lvl('import') < 4} onChange={(e) => setS({ ...s, [k]: e.target.value })} /></label>)}
        <label>Default currency<input value={s.default_currency || ''} disabled={lvl('import') < 4} onChange={(e) => setS({ ...s, default_currency: e.target.value })} /></label>
      </div>{lvl('import') >= 4 && <div className="actions"><button className="primary" onClick={() => save(() => api.saveImportSettings(s), 'Settings saved.')}>Save settings</button></div>}</div></div>}
      {edit && <SetupForm e={edit} onClose={() => setEdit(null)} onSave={(p) => save(() => (p.kind === 'hs' ? api.saveHsCode(p) : api.saveAgent(p)), 'Saved.')} />}
    </>
  )
}

function SetupForm({ e, onClose, onSave }) {
  const [p, set] = useForm(Object.fromEntries(Object.entries(e).map(([k, v]) => [k, v ?? ''])))
  return (
    <Modal title={e.kind === 'hs' ? (e.id ? 'HS code ' + e.code : 'Add HS code') : e.id ? e.name : 'Add clearing agent'} onClose={onClose}>
      <form className="form" onSubmit={(ev) => { ev.preventDefault(); onSave(p) }}>
        {e.kind === 'hs' ? <div className="grid3">
          <label>HS code<input value={p.code} onChange={set('code')} required /></label><label className="wide2">Description<input value={p.description} onChange={set('description')} required /></label>
          {[['cd', 'Customs duty %'], ['acd', 'Additional CD %'], ['rd', 'Regulatory duty %'], ['st', 'Sales tax %'], ['wht', 'Income tax %']].map(([k, l]) => <label key={k}>{l}<input type="number" step="any" value={p[k]} onChange={set(k)} /></label>)}
          <label>Note / SRO<input value={p.note} onChange={set('note')} /></label>
        </div> : <div className="grid3">
          <label>Name<input value={p.name} onChange={set('name')} required /></label><label>License no.<input value={p.license_no} onChange={set('license_no')} /></label>
          <label>Contact person<input value={p.contact_person} onChange={set('contact_person')} /></label><label>Phone<input value={p.phone} onChange={set('phone')} /></label>
          <label>Email<input value={p.email} onChange={set('email')} /></label><label>Rate per GD (Rs)<input type="number" value={p.rate_per_gd} onChange={set('rate_per_gd')} /></label>
          <label>Rate per container (Rs)<input type="number" value={p.rate_per_container} onChange={set('rate_per_container')} /></label><label>Notes<input value={p.notes} onChange={set('notes')} /></label>
        </div>}
        {e.id && <label className="chk"><input type="checkbox" checked={!!p.active} onChange={set('active')} /> Active</label>}
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save</button></div>
      </form>
    </Modal>
  )
}
