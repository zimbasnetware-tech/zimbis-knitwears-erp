import { useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import { rs, money, fmtDate, fmtDT, today, amountInWords } from '../lib/util'

export const POST = { draft: ['Draft', 'gray'], pending_approval: ['Awaiting approval', 'amber'], approved: ['Approved', 'blue'], sent: ['Sent to supplier', 'blue'],
  partial: ['Partly received', 'amber'], received: ['Received', 'green'], closed: ['Closed', 'gray'], cancelled: ['Cancelled', 'gray'] }
const PRST = { submitted: ['Waiting approval', 'amber'], approved: ['Approved — make PO', 'blue'], rejected: ['Rejected', 'gray'], ordered: ['PO made', 'green'], cancelled: ['Cancelled', 'gray'] }

export default function Purchase() {
  const { lvl } = useApp()
  const nav = useNavigate()
  const [tab, setTab] = useState('Purchase orders')
  const { data: pos, err } = useLoad(() => api.listPOs())
  const { data: prs } = useLoad(() => api.listPRs())
  const [form, setForm] = useState(null)
  const [prForm, setPrForm] = useState(false)
  const [st, setSt] = useState('open')
  const [q, setQ] = useState('')
  const [msg, setMsg] = useState('')
  const { refresh } = useApp()
  if (err) return <Err msg={err} />
  if (!pos) return <Loading />
  const open = pos.filter((p) => ['approved', 'sent', 'partial'].includes(p.status))
  const waiting = pos.filter((p) => p.status === 'pending_approval')
  const late = open.filter((p) => p.expected_date && p.expected_date < today())
  const prWait = (prs || []).filter((r) => r.status === 'submitted' || r.status === 'approved')
  const ql = q.toLowerCase()
  const rows = pos.filter((p) => (st === 'open' ? !['received', 'closed', 'cancelled'].includes(p.status) : !st || p.status === st) &&
    (!ql || [p.po_no, p.supplier?.name, p.notes].some((x) => x && x.toLowerCase().includes(ql))))
  const can = lvl('store') >= 2 || lvl('purchase') >= 2 || lvl('projects') >= 2 || lvl('service') >= 3
  return (
    <>
      <div className="phead">
        <div><h1>Purchase</h1><p className="sub">Requests, purchase orders and goods received against them</p></div>
        <div className="row">
          {can && <button className="secondary" onClick={() => setPrForm(true)}>Request purchase</button>}
          {lvl('purchase') >= 2 && <button className="primary" onClick={() => setForm({})}>New purchase order</button>}
        </div>
      </div>
      {msg && <div className="alert good">{msg}</div>}
      <div className="kpis">
        <button className="kpi" onClick={() => { setTab('Purchase orders'); setSt('open') }}><span className="kl">Open orders</span><span className="kv">{open.length}</span><span className="ks">{money(open.reduce((a, p) => a + Number(p.total), 0))}</span></button>
        <button className={'kpi' + (waiting.length ? ' warn' : '')} onClick={() => { setTab('Purchase orders'); setSt('pending_approval') }}><span className="kl">Awaiting approval</span><span className="kv">{waiting.length}</span><span className="ks">{money(waiting.reduce((a, p) => a + Number(p.total), 0))}</span></button>
        <div className={'kpi' + (late.length ? ' bad' : '')}><span className="kl">Late deliveries</span><span className="kv">{late.length}</span><span className="ks">past expected date</span></div>
        <button className={'kpi' + (prWait.length ? ' warn' : '')} onClick={() => setTab('Requests')}><span className="kl">Purchase requests</span><span className="kv">{prWait.length}</span><span className="ks">to approve or order</span></button>
      </div>
      <div className="tabs">{['Purchase orders', 'Requests'].map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      {tab === 'Purchase orders' ? (<>
        <div className="filters">
          <input className="search" placeholder="Search PO number or supplier" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={st} onChange={(e) => setSt(e.target.value)}><option value="open">Not finished</option>{Object.entries(POST).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}<option value="">All</option></select>
        </div>
        <div className="tablewrap">
          <table className="tbl">
            <thead><tr><th>PO</th><th>Supplier</th><th>Date</th><th>Expected</th><th className="num">Total</th><th>Received</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((p) => {
                const ord = p.lines.reduce((a, l) => a + Number(l.qty), 0), rec = p.lines.reduce((a, l) => a + Number(l.received_qty), 0)
                const pct = ord ? Math.round((100 * rec) / ord) : 0
                return (
                  <tr key={p.id} onClick={() => nav('/purchase/' + p.id)}>
                    <td className="mono"><b>{p.po_no}</b></td><td>{p.supplier?.name}</td><td className="nowrap">{fmtDate(p.po_date)}</td>
                    <td className={'nowrap' + (p.expected_date && p.expected_date < today() && ['approved', 'sent', 'partial'].includes(p.status) ? ' bad' : '')}>{fmtDate(p.expected_date)}</td>
                    <td className="num mono">{rs(p.total)}</td>
                    <td style={{ minWidth: 100 }}><div className="bt"><i className={pct >= 100 ? 'won' : ''} style={{ width: pct + '%' }} /></div><span className="muted small">{pct}%</span></td>
                    <td><span className={'chip ' + POST[p.status][1]}>{POST[p.status][0]}</span></td>
                  </tr>
                )
              })}
              {rows.length === 0 && <tr><td colSpan="7" className="muted pad">No purchase orders</td></tr>}
            </tbody>
          </table>
        </div>
      </>) : <Requests prs={prs} onMakePO={(r) => setForm({ pr: r })} onChanged={(m) => { setMsg(m); refresh() }} />}
      {form && <POForm preset={form} onClose={() => setForm(null)} onSaved={(id) => { setForm(null); nav('/purchase/' + id) }} />}
      {prForm && <PRForm onClose={() => setPrForm(false)} onSaved={() => { setPrForm(false); setMsg('Request sent to the purchase manager.'); refresh(); setTab('Requests') }} />}
    </>
  )
}

function Requests({ prs, onMakePO, onChanged }) {
  const { lvl, lk } = useApp()
  if (!prs) return <Loading />
  const run = async (fn, m) => { try { await fn(); onChanged(m) } catch (e) { onChanged('Error: ' + e.message) } }
  return (
    <div className="tablewrap">
      <table className="tbl">
        <thead><tr><th>Request</th><th>Date</th><th>By</th><th>For</th><th>Items</th><th>Needed by</th><th>Status</th><th /></tr></thead>
        <tbody>
          {prs.map((r) => (
            <tr key={r.id} style={{ cursor: 'default' }}>
              <td className="mono"><b>{r.pr_no}</b></td><td className="nowrap">{fmtDate(r.req_date)}</td><td className="small">{r.author?.full_name}</td>
              <td>{r.purpose || '—'}<div className="muted small">{lk.stores.find((s) => s.id === r.store_id)?.name}</div></td>
              <td className="small">{r.lines.map((l) => <div key={l.id}>{l.qty} {l.item?.unit} · {l.item?.name}</div>)}</td>
              <td className="nowrap">{fmtDate(r.needed_by)}</td>
              <td><span className={'chip ' + PRST[r.status][1]}>{PRST[r.status][0]}</span>{r.decision_note && <div className="muted small">{r.decision_note}</div>}</td>
              <td className="nowrap">
                {r.status === 'submitted' && lvl('purchase') >= 3 && <>
                  <button className="primary small" onClick={() => run(() => api.decidePR(r.id, true), r.pr_no + ' approved.')}>Approve</button>{' '}
                  <button className="ghost small" onClick={async () => { const n = await ask('Reason for rejecting'); if (n?.trim()) run(() => api.decidePR(r.id, false, n), r.pr_no + ' rejected.') }}>Reject</button>
                </>}
                {r.status === 'approved' && lvl('purchase') >= 2 && <button className="secondary small" onClick={() => onMakePO(r)}>Make PO</button>}
              </td>
            </tr>
          ))}
          {prs.length === 0 && <tr><td colSpan="8" className="muted pad">No purchase requests</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

function PRForm({ onClose, onSaved }) {
  const { lk } = useApp()
  const { data: items } = useLoad(() => api.listItems())
  const [f, setF] = useState({ store_id: lk.stores[0]?.id || '', needed_by: '', purpose: '' })
  const [lines, setLines] = useState([{ item_id: '', qty: '', remarks: '' }])
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const setL = (k, patch) => setLines(lines.map((l, i) => (i === k ? { ...l, ...patch } : l)))
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.submitPR({ ...f, lines }); onSaved() } catch (x) { setErr(x.message) } }
  return (
    <Modal title="Request purchase" onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          <label>For store<select value={f.store_id} onChange={set('store_id')}>{lk.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Needed by<input type="date" value={f.needed_by} onChange={set('needed_by')} /></label>
          <label>Purpose / project<input value={f.purpose} onChange={set('purpose')} placeholder="e.g. AIIAP site, stock refill" /></label>
        </div>
        <table className="tbl lines"><thead><tr><th>Item</th><th style={{ width: 110 }}>Qty</th><th>Remarks</th><th style={{ width: 70 }} /></tr></thead><tbody>
          {lines.map((l, k) => (
            <tr key={k}>
              <td><select value={l.item_id} onChange={(e) => setL(k, { item_id: e.target.value })}><option value="">Select item</option>{(items || []).map((i) => <option key={i.id} value={i.id}>{i.item_code} · {i.name}</option>)}</select></td>
              <td><input type="number" min="0" step="any" value={l.qty} onChange={(e) => setL(k, { qty: e.target.value })} /></td>
              <td><input value={l.remarks} onChange={(e) => setL(k, { remarks: e.target.value })} placeholder="size, brand..." /></td>
              <td>{lines.length > 1 && <button type="button" className="link small" onClick={() => setLines(lines.filter((_, i) => i !== k))}>Remove</button>}</td>
            </tr>))}
        </tbody></table>
        <button type="button" className="secondary small" onClick={() => setLines([...lines, { item_id: '', qty: '', remarks: '' }])} style={{ alignSelf: 'flex-start' }}>Add line</button>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Send request</button></div>
      </form>
    </Modal>
  )
}

function POForm({ preset, onClose, onSaved }) {
  const { lk } = useApp()
  const { data: sups } = useLoad(() => api.listSuppliers())
  const { data: items } = useLoad(() => api.listItems())
  const { data: S } = useLoad(() => api.purSettings())
  const po = preset.po, pr = preset.pr
  const [f, setF] = useState(po ? { supplier_id: po.supplier_id, store_id: po.store_id, po_date: po.po_date, expected_date: po.expected_date || '', tax_percent: po.tax_percent, discount_percent: po.discount_percent, notes: po.notes || '' }
    : { supplier_id: '', store_id: pr?.store_id || lk.stores[0]?.id || '', po_date: today(), expected_date: pr?.needed_by || '', tax_percent: '', discount_percent: 0, notes: pr ? 'Against ' + pr.pr_no + (pr.purpose ? ' · ' + pr.purpose : '') : '' })
  const [lines, setLines] = useState(po ? po.lines.map((l) => ({ item_id: l.item_id, qty: l.qty, rate: l.rate, description: l.description || '' }))
    : pr ? pr.lines.map((l) => ({ item_id: l.item_id, qty: l.qty, rate: l.item?.purchase_rate ?? '', description: l.remarks || '' })) : [{ item_id: '', qty: '', rate: '', description: '' }])
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const setL = (k, patch) => setLines(lines.map((l, i) => (i === k ? { ...l, ...patch } : l)))
  const tax = f.tax_percent === '' ? Number(S?.default_tax_percent ?? 0) : Number(f.tax_percent)
  const sub = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0), disc = (sub * (Number(f.discount_percent) || 0)) / 100
  const total = sub - disc + ((sub - disc) * tax) / 100
  const save = async (e) => { e.preventDefault(); setErr(''); try { onSaved(await api.savePO({ ...f, id: po?.id, pr_id: pr?.id, lines })) } catch (x) { setErr(x.message) } }
  return (
    <Modal title={po ? 'Edit ' + po.po_no : pr ? 'Purchase order for ' + pr.pr_no : 'New purchase order'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          <label>Supplier<select value={f.supplier_id} onChange={set('supplier_id')} required><option value="">Select supplier</option>{(sups || []).filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label>Deliver to store<select value={f.store_id} onChange={set('store_id')}>{lk.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>PO date<input type="date" value={f.po_date} onChange={set('po_date')} /></label>
          <label>Expected delivery<input type="date" value={f.expected_date} onChange={set('expected_date')} /></label>
          <label>GST / tax %<input type="number" min="0" max="100" step="any" value={f.tax_percent} onChange={set('tax_percent')} placeholder={S ? String(S.default_tax_percent) : ''} /></label>
          <label>Discount %<input type="number" min="0" max="100" step="any" value={f.discount_percent} onChange={set('discount_percent')} /></label>
        </div>
        <table className="tbl lines"><thead><tr><th>Item</th><th>Specs / note</th><th style={{ width: 100 }}>Qty</th><th style={{ width: 130 }}>Rate (Rs)</th><th className="num" style={{ width: 130 }}>Amount</th><th style={{ width: 70 }} /></tr></thead><tbody>
          {lines.map((l, k) => (
            <tr key={k}>
              <td><select value={l.item_id} onChange={(e) => { const it = items?.find((i) => i.id === e.target.value); setL(k, { item_id: e.target.value, rate: l.rate === '' ? it?.purchase_rate ?? '' : l.rate }) }}>
                <option value="">Select item</option>{(items || []).map((i) => <option key={i.id} value={i.id}>{i.item_code} · {i.name}</option>)}</select></td>
              <td><input value={l.description} onChange={(e) => setL(k, { description: e.target.value })} /></td>
              <td><input type="number" min="0" step="any" value={l.qty} onChange={(e) => setL(k, { qty: e.target.value })} /></td>
              <td><input type="number" min="0" step="any" value={l.rate} onChange={(e) => setL(k, { rate: e.target.value })} /></td>
              <td className="num mono">{rs((Number(l.qty) || 0) * (Number(l.rate) || 0))}</td>
              <td>{lines.length > 1 && <button type="button" className="link small" onClick={() => setLines(lines.filter((_, i) => i !== k))}>Remove</button>}</td>
            </tr>))}
        </tbody></table>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <button type="button" className="secondary small" onClick={() => setLines([...lines, { item_id: '', qty: '', rate: '', description: '' }])}>Add line</button>
          <table className="qtot"><tbody>
            <tr><td>Subtotal</td><td>{rs(sub)}</td></tr>
            {disc > 0 && <tr><td>Discount</td><td>- {rs(disc)}</td></tr>}
            <tr><td>GST {tax}%</td><td>{rs(((sub - disc) * tax) / 100)}</td></tr>
            <tr className="grand"><td>Total</td><td>{rs(total)}</td></tr>
          </tbody></table>
        </div>
        {S && total > Number(S.po_approval_amount) && <div className="alert">Above {rs(S.po_approval_amount)} — this PO will need Purchase Manager approval before it is sent.</div>}
        <label>Notes (printed)<input value={f.notes} onChange={set('notes')} /></label>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save draft</button></div>
      </form>
    </Modal>
  )
}

export function PODetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const { me, lvl, lk, refresh } = useApp()
  const { data: po, err } = useLoad(() => api.getPO(id), [id])
  const { data: S } = useLoad(() => api.purSettings())
  const [modal, setModal] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!po) return <Loading />
  const mgr = lvl('purchase') >= 3, owner = mgr || po.created_by === me.id
  const run = async (fn, ok) => { setMsg(''); try { await fn(); setMsg(ok); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  const act = (a, ok, note) => run(() => api.poAction(po.id, a, note), ok)
  const withNote = async (t, a, ok, req) => { const n = await ask(t); if (n === null || (req && !n.trim())) return; act(a, ok, n.trim() || null) }
  const toBill = po.lines.filter((l) => l.received_qty > l.billed_qty)
  const sp = po.supplier || {}
  return (
    <>
      <div className="crumb noprint"><Link to="/purchase">Purchase</Link> / {po.po_no}</div>
      <div className="row noprint" style={{ marginBottom: 12 }}>
        <button className="secondary" onClick={() => window.print()}>Print / Save PDF</button>
        {owner && ['draft', 'pending_approval', 'approved'].includes(po.status) && <button className="secondary" onClick={() => setModal('edit')}>Edit</button>}
        {owner && po.status === 'draft' && po.needs_approval && <button className="primary" onClick={() => act('submit', 'Sent to the purchase manager for approval.')}>Submit for approval</button>}
        {mgr && po.status === 'pending_approval' && <>
          <button className="primary" onClick={() => withNote('Approval note (optional)', 'approve', 'Approved.')}>Approve</button>
          <button className="secondary" onClick={() => withNote('What should be changed?', 'return', 'Returned for changes.', true)}>Return</button>
        </>}
        {owner && (po.status === 'approved' || (po.status === 'draft' && !po.needs_approval)) && <button className="primary" onClick={() => act('send', 'Marked as sent. The store has been told to expect the goods.')}>Mark as sent to supplier</button>}
        {lvl('store') >= 2 && ['sent', 'approved', 'partial'].includes(po.status) && <button className="primary" onClick={() => setModal('receive')}>Receive goods</button>}
        {(lvl('purchase') >= 2 || lvl('accounts') >= 2) && toBill.length > 0 && <button className="secondary" onClick={() => setModal('bill')}>Enter supplier bill</button>}
        {mgr && ['sent', 'approved', 'partial'].includes(po.status) && po.lines.some((l) => l.received_qty > 0) && <button className="ghost" onClick={() => withNote('Why is the rest not needed?', 'close', 'PO closed.', true)}>Close (rest not needed)</button>}
        {owner && !['received', 'closed', 'cancelled'].includes(po.status) && !po.lines.some((l) => l.received_qty > 0) && <button className="ghost danger" onClick={() => withNote('Reason for cancelling', 'cancel', 'PO cancelled.', true)}>Cancel PO</button>}
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err noprint' : 'alert good noprint'}>{msg}</div>}
      {po.approval_note && po.status === 'draft' && <div className="alert noprint">Returned: {po.approval_note}</div>}

      <div className="qwrap">
        <div className="doc quote">
          {['draft', 'pending_approval'].includes(po.status) && <div className="wmark">DRAFT</div>}
          <div className="doc-head qhead">
            <div><div className="doc-brand">ASG <span>Systems</span></div><div className="muted small">Security &amp; Automation Solutions · asg.com.pk</div></div>
            <div className="doc-title"><div>PURCHASE ORDER</div><b className="mono" style={{ fontSize: 20 }}>{po.po_no}</b><span className="noprint"><span className={'chip ' + POST[po.status][1]}>{POST[po.status][0]}</span></span></div>
          </div>
          <div className="doc-grid qgrid">
            <div className="wide2"><span>Supplier</span><b>{sp.name}</b>{sp.contact_person && <em>Attn: {sp.contact_person}</em>}{(sp.address || sp.city) && <em>{[sp.address, sp.city].filter(Boolean).join(', ')}</em>}{sp.phone && <em>{sp.phone}</em>}{sp.ntn && <em>NTN {sp.ntn}</em>}</div>
            <div><span>PO date</span><b>{fmtDate(po.po_date)}</b></div>
            <div><span>Delivery by</span><b>{fmtDate(po.expected_date)}</b></div>
            <div><span>Deliver to</span><b>{lk.stores.find((s) => s.id === po.store_id)?.name}</b></div>
            <div><span>Payment</span><b>{sp.payment_days} days after invoice</b></div>
          </div>
          <table className="tbl doc-lines qtable">
            <thead><tr><th style={{ width: 34 }}>#</th><th>Item</th><th className="num">Qty</th><th>Unit</th><th className="num">Rate</th><th className="num">Amount</th><th className="num noprint">Received</th><th className="num noprint">Billed</th></tr></thead>
            <tbody>{po.lines.map((l, k) => (
              <tr key={l.id}><td>{k + 1}</td><td>{l.item?.name}<span className="muted small"> · {l.item?.item_code}</span>{l.description && <div className="muted small">{l.description}</div>}</td>
                <td className="num mono">{Number(l.qty)}</td><td>{l.item?.unit}</td><td className="num mono">{Number(l.rate).toLocaleString('en-US')}</td><td className="num mono">{Number(l.amount ?? l.qty * l.rate).toLocaleString('en-US')}</td>
                <td className={'num mono noprint' + (l.received_qty >= l.qty ? ' good' : '')}>{Number(l.received_qty)}</td><td className="num mono noprint">{Number(l.billed_qty)}</td></tr>))}
            </tbody>
          </table>
          <div className="qsum">
            <div className="words"><span>Amount in words</span><b>{amountInWords(po.total)}</b></div>
            <table className="qtot"><tbody>
              <tr><td>Subtotal</td><td>{rs(po.subtotal)}</td></tr>
              {Number(po.discount_amount) > 0 && <tr><td>Discount {Number(po.discount_percent)}%</td><td>- {rs(po.discount_amount)}</td></tr>}
              <tr><td>GST {Number(po.tax_percent)}%</td><td>{rs(po.tax_amount)}</td></tr>
              <tr className="grand"><td>Total</td><td>{rs(po.total)}</td></tr>
            </tbody></table>
          </div>
          {po.notes && <div className="qterms"><span>Notes</span><p>{po.notes}</p></div>}
          {po.terms && <div className="qterms"><span>Terms</span><p>{po.terms}</p></div>}
          <div className="doc-sign qsign"><div><span>Prepared by</span><b>{po.author?.full_name}</b></div><div><span>Approved by</span><b>{po.approver?.full_name || ''}</b></div><div><span>Supplier acceptance</span><b /></div></div>
        </div>
        <aside className="qside noprint">
          <section className="card">
            <h2>Goods received</h2>
            {po.receipts.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Nothing received yet.</p> : <ul className="list">{po.receipts.map((r) => (
              <li key={r.id}><span className="mono">{r.move?.move_no}</span><span className="small muted">{fmtDT(r.received_at)}{r.move?.status === 'cancelled' && ' · cancelled'}</span></li>))}</ul>}
          </section>
          <section className="card">
            <h2>Supplier bills</h2>
            {po.bills.length === 0 ? <p className="muted small" style={{ margin: 0 }}>No bill yet.</p> : <ul className="list">{po.bills.map((b) => (
              <li key={b.id} style={{ cursor: 'pointer' }} onClick={() => nav('/payables')}><span className="mono">{b.bill_no}</span><span className="row"><span className="mono small">{rs(b.total)}</span><span className="chip gray">{b.status}</span></span></li>))}</ul>}
          </section>
          {S && <p className="muted small">POs above {rs(S.po_approval_amount)} need Purchase Manager approval.</p>}
        </aside>
      </div>
      {modal === 'edit' && <POForm preset={{ po }} onClose={() => setModal(null)} onSaved={() => { setModal(null); setMsg('Saved. Any change needs fresh approval.'); refresh() }} />}
      {modal === 'receive' && <ReceiveForm po={po} onClose={() => setModal(null)} onSave={(lines, notes) => { setModal(null); run(() => api.receivePO(po.id, lines, notes), 'Goods received and added to stock (GRN posted).') }} />}
      {modal === 'bill' && <BillFromPO po={po} onClose={() => setModal(null)} onSaved={() => { setModal(null); setMsg('Supplier bill entered. Accounts manager has been asked to approve it.'); refresh() }} />}
    </>
  )
}

function ReceiveForm({ po, onClose, onSave }) {
  const [q, setQ] = useState(Object.fromEntries(po.lines.map((l) => [l.id, Math.max(0, l.qty - l.received_qty)])))
  const [notes, setNotes] = useState('')
  return (
    <Modal title={'Receive goods · ' + po.po_no} onClose={onClose} wide>
      <div className="form">
        <table className="tbl lines"><thead><tr><th>Item</th><th className="num">Ordered</th><th className="num">Already received</th><th style={{ width: 140 }}>Received now</th></tr></thead><tbody>
          {po.lines.map((l) => (
            <tr key={l.id}><td>{l.item?.name}</td><td className="num">{Number(l.qty)}</td><td className="num">{Number(l.received_qty)}</td>
              <td><input type="number" min="0" step="any" max={l.qty - l.received_qty} value={q[l.id]} onChange={(e) => setQ({ ...q, [l.id]: e.target.value })} disabled={l.received_qty >= l.qty} /></td></tr>))}
        </tbody></table>
        <label>Delivery challan no. / remarks<input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. DC-5521, 2 cartons" /></label>
        <p className="muted small" style={{ margin: 0 }}>Count before saving. Stock goes up in the store on this PO at the PO rate.</p>
        <div className="actions"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" onClick={() => onSave(po.lines.map((l) => ({ line_id: l.id, qty: q[l.id] })), notes)}>Post GRN</button></div>
      </div>
    </Modal>
  )
}

function BillFromPO({ po, onClose, onSaved }) {
  const [q, setQ] = useState(Object.fromEntries(po.lines.map((l) => [l.id, Math.max(0, l.received_qty - l.billed_qty)])))
  const [f, setF] = useState({ supplier_invoice: '', bill_date: today() })
  const [err, setErr] = useState('')
  const sub = po.lines.reduce((a, l) => a + (Number(q[l.id]) || 0) * l.rate, 0) * (1 - po.discount_percent / 100)
  const save = async () => { setErr(''); try { await api.createBill({ supplier_id: po.supplier_id, po_id: po.id, ...f, lines: po.lines.map((l) => ({ po_line_id: l.id, qty: q[l.id] })) }); onSaved() } catch (x) { setErr(x.message) } }
  return (
    <Modal title={'Supplier bill against ' + po.po_no} onClose={onClose} wide>
      <div className="form">
        <div className="cols2">
          <label>Supplier invoice no.<input value={f.supplier_invoice} onChange={(e) => setF({ ...f, supplier_invoice: e.target.value })} /></label>
          <label>Invoice date<input type="date" value={f.bill_date} max={today()} onChange={(e) => setF({ ...f, bill_date: e.target.value })} /></label>
        </div>
        <table className="tbl lines"><thead><tr><th>Item</th><th className="num">Received</th><th className="num">Already billed</th><th className="num">Rate</th><th style={{ width: 130 }}>Bill qty</th></tr></thead><tbody>
          {po.lines.map((l) => (
            <tr key={l.id}><td>{l.item?.name}</td><td className="num">{Number(l.received_qty)}</td><td className="num">{Number(l.billed_qty)}</td><td className="num mono">{Number(l.rate).toLocaleString('en-US')}</td>
              <td><input type="number" min="0" step="any" value={q[l.id]} onChange={(e) => setQ({ ...q, [l.id]: e.target.value })} disabled={l.received_qty <= l.billed_qty} /></td></tr>))}
        </tbody></table>
        <table className="qtot"><tbody><tr><td>Before tax</td><td>{rs(sub)}</td></tr><tr><td>GST {Number(po.tax_percent)}%</td><td>{rs((sub * po.tax_percent) / 100)}</td></tr><tr className="grand"><td>Bill total</td><td>{rs(sub * (1 + po.tax_percent / 100))}</td></tr></tbody></table>
        <p className="muted small" style={{ margin: 0 }}>Only goods that were actually received can be billed (three-way match: PO, GRN, bill).</p>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" onClick={save}>Save bill</button></div>
      </div>
    </Modal>
  )
}
