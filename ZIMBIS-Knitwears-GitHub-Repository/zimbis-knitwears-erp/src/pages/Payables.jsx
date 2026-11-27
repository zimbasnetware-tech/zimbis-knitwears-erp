import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import { rs, money, fmtDate, today } from '../lib/util'

const BST = { pending: ['Waiting approval', 'amber'], approved: ['Approved — to pay', 'blue'], partial: ['Part paid', 'blue'], paid: ['Paid', 'green'], rejected: ['Rejected', 'gray'], cancelled: ['Cancelled', 'gray'] }
const MODES = { bank_transfer: 'Bank transfer', cheque: 'Cheque', online: 'Online', cash: 'Cash' }

export default function Payables() {
  const { me, lvl, refresh } = useApp()
  const { data: bills, err } = useLoad(() => api.listBills())
  const { data: pay } = useLoad(() => api.payables())
  const [st, setSt] = useState('open')
  const [q, setQ] = useState('')
  const [form, setForm] = useState(false)
  const [paying, setPaying] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!bills) return <Loading />
  const run = async (fn, ok) => { setMsg(''); try { await fn(); setMsg(ok); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  const P = pay || []
  const sum = (a) => a.reduce((s, x) => s + Number(x.balance), 0)
  const bucket = (lo, hi) => P.filter((x) => x.status !== 'pending' && x.days_overdue >= lo && x.days_overdue <= hi)
  const notDue = P.filter((x) => x.status !== 'pending' && x.days_overdue === 0)
  const paidOf = (b) => (b.payments || []).filter((x) => x.status === 'posted').reduce((s, x) => s + Number(x.amount), 0)
  const ql = q.toLowerCase()
  const rows = bills.filter((b) => (st === 'open' ? ['pending', 'approved', 'partial'].includes(b.status) : !st || b.status === st) &&
    (!ql || [b.bill_no, b.supplier?.name, b.supplier_invoice, b.po?.po_no, b.description].some((x) => x && x.toLowerCase().includes(ql))))
  return (
    <>
      <div className="phead">
        <div><h1>Supplier Bills &amp; Payments</h1><p className="sub">What ASG owes suppliers. Payments post to the cash book automatically.</p></div>
        {(lvl('purchase') >= 2 || lvl('accounts') >= 2) && <button className="secondary" onClick={() => setForm(true)}>Bill without PO</button>}
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <div className="kpis">
        <div className="kpi"><span className="kl">Total payable</span><span className="kv">{money(sum(P))}</span><span className="ks">{P.length} open bills</span></div>
        <div className="kpi good"><span className="kl">Not yet due</span><span className="kv">{money(sum(notDue))}</span></div>
        <div className={'kpi' + (bucket(1, 30).length ? ' warn' : '')}><span className="kl">Overdue 1–30 days</span><span className="kv">{money(sum(bucket(1, 30)))}</span></div>
        <div className={'kpi' + (bucket(31, 99999).length ? ' bad' : '')}><span className="kl">Overdue 30+ days</span><span className="kv">{money(sum(bucket(31, 99999)))}</span></div>
        <button className={'kpi' + (P.some((x) => x.status === 'pending') ? ' warn' : '')} onClick={() => setSt('pending')}><span className="kl">Bills to approve</span><span className="kv">{P.filter((x) => x.status === 'pending').length}</span></button>
      </div>
      <div className="filters">
        <input className="search" placeholder="Search bill, supplier, invoice no., PO" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={st} onChange={(e) => setSt(e.target.value)}><option value="open">Open (not paid)</option>{Object.entries(BST).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}<option value="">All</option></select>
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Bill</th><th>Supplier</th><th>Invoice</th><th>Due</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Balance</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((b) => {
              const paid = paidOf(b), bal = b.total - paid, over = ['approved', 'partial'].includes(b.status) && b.due_date < today()
              return (
                <tr key={b.id} style={{ cursor: 'default' }}>
                  <td className="mono"><b>{b.bill_no}</b><div className="muted small ell" style={{ fontFamily: 'inherit' }} title={b.description || ''}>{b.po?.po_no || b.description}</div></td>
                  <td>{b.supplier?.name}</td><td className="small">{b.supplier_invoice || '—'}<div className="muted small">{fmtDate(b.bill_date)}</div></td>
                  <td className={'nowrap' + (over ? ' bad' : '')}>{fmtDate(b.due_date)}</td>
                  <td className="num mono">{rs(b.total)}</td><td className="num mono good">{paid ? rs(paid) : ''}</td><td className="num mono">{['paid', 'cancelled', 'rejected'].includes(b.status) ? '' : rs(bal)}</td>
                  <td><span className={'chip ' + BST[b.status][1]}>{BST[b.status][0]}</span>{b.decision_note && <div className="muted small">{b.decision_note}</div>}</td>
                  <td className="nowrap">
                    {b.status === 'pending' && lvl('accounts') >= 3 && (b.created_by !== me.id || me.is_master) && <>
                      <button className="primary small" onClick={() => run(() => api.billAction(b.id, 'approve'), b.bill_no + ' approved for payment.')}>Approve</button>{' '}
                      <button className="ghost small" onClick={async () => { const n = await ask('Reason for rejecting'); if (n?.trim()) run(() => api.billAction(b.id, 'reject', n), b.bill_no + ' rejected.') }}>Reject</button>
                    </>}
                    {['approved', 'partial'].includes(b.status) && lvl('accounts') >= 2 && <button className="secondary small" onClick={() => setPaying({ ...b, bal })}>Pay</button>}
                  </td>
                </tr>
              )
            })}
            {rows.length === 0 && <tr><td colSpan="9" className="muted pad">No bills</td></tr>}
          </tbody>
        </table>
      </div>
      {form && <BillForm onClose={() => setForm(false)} onSaved={() => { setForm(false); setMsg('Bill entered. Accounts manager has been asked to approve it.'); refresh() }} />}
      {paying && <PayForm b={paying} onClose={() => setPaying(null)} onSaved={(m) => { setPaying(null); setMsg(m); refresh() }} />}
    </>
  )
}

function BillForm({ onClose, onSaved }) {
  const { data: sups } = useLoad(() => api.listSuppliers())
  const [f, setF] = useState({ supplier_id: '', supplier_invoice: '', bill_date: today(), due_date: '', description: '', amount: '', tax_amount: '' })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.createBill(f); onSaved() } catch (x) { setErr(x.message) } }
  return (
    <Modal title="Supplier bill without PO" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <p className="muted small" style={{ margin: 0 }}>For services like transport, rent, repairs or utilities. Goods should always come through a purchase order.</p>
        <label>Supplier<select value={f.supplier_id} onChange={set('supplier_id')} required><option value="">Select</option>{(sups || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>What is it for<input value={f.description} onChange={set('description')} required placeholder="e.g. Transport Karachi to Lahore" /></label>
        <div className="cols2">
          <label>Invoice no.<input value={f.supplier_invoice} onChange={set('supplier_invoice')} /></label>
          <label>Invoice date<input type="date" value={f.bill_date} max={today()} onChange={set('bill_date')} /></label>
          <label>Amount before tax (Rs)<input type="number" min="0" step="any" value={f.amount} onChange={set('amount')} required /></label>
          <label>Tax (Rs)<input type="number" min="0" step="any" value={f.tax_amount} onChange={set('tax_amount')} /></label>
          <label>Due date<input type="date" value={f.due_date} onChange={set('due_date')} placeholder="auto from terms" /></label>
        </div>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save bill</button></div>
      </form>
    </Modal>
  )
}

function PayForm({ b, onClose, onSaved }) {
  const { data: accs } = useLoad(() => api.cashAccounts())
  const [f, setF] = useState({ amount: b.bal, mode: 'bank_transfer', account_id: '', instrument_no: '', pay_date: today() })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  if (!accs) return null
  const allowed = accs.filter((a) => a.active && (f.mode === 'cash' || a.kind === 'bank'))
  const save = async (e) => {
    e.preventDefault(); setErr('')
    try { await api.paySupplier({ ...f, bill_id: b.id, account_id: f.account_id || allowed[0]?.id }); onSaved(`${rs(f.amount)} paid to ${b.supplier?.name} and posted to the cash book.`) } catch (x) { setErr(x.message) }
  }
  return (
    <Modal title={'Pay ' + b.bill_no + ' · ' + b.supplier?.name} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <p style={{ margin: 0 }}>Balance due <b>{rs(b.bal)}</b> · due {fmtDate(b.due_date)}</p>
        <div className="cols2">
          <label>Amount (Rs)<input type="number" min="0" step="any" value={f.amount} onChange={set('amount')} required /></label>
          <label>Mode<select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value, account_id: '' })}>{Object.entries(MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Pay from<select value={f.account_id} onChange={set('account_id')}>{allowed.map((a) => <option key={a.id} value={a.id}>{a.name} ({rs(a.balance)})</option>)}</select></label>
          <label>{f.mode === 'cheque' ? 'Cheque no.' : 'Reference'}<input value={f.instrument_no} onChange={set('instrument_no')} /></label>
        </div>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Pay and post</button></div>
      </form>
    </Modal>
  )
}
