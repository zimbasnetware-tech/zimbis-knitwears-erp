import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import { rs, money, fmtDate, fmtDT, today, amountInWords } from '../lib/util'

const SRC = { opening: ['Opening', 'gray'], receipt: ['Receipt', 'green'], expense: ['Expense', 'red'], transfer: ['Transfer', 'blue'], reversal: ['Reversal', 'amber'],
  supplier_payment: ['Supplier', 'red'], salary: ['Salary', 'red'], advance: ['Advance', 'amber'], import_cost: ['Import cost', 'red'] }
const MODES = { cash: 'Cash', cheque: 'Cheque', bank_transfer: 'Bank transfer', online: 'Online / card' }
const TABS = ['Cash book', 'Receipts', 'Receivables', 'Day closings', 'Cash forecast']

export default function Cash() {
  const { lvl, refresh } = useApp()
  const { data: accs, err } = useLoad(() => api.cashAccounts())
  const { data: book } = useLoad(() => api.cashBook())
  const [tab, setTab] = useState('Cash book')
  const [modal, setModal] = useState(null)   // {type, ...}
  const [ok, setOk] = useState('')
  if (err) return <Err msg={err} />
  if (!accs || !book) return <Loading />

  const active = accs.filter((a) => a.active)
  const cashTot = active.filter((a) => a.kind === 'cash').reduce((s, a) => s + Number(a.balance), 0)
  const bankTot = active.filter((a) => a.kind === 'bank').reduce((s, a) => s + Number(a.balance), 0)
  const done = (m) => { setModal(null); setOk(m); refresh() }

  return (
    <>
      <div className="phead">
        <div><h1>Office Cash &amp; Bank</h1><p className="sub">Office money: receipts, paid claims, salaries, advances, suppliers and transfers. Client payments and field cash are in the Day Book.</p></div>
        <div className="row">
          {lvl('accounts') >= 2 && <button className="primary" onClick={() => setModal({ type: 'receipt' })}>Receive payment</button>}
          {lvl('accounts') >= 3 && <button className="secondary" onClick={() => setModal({ type: 'transfer' })}>Transfer / deposit</button>}
          {lvl('accounts') >= 2 && <button className="secondary" onClick={() => setModal({ type: 'close' })}>Day closing</button>}
          {lvl('accounts') >= 4 && <button className="secondary" onClick={() => setModal({ type: 'account' })}>Add account</button>}
        </div>
      </div>
      {ok && <div className="alert good">{ok}</div>}

      <div className="kpis">
        <div className="kpi good"><span className="kl">Total cash + bank</span><span className="kv">{money(cashTot + bankTot)}</span><span className="ks">Cash {money(cashTot)} · Bank {money(bankTot)}</span></div>
        {active.map((a) => {
          const unclosed = a.kind === 'cash' && (!a.last_close || a.last_close < yesterday())
          return (
            <div key={a.id} className={'kpi' + (unclosed ? ' warn' : '')}>
              <span className="kl">{a.name}</span>
              <span className="kv mono">{rs(a.balance)}</span>
              <span className="ks">Today in {rs(a.in_today)} · out {rs(a.out_today)}</span>
              {a.kind === 'cash' && <span className={'ks' + (unclosed ? ' bad' : '')}>{a.last_close ? 'Closed up to ' + fmtDate(a.last_close) : 'Never closed'}</span>}
              {a.kind === 'bank' && a.account_no && <span className="ks">{a.bank_name} · {a.account_no}</span>}
            </div>
          )
        })}
      </div>

      {lvl('accounts') >= 2 && <ToPay accs={active} onDone={done} />}
      {lvl('cms') >= 1 && <ClientCashCard />}

      <div className="tabs">{TABS.map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      {tab === 'Cash book' && <Book book={book} accs={accs} />}
      {tab === 'Receipts' && <Receipts accs={accs} onDone={done} />}
      {tab === 'Receivables' && <Receivables onReceive={(r) => setModal({ type: 'receipt', from: r })} />}
      {tab === 'Day closings' && <Closings accs={accs} />}
      {tab === 'Cash forecast' && <Forecast total={cashTot + bankTot} />}

      {modal?.type === 'receipt' && <ReceiptForm accs={active} from={modal.from} onClose={() => setModal(null)} onSaved={(m) => done(m)} />}
      {modal?.type === 'transfer' && <TransferForm accs={active} onClose={() => setModal(null)} onSaved={done} />}
      {modal?.type === 'close' && <CloseForm accs={active} onClose={() => setModal(null)} onSaved={done} />}
      {modal?.type === 'account' && <AccountForm onClose={() => setModal(null)} onSaved={done} />}
    </>
  )
}

// approved claims and advances waiting for the cashier
function ToPay({ accs, onDone }) {
  const { data: claims } = useLoad(() => api.listExpenses())
  const { data: advs } = useLoad(() => api.listAdvances().catch(() => []))
  const [acc, setAcc] = useState('')
  const [er, setEr] = useState('')
  if (!claims || !advs) return null
  const rows = [
    ...claims.filter((c) => c.status === 'approved').map((c) => ({ id: c.id, type: 'claim', no: c.claim_no, who: c.pay_to || c.who?.full_name, by: c.who?.full_name, what: c.category + ' · ' + c.description, amount: Number(c.amount), when: c.decided_at })),
    ...advs.filter((a) => a.status === 'approved').map((a) => ({ id: a.id, type: 'advance', no: a.adv_no, who: a.emp?.full_name, what: 'Salary advance' + (a.reason ? ' · ' + a.reason : ''), amount: Number(a.amount), when: a.decided_at })),
  ]
  if (!rows.length) return null
  const from = acc || String(accs.find((a) => a.kind === 'cash')?.id || accs[0]?.id || '')
  const pay = async (r) => {
    setEr('')
    try { if (r.type === 'claim') await api.payExpense(r.id, Number(from)); else await api.payAdvance(r.id, Number(from)); onDone(`${r.no} paid to ${r.who}. ${rs(r.amount)} posted to the office cash book.`) } catch (x) { setEr(x.message) }
  }
  return (
    <div className="card scrollx" style={{ borderLeft: '3px solid var(--brand)' }}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ margin: 0 }}>Waiting to be paid · {rows.length} · {rs(rows.reduce((a, r) => a + r.amount, 0))}</h2>
        <label className="inl">Pay from<select value={from} onChange={(e) => setAcc(e.target.value)}>{accs.map((a) => <option key={a.id} value={a.id}>{a.name} ({rs(a.balance)})</option>)}</select></label>
      </div>
      <p className="muted small">Approved by the manager. Hand over the money, then press Pay so it is recorded in the cash book.</p>
      <Err msg={er} />
      <table className="tbl compact"><tbody>
        {rows.map((r) => (
          <tr key={r.id} style={{ cursor: 'default' }}>
            <td className="mono small">{r.no}<div className="muted">{r.type === 'claim' ? 'Expense claim' : 'Advance'}</div></td>
            <td><b>{r.who}</b>{r.by && r.by !== r.who && <div className="muted small">claimed by {r.by}</div>}</td>
            <td className="small">{r.what}</td>
            <td className="num mono"><b>{rs(r.amount)}</b></td>
            <td><button className="primary small" onClick={() => pay(r)}>Pay</button></td>
          </tr>
        ))}
      </tbody></table>
    </div>
  )
}

function ClientCashCard() {
  const { data: box } = useLoad(() => api.cmBoxBalance(today()).catch(() => null))
  const { data: sb } = useLoad(() => api.cmStaffBalances().catch(() => ({})))
  if (box == null) return null
  const held = Object.values(sb || {}).reduce((a, v) => a + Math.max(0, v), 0)
  return (
    <div className="card cmcta" style={{ marginBottom: 16 }}>
      <div><b>Day Book</b> (client payments and field cash) · in the box <b>{rs(box)}</b> · with staff <b>{rs(held)}</b></div>
      <Link className="btn ghost small" to="/cm-cash">Open Day Book</Link>
    </div>
  )
}

const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10) }

function Book({ book, accs }) {
  const [acc, setAcc] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [src, setSrc] = useState('')
  const [q, setQ] = useState('')
  const aname = (id) => accs.find((a) => a.id === id)?.name || '—'
  // running balance per account, computed over the full book in date order
  const run = {}
  const rows = book.map((b) => { run[b.account_id] = (run[b.account_id] || 0) + Number(b.amount); return { ...b, bal: run[b.account_id] } })
  const ql = q.toLowerCase()
  const shown = rows.filter((b) => (!acc || b.account_id === Number(acc)) && (!from || b.txn_date >= from) && (!to || b.txn_date <= to) && (!src || b.source_type === src) &&
    (!ql || [b.doc_no, b.party, b.description].some((x) => x && x.toLowerCase().includes(ql)))).reverse()
  const tin = shown.filter((b) => b.amount > 0).reduce((s, b) => s + Number(b.amount), 0)
  const tout = -shown.filter((b) => b.amount < 0).reduce((s, b) => s + Number(b.amount), 0)
  return (
    <>
      <div className="filters">
        <input className="search" placeholder="Search document, party, description" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={acc} onChange={(e) => setAcc(e.target.value)}><option value="">All accounts</option>{accs.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <select value={src} onChange={(e) => setSrc(e.target.value)}><option value="">All types</option>{Object.entries(SRC).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        <label className="chk">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="chk">To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Date</th><th>Document</th><th>Type</th><th>Account</th><th>Party / description</th><th className="num">In</th><th className="num">Out</th>{acc && <th className="num">Balance</th>}</tr></thead>
          <tbody>
            {shown.map((b) => (
              <tr key={b.id} style={{ cursor: 'default' }}>
                <td className="nowrap">{fmtDate(b.txn_date)}</td>
                <td className="mono">{b.doc_no}</td>
                <td><span className={'chip ' + (SRC[b.source_type] || ['', 'gray'])[1]}>{(SRC[b.source_type] || [b.source_type])[0]}</span></td>
                <td>{aname(b.account_id)}</td>
                <td>{b.party && <b>{b.party}</b>}<div className="muted small">{b.description}</div></td>
                <td className="num mono good">{b.amount > 0 ? rs(b.amount) : ''}</td>
                <td className="num mono bad">{b.amount < 0 ? rs(-b.amount) : ''}</td>
                {acc && <td className="num mono">{rs(b.bal)}</td>}
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan="8" className="muted pad">No entries</td></tr>}
          </tbody>
          {shown.length > 0 && <tfoot><tr className="tfoot"><td colSpan="5">Total ({shown.length} entries)</td><td className="num mono">{rs(tin)}</td><td className="num mono">{rs(tout)}</td>{acc && <td />}</tr></tfoot>}
        </table>
      </div>
    </>
  )
}

function Receipts({ accs, onDone }) {
  const { lvl, tick } = useApp()
  const { data, err } = useLoad(() => api.listReceipts(), [tick])
  const [open, setOpen] = useState(null)
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const cancel = async (r) => {
    const why = await ask(`Cancel ${r.receipt_no}? A reversal entry will be posted. Reason:`)
    if (!why?.trim()) return
    try { await api.cancelReceipt(r.id, why); setOpen(null); onDone(r.receipt_no + ' cancelled. Reversal posted.') } catch (e) { alertErr(e) }
  }
  return (
    <div className="tablewrap">
      <table className="tbl">
        <thead><tr><th>Receipt</th><th>Date</th><th>Received from</th><th>Against</th><th>Mode</th><th>Account</th><th className="num">Amount</th><th>Status</th></tr></thead>
        <tbody>
          {data.map((r) => (
            <tr key={r.id} className={r.status === 'cancelled' ? 'off' : ''} onClick={() => setOpen(r)}>
              <td className="mono"><b>{r.receipt_no}</b></td><td>{fmtDate(r.receipt_date)}</td><td>{r.received_from}<div className="muted small">{r.purpose}</div></td>
              <td>{r.quote ? r.quote.quote_no + (r.quote.revision ? ' Rev ' + r.quote.revision : '') : '—'}</td>
              <td>{MODES[r.mode]}{r.instrument_no && <div className="muted small">{r.instrument_no}</div>}</td>
              <td>{accs.find((a) => a.id === r.account_id)?.name}</td>
              <td className="num mono">{rs(r.amount)}</td>
              <td><span className={'chip ' + (r.status === 'posted' ? 'green' : 'gray')}>{r.status === 'posted' ? 'Posted' : 'Cancelled'}</span></td>
            </tr>
          ))}
          {data.length === 0 && <tr><td colSpan="8" className="muted pad">No receipts yet</td></tr>}
        </tbody>
      </table>
      {open && (
        <Modal title={'Receipt ' + open.receipt_no} onClose={() => setOpen(null)} wide>
          <ReceiptDoc r={open} acc={accs.find((a) => a.id === open.account_id)} />
          <div className="actions noprint">
            {open.status === 'posted' && lvl('accounts') >= 3 && <button className="ghost danger" onClick={() => cancel(open)}>Cancel receipt</button>}
            <button className="secondary" onClick={() => window.print()}>Print</button>
            <button className="primary" onClick={() => setOpen(null)}>Close</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
const alertErr = (e) => ask('Error: ' + e.message, { yesNo: true })

function ReceiptDoc({ r, acc }) {
  return (
    <div className="doc receipt printarea">
      <div className="doc-head qhead">
        <div><div className="doc-brand">ASG <span>Systems</span></div><div className="muted small">Security &amp; Automation Solutions · asg.com.pk</div></div>
        <div className="doc-title"><div>PAYMENT RECEIPT</div><b className="mono" style={{ fontSize: 18 }}>{r.receipt_no}</b>{r.status === 'cancelled' && <span className="chip gray">Cancelled</span>}</div>
      </div>
      <div className="doc-grid">
        <div className="wide"><span>Received with thanks from</span><b>{r.received_from}</b></div>
        <div><span>Date</span><b>{fmtDate(r.receipt_date)}</b></div>
        <div><span>Mode</span><b>{MODES[r.mode]}{r.instrument_no ? ' · ' + r.instrument_no : ''}</b></div>
        <div><span>Deposited in</span><b>{acc?.name}</b></div>
        <div><span>Against</span><b>{r.quote ? r.quote.quote_no + (r.quote.revision ? ' Rev ' + r.quote.revision : '') : '—'}</b></div>
        <div className="wide"><span>Purpose</span><b>{r.purpose || 'Payment'}</b></div>
        <div className="wide"><span>Amount</span><b style={{ fontSize: 22 }}>{rs(r.amount)}</b><em className="muted">{amountInWords(r.amount)}</em></div>
      </div>
      <div className="doc-sign qsign"><div><span>Received by</span><b>{r.author?.full_name || ''}</b></div><div><span>Accounts</span><b /></div><div><span>Stamp</span><b /></div></div>
    </div>
  )
}

function Receivables({ onReceive }) {
  const { lvl } = useApp()
  const { data, err } = useLoad(() => api.receivables())
  const { data: sd } = useLoad(() => api.serviceDues())
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const due = data.reduce((s, r) => s + Number(r.balance), 0)
  return (
    <>
      <p className="muted small" style={{ marginTop: 0 }}>Accepted quotations and how much the client has paid. Outstanding total: <b className="bad">{rs(due)}</b></p>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Quotation</th><th>Client</th><th>Accepted</th><th className="num">Total</th><th className="num">Received</th><th className="num">Balance</th><th>Paid</th><th /></tr></thead>
          <tbody>
            {data.map((r) => {
              const pct = r.total > 0 ? Math.min(100, Math.round((100 * r.received) / r.total)) : 0
              return (
                <tr key={r.quotation_id} style={{ cursor: 'default' }}>
                  <td className="mono"><b>{r.quote_no}</b>{r.revision > 0 && <span className="muted small"> Rev {r.revision}</span>}<div className="muted small" style={{ fontFamily: 'inherit' }}>{r.subject}</div></td>
                  <td>{r.company || '—'}</td><td>{fmtDate(r.accepted_at)}</td>
                  <td className="num mono">{rs(r.total)}</td><td className="num mono good">{rs(r.received)}</td>
                  <td className={'num mono' + (r.balance > 0 ? ' bad' : '')}>{rs(r.balance)}</td>
                  <td style={{ minWidth: 110 }}><div className="bt"><i className={pct >= 100 ? 'won' : ''} style={{ width: pct + '%' }} /></div><span className="muted small">{pct}%</span></td>
                  <td>{r.balance > 0 && lvl('accounts') >= 2 && <button className="secondary small" onClick={() => onReceive(r)}>Receive</button>}</td>
                </tr>
              )
            })}
            {data.length === 0 && <tr><td colSpan="8" className="muted pad">No accepted quotations yet</td></tr>}
          </tbody>
        </table>
      </div>
      {(sd || []).length > 0 && <>
        <h2 style={{ marginTop: 22 }}>Service charges due</h2>
        <div className="tablewrap">
          <table className="tbl">
            <thead><tr><th>Ticket</th><th>Client</th><th>Resolved</th><th className="num">Charge</th><th className="num">Received</th><th className="num">Balance</th><th /></tr></thead>
            <tbody>{sd.map((r) => (
              <tr key={r.ticket_id} style={{ cursor: 'default' }}>
                <td className="mono"><b>{r.ticket_no}</b></td><td>{r.company}</td><td>{fmtDate(r.resolved_at)}</td>
                <td className="num mono">{rs(r.charge)}</td><td className="num mono good">{rs(r.received)}</td><td className={'num mono' + (r.balance > 0 ? ' bad' : '')}>{rs(r.balance)}</td>
                <td>{r.balance > 0 && lvl('accounts') >= 2 && <button className="secondary small" onClick={() => onReceive({ ticket_id: r.ticket_id, ticket_no: r.ticket_no, company: r.company, balance: r.balance })}>Receive</button>}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </>}
    </>
  )
}

function Closings({ accs }) {
  const { data, err } = useLoad(() => api.listClosings())
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  return (
    <div className="tablewrap">
      <table className="tbl">
        <thead><tr><th>Date</th><th>Account</th><th className="num">Book balance</th><th className="num">Counted</th><th className="num">Difference</th><th>Note</th><th>Closed by</th></tr></thead>
        <tbody>
          {data.map((c) => (
            <tr key={c.id} style={{ cursor: 'default' }}>
              <td>{fmtDate(c.close_date)}</td><td>{accs.find((a) => a.id === c.account_id)?.name}</td>
              <td className="num mono">{rs(c.system_balance)}</td><td className="num mono">{rs(c.counted)}</td>
              <td className={'num mono ' + (Number(c.difference) === 0 ? 'good' : 'bad')}>{Number(c.difference) === 0 ? 'Matched' : rs(c.difference)}</td>
              <td className="small">{c.note || ''}</td><td className="small muted">{c.who?.full_name} · {fmtDT(c.closed_at)}</td>
            </tr>
          ))}
          {data.length === 0 && <tr><td colSpan="7" className="muted pad">No day closing yet</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

function Forecast({ total }) {
  const { data: rec } = useLoad(() => api.receivables())
  const { data: exp } = useLoad(() => api.listExpenses())
  const { data: pay } = useLoad(() => api.payables())
  if (!rec || !exp || !pay) return <Loading />
  const sup = pay.reduce((s, b) => s + Number(b.balance), 0)
  const due = rec.reduce((s, r) => s + Number(r.balance), 0)
  const toPay = exp.filter((e) => e.status === 'approved').reduce((s, e) => s + Number(e.amount), 0)
  const pending = exp.filter((e) => e.status === 'submitted').reduce((s, e) => s + Number(e.amount), 0)
  return (
    <div className="card">
      <h2>Cash forecast</h2>
      <table className="qtot fc">
        <tbody>
          <tr><td>Cash + bank today</td><td>{rs(total)}</td></tr>
          <tr><td>Expected from clients (accepted quotations not yet paid)</td><td className="good">+ {rs(due)}</td></tr>
          <tr><td>Approved expense claims waiting for payment</td><td className="bad">- {rs(toPay)}</td></tr>
          <tr><td>Claims waiting for approval</td><td className="bad">- {rs(pending)}</td></tr>
          <tr><td>Supplier bills to pay</td><td className="bad">- {rs(sup)}</td></tr>
          <tr className="grand"><td>Projected position</td><td>{rs(total + due - toPay - pending - sup)}</td></tr>
        </tbody>
      </table>
      <p className="muted small">Salaries and import payments will be added to this forecast automatically when those modules go live.</p>
    </div>
  )
}

function ReceiptForm({ accs, from, onClose, onSaved }) {
  const { data: rec } = useLoad(() => api.receivables())
  const [f, setF] = useState({ account_id: '', quotation_id: from?.quotation_id || '', ticket_id: from?.ticket_id || '', received_from: from?.company || '', amount: from?.balance || '', mode: 'cash', instrument_no: '',
    purpose: from?.ticket_id ? 'Service charges' : from ? 'Progress payment' : '', receipt_date: today(), notes: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const q = rec?.find((r) => r.quotation_id === f.quotation_id)
  const allowed = accs.filter((a) => f.mode === 'cash' || a.kind === 'bank')
  const save = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { await api.recordReceipt({ ...f, account_id: f.account_id || allowed[0]?.id }); onSaved(`Payment of ${rs(f.amount)} received and posted to the cash book.`) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <Modal title="Receive payment" onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          {f.ticket_id ? <label>Against service ticket<input disabled value={from?.ticket_no || ''} /></label> : <label>Against quotation (optional)
            <select value={f.quotation_id} onChange={(e) => { const r = rec?.find((x) => x.quotation_id === e.target.value); setF({ ...f, quotation_id: e.target.value, received_from: r?.company || f.received_from, amount: r ? r.balance : f.amount }) }}>
              <option value="">Not linked</option>
              {(rec || []).filter((r) => r.balance > 0 || r.quotation_id === f.quotation_id).map((r) => <option key={r.quotation_id} value={r.quotation_id}>{r.quote_no}{r.revision ? ' Rev ' + r.revision : ''} · {r.company || r.subject} · due {rs(r.balance)}</option>)}
            </select>
          </label>}
          <label>Received from<input value={f.received_from} onChange={set('received_from')} placeholder={q ? 'Client name from quotation' : 'Client / person'} /></label>
          <label>Date<input type="date" value={f.receipt_date} max={today()} onChange={set('receipt_date')} /></label>
          <label>Amount (Rs)<input type="number" step="any" min="0" value={f.amount} onChange={set('amount')} required /></label>
          <label>Mode<select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value, account_id: '' })}>{Object.entries(MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Deposit to<select value={f.account_id} onChange={set('account_id')}>{allowed.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          {f.mode !== 'cash' && <label>{f.mode === 'cheque' ? 'Cheque no.' : 'Transaction ref.'}<input value={f.instrument_no} onChange={set('instrument_no')} /></label>}
          <label>Purpose<input value={f.purpose} onChange={set('purpose')} placeholder="Advance / progress / final payment" /></label>
          <label>Notes<input value={f.notes} onChange={set('notes')} /></label>
        </div>
        {q && Number(f.amount) > Number(q.balance) && <div className="alert">Amount is more than the balance due on {q.quote_no} ({rs(q.balance)}).</div>}
        {Number(f.amount) > 0 && <p className="muted small" style={{ margin: 0 }}>{amountInWords(f.amount)}</p>}
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={busy}>{busy ? 'Saving' : 'Save and post'}</button></div>
      </form>
    </Modal>
  )
}

function TransferForm({ accs, onClose, onSaved }) {
  const [f, setF] = useState({ from_account: accs[0]?.id || '', to_account: accs.find((a) => a.kind === 'bank')?.id || '', amount: '', transfer_date: today(), reference: '', notes: '' })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.cashTransfer(f); onSaved(`Transfer of ${rs(f.amount)} posted to both accounts.`) } catch (x) { setErr(x.message) } }
  return (
    <Modal title="Transfer between accounts" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <p className="muted small" style={{ margin: 0 }}>Use for cash deposited in the bank, cash withdrawn from the bank, or petty cash top-up.</p>
        <label>From<select value={f.from_account} onChange={set('from_account')}>{accs.map((a) => <option key={a.id} value={a.id}>{a.name} ({rs(a.balance)})</option>)}</select></label>
        <label>To<select value={f.to_account} onChange={set('to_account')}>{accs.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <div className="cols2">
          <label>Amount (Rs)<input type="number" step="any" min="0" value={f.amount} onChange={set('amount')} required /></label>
          <label>Date<input type="date" value={f.transfer_date} max={today()} onChange={set('transfer_date')} /></label>
        </div>
        <label>Reference (deposit slip / cheque no.)<input value={f.reference} onChange={set('reference')} /></label>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Post transfer</button></div>
      </form>
    </Modal>
  )
}

const NOTES = [5000, 1000, 500, 100, 50, 20, 10]
function CloseForm({ accs, onClose, onSaved }) {
  const { data: book } = useLoad(() => api.cashBook())
  const cashAccs = accs.filter((a) => a.kind === 'cash')
  const [acc, setAcc] = useState(cashAccs[0]?.id || accs[0]?.id)
  const [d, setD] = useState(today())
  const [cnt, setCnt] = useState({})
  const [coins, setCoins] = useState('')
  const [direct, setDirect] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const a = accs.find((x) => x.id === Number(acc))
  const isCash = a?.kind === 'cash'
  const counted = isCash ? NOTES.reduce((s, n) => s + n * (Number(cnt[n]) || 0), 0) + (Number(coins) || 0) : Number(direct) || 0
  const bookBal = (book || []).filter((b) => b.account_id === Number(acc) && b.txn_date <= d).reduce((s, b) => s + Number(b.amount), 0)
  const diff = counted - bookBal
  const save = async (e) => {
    e.preventDefault(); setErr('')
    try {
      await api.closeDay(acc, d, counted, isCash ? { ...cnt, coins: Number(coins) || 0 } : null, note)
      onSaved(`Day closed for ${a.name}, ${fmtDate(d)}. ${diff === 0 ? 'Cash matched the book.' : 'Difference ' + rs(diff) + ' reported to the Master Admin.'}`)
    } catch (x) { setErr(x.message) }
  }
  return (
    <Modal title="Day closing" onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          <label>Account<select value={acc} onChange={(e) => setAcc(Number(e.target.value))}>{accs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label>Date<input type="date" value={d} max={today()} onChange={(e) => setD(e.target.value)} /></label>
          <label>Last closed<input disabled value={a?.last_close ? fmtDate(a.last_close) : 'Never'} /></label>
        </div>
        {isCash ? (
          <fieldset><legend>Count the cash</legend>
            <div className="denoms">
              {NOTES.map((n) => (
                <label key={n}>Rs {n.toLocaleString('en-US')} x<input type="number" min="0" value={cnt[n] || ''} onChange={(e) => setCnt({ ...cnt, [n]: e.target.value })} /><em className="mono">{rs(n * (Number(cnt[n]) || 0))}</em></label>
              ))}
              <label>Coins (Rs)<input type="number" min="0" value={coins} onChange={(e) => setCoins(e.target.value)} /><em /></label>
            </div>
          </fieldset>
        ) : (
          <label>Bank statement closing balance (Rs)<input type="number" step="any" value={direct} onChange={(e) => setDirect(e.target.value)} /></label>
        )}
        <table className="qtot">
          <tbody>
            <tr><td>Book balance on {fmtDate(d)}</td><td>{book ? rs(bookBal) : '...'}</td></tr>
            <tr><td>Counted</td><td>{rs(counted)}</td></tr>
            <tr className="grand"><td>Difference</td><td className={diff === 0 ? 'good' : 'bad'}>{diff === 0 ? 'Matched' : rs(diff)}</td></tr>
          </tbody>
        </table>
        {diff !== 0 && <label>Explain the difference (required)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Rs 500 short — tea bill not claimed yet" /></label>}
        <p className="muted small" style={{ margin: 0 }}>After closing, no entry can be posted on or before this date for this account.</p>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={!book}>Close the day</button></div>
      </form>
    </Modal>
  )
}

function AccountForm({ onClose, onSaved }) {
  const [f, setF] = useState({ name: '', kind: 'bank', bank_name: '', account_no: '', opening: '' })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.saveCashAccount(f); onSaved('Account added.') } catch (x) { setErr(x.message) } }
  return (
    <Modal title="Add cash / bank account" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <div className="cols2">
          <label>Type<select value={f.kind} onChange={set('kind')}><option value="bank">Bank account</option><option value="cash">Cash (in hand / petty)</option></select></label>
          <label>Name<input value={f.name} onChange={set('name')} required placeholder="e.g. Bank Alfalah Current" /></label>
          {f.kind === 'bank' && <><label>Bank<input value={f.bank_name} onChange={set('bank_name')} /></label><label>Account no.<input value={f.account_no} onChange={set('account_no')} /></label></>}
          <label>Opening balance (Rs)<input type="number" step="any" min="0" value={f.opening} onChange={set('opening')} /></label>
        </div>
        <p className="muted small" style={{ margin: 0 }}>The opening balance is posted once. After that, the balance changes only through receipts, payments and transfers.</p>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save account</button></div>
      </form>
    </Modal>
  )
}
