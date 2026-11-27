import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import { Tabs, Kpi, useForm, downloadCsv } from '../components/kit'
import { rs, money, fmtDate, today } from '../lib/util'

const TYPES = [['asset', 'Asset'], ['liability', 'Liability'], ['equity', 'Equity'], ['income', 'Income'], ['expense', 'Expense']]
const natural = (a, v) => (['asset', 'expense'].includes(a.type) ? v : -v)
const amt = (v) => (Math.abs(Number(v)) < 0.005 ? '—' : (v < 0 ? '(' : '') + Math.abs(Number(v)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (v < 0 ? ')' : ''))
const SRC = { cash_book: 'Cash book', sales_invoice: 'Sales invoice', supplier_bill: 'Supplier bill', stock_move: 'Stock', cm_cash: 'Client cash', cm_payment: 'Client payment', manual: 'Manual voucher', manual_rev: 'Voucher reversal' }
const srcLabel = (s) => SRC[s] || SRC[s?.replace('_rev', '')] + ' (reversal)' || s

function fyStart(m = 7) { const t = new Date(), y = t.getMonth() + 1 >= m ? t.getFullYear() : t.getFullYear() - 1; return `${y}-${String(m).padStart(2, '0')}-01` }
function Period({ p, setP, single }) {
  const t = today(), mStart = t.slice(0, 8) + '01'
  const lm = new Date(); lm.setDate(0); const lmEnd = lm.toISOString().slice(0, 10), lmStart = lmEnd.slice(0, 8) + '01'
  return (
    <div className="filters">
      {!single && <label className="inl">From <input type="date" value={p.from} onChange={(e) => setP({ ...p, from: e.target.value })} /></label>}
      <label className="inl">{single ? 'As on' : 'To'} <input type="date" value={p.to} onChange={(e) => setP({ ...p, to: e.target.value })} /></label>
      {!single && <>
        <button className="ghost small" onClick={() => setP({ from: mStart, to: t })}>This month</button>
        <button className="ghost small" onClick={() => setP({ from: lmStart, to: lmEnd })}>Last month</button>
        <button className="ghost small" onClick={() => setP({ from: fyStart(), to: t })}>This financial year</button>
      </>}
    </div>
  )
}

export default function Accounts() {
  const { lvl } = useApp()
  const [tab, setTab] = useState('Trial balance')
  const [p, setP] = useState({ from: fyStart(), to: today() })
  const tabs = ['Trial balance', 'Profit & loss', 'Balance sheet', 'Ledger', 'Vouchers', 'Sales tax', 'Bank reconciliation', 'Chart of accounts']
  return (
    <>
      <div className="phead"><div><h1>Accounts</h1><p className="sub">General ledger posted automatically from receipts, payments, invoices, bills, stock and salaries</p></div></div>
      <Tabs list={tabs} on={tab} set={setTab} />
      {['Trial balance', 'Profit & loss', 'Ledger', 'Vouchers', 'Sales tax'].includes(tab) && <Period p={p} setP={setP} />}
      {tab === 'Balance sheet' && <Period p={p} setP={setP} single />}
      {tab === 'Trial balance' && <TrialBalance p={p} />}
      {tab === 'Profit & loss' && <ProfitLoss p={p} />}
      {tab === 'Balance sheet' && <BalanceSheet p={p} />}
      {tab === 'Ledger' && <Ledger p={p} />}
      {tab === 'Vouchers' && <Vouchers p={p} canPost={lvl('accounts') >= 3} />}
      {tab === 'Sales tax' && <SalesTax p={p} />}
      {tab === 'Bank reconciliation' && <BankRec />}
      {tab === 'Chart of accounts' && <Chart canEdit={lvl('accounts') >= 4} />}
    </>
  )
}

function TrialBalance({ p }) {
  const { data, err } = useLoad(() => api.glBalances(p.from, p.to), [p.from, p.to])
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const rows = data.filter((r) => r.opening || r.debit || r.credit || r.closing)
  const dr = rows.reduce((a, r) => a + Math.max(r.closing, 0), 0), cr = rows.reduce((a, r) => a + Math.max(-r.closing, 0), 0)
  return (
    <div className="card scrollx">
      <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Trial balance · {fmtDate(p.from)} to {fmtDate(p.to)}</h2>
        <button className="ghost small" onClick={() => downloadCsv('trial-balance-' + p.to, rows.map((r) => ({ code: r.code, account: r.name, opening: r.opening, debit: r.debit, credit: r.credit, closing_debit: Math.max(r.closing, 0), closing_credit: Math.max(-r.closing, 0) })))}>Download CSV</button></div>
      <table className="tbl">
        <thead><tr><th>Code</th><th>Account</th><th className="num">Opening</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Closing debit</th><th className="num">Closing credit</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.account_id}><td className="mono">{r.code}</td><td>{r.name}<div className="muted small">{r.grp}</div></td><td className="num mono">{amt(r.opening)}</td><td className="num mono">{amt(r.debit)}</td><td className="num mono">{amt(r.credit)}</td>
          <td className="num mono">{r.closing > 0 ? amt(r.closing) : '—'}</td><td className="num mono">{r.closing < 0 ? amt(-r.closing) : '—'}</td></tr>)}</tbody>
        <tfoot><tr><td colSpan="5">Total</td><td className="num mono">{amt(dr)}</td><td className="num mono">{amt(cr)}</td></tr></tfoot>
      </table>
      <p className={'small ' + (Math.abs(dr - cr) < 0.01 ? 'good' : 'bad')}>{Math.abs(dr - cr) < 0.01 ? 'Debits equal credits. The books balance.' : 'Difference ' + amt(dr - cr) + ' — check the suspense account.'}</p>
    </div>
  )
}

const plGroups = (data) => {
  const g = (grp) => data.filter((r) => r.grp === grp && (r.type === 'income' || r.type === 'expense')).map((r) => ({ ...r, v: r.type === 'income' ? r.credit - r.debit : r.debit - r.credit })).filter((r) => Math.abs(r.v) > 0.004)
  const rev = g('Revenue'), cos = g('Cost of sales'), opx = g('Operating expenses'), oth = g('Other income')
  const extra = data.filter((r) => (r.type === 'income' || r.type === 'expense') && !['Revenue', 'Cost of sales', 'Operating expenses', 'Other income'].includes(r.grp)).map((r) => ({ ...r, v: r.type === 'income' ? r.credit - r.debit : r.debit - r.credit })).filter((r) => Math.abs(r.v) > 0.004)
  const s = (a) => a.reduce((x, r) => x + r.v, 0)
  const gp = s(rev) - s(cos), np = gp - s(opx) - s(extra.filter((r) => r.type === 'expense')) + s(oth) + s(extra.filter((r) => r.type === 'income'))
  return { rev, cos, opx, oth, extra, s, gp, np }
}

function ProfitLoss({ p }) {
  const { data, err } = useLoad(() => api.glBalances(p.from, p.to), [p.from, p.to])
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const { rev, cos, opx, oth, extra, s, gp, np } = plGroups(data)
  const Sec = ({ t, rows }) => <>{rows.length > 0 && <><tr className="sect"><td colSpan="2">{t}</td></tr>{rows.map((r) => <tr key={r.account_id}><td style={{ paddingLeft: 22 }}>{r.name}</td><td className="num mono">{amt(r.v)}</td></tr>)}</>}</>
  return (
    <>
      <div className="kpis">
        <Kpi label="Revenue" value={money(s(rev))} /><Kpi label="Gross profit" value={money(gp)} sub={s(rev) ? Math.round((100 * gp) / s(rev)) + '% margin' : ''} tone={gp < 0 ? 'bad' : 'good'} />
        <Kpi label="Expenses" value={money(s(opx))} /><Kpi label="Net profit" value={money(np)} tone={np < 0 ? 'bad' : 'good'} sub={fmtDate(p.from) + ' to ' + fmtDate(p.to)} />
      </div>
      <div className="card scrollx" style={{ maxWidth: 760 }}>
        <h2>Profit and loss · {fmtDate(p.from)} to {fmtDate(p.to)}</h2>
        <table className="tbl stmt"><tbody>
          <Sec t="Revenue" rows={rev} /><tr className="tot"><td>Total revenue</td><td className="num mono">{amt(s(rev))}</td></tr>
          <Sec t="Cost of sales" rows={cos} /><tr className="tot"><td>Gross profit</td><td className="num mono">{amt(gp)}</td></tr>
          <Sec t="Operating expenses" rows={opx} /><Sec t="Other" rows={extra} /><Sec t="Other income" rows={oth} />
          <tr className="grand"><td>Net {np < 0 ? 'loss' : 'profit'}</td><td className="num mono">{amt(np)}</td></tr>
        </tbody></table>
        <p className="small muted">Cost of goods sold is taken at average purchase / landed cost when goods are delivered. Material issued to sites is shown as material used.</p>
      </div>
    </>
  )
}

function BalanceSheet({ p }) {
  const { data, err } = useLoad(() => api.glBalances('1900-01-01', p.to), [p.to])
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const side = (type) => data.filter((r) => r.type === type && Math.abs(r.closing) > 0.004).map((r) => ({ ...r, v: natural(r, r.closing) }))
  const assets = side('asset'), liab = side('liability'), eq = side('equity')
  const profit = data.filter((r) => ['income', 'expense'].includes(r.type)).reduce((a, r) => a - r.closing, 0)
  const sum = (a) => a.reduce((x, r) => x + r.v, 0)
  const grps = (rows) => [...new Set(rows.map((r) => r.grp))].map((g) => [g, rows.filter((r) => r.grp === g)])
  const L = sum(liab) + sum(eq) + profit
  const Block = ({ t, rows, extra }) => <><tr className="sect"><td colSpan="2">{t}</td></tr>{grps(rows).map(([g, rs2]) => [<tr key={g} className="sub"><td colSpan="2">{g}</td></tr>, ...rs2.map((r) => <tr key={r.account_id}><td style={{ paddingLeft: 22 }}>{r.name}</td><td className="num mono">{amt(r.v)}</td></tr>)])}{extra}</>
  return (
    <div className="card scrollx" style={{ maxWidth: 760 }}>
      <h2>Balance sheet as on {fmtDate(p.to)}</h2>
      <table className="tbl stmt"><tbody>
        <Block t="Assets" rows={assets} /><tr className="tot"><td>Total assets</td><td className="num mono">{amt(sum(assets))}</td></tr>
        <Block t="Liabilities" rows={liab} /><tr className="tot"><td>Total liabilities</td><td className="num mono">{amt(sum(liab))}</td></tr>
        <Block t="Equity" rows={eq} extra={<tr><td style={{ paddingLeft: 22 }}>Profit / (loss) to date</td><td className="num mono">{amt(profit)}</td></tr>} />
        <tr className="grand"><td>Total liabilities and equity</td><td className="num mono">{amt(L)}</td></tr>
      </tbody></table>
      <p className={'small ' + (Math.abs(sum(assets) - L) < 0.01 ? 'good' : 'bad')}>{Math.abs(sum(assets) - L) < 0.01 ? 'Assets equal liabilities plus equity.' : 'Difference ' + amt(sum(assets) - L)}</p>
    </div>
  )
}

function Ledger({ p }) {
  const { data: acc } = useLoad(() => api.glAccounts())
  const [a, setA] = useState('')
  const { data, err } = useLoad(() => (a ? api.glLedger(a, p.from, p.to) : Promise.resolve([])), [a, p.from, p.to])
  if (!acc) return <Loading />
  const A = acc.find((x) => String(x.id) === String(a))
  return (
    <div className="card scrollx">
      <div className="filters"><select value={a} onChange={(e) => setA(e.target.value)} style={{ minWidth: 300 }}><option value="">Choose an account</option>{acc.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}</select>
        {data?.length > 0 && <button className="ghost small" onClick={() => downloadCsv('ledger-' + A.code, data.map((r) => ({ date: r.jv_date, voucher: r.jv_no, narration: r.narration, party: r.party, debit: r.debit, credit: r.credit, balance: r.balance })))}>Download CSV</button>}</div>
      {err && <Err msg={err} />}
      {A && data && <table className="tbl">
        <thead><tr><th>Date</th><th>Voucher</th><th>Details</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Balance</th></tr></thead>
        <tbody>
          <tr className="sub"><td colSpan="5">Opening balance</td><td className="num mono">{amt(data.length ? data[0].balance - data[0].debit + data[0].credit : 0)}</td></tr>
          {data.map((r) => <tr key={r.line_id}><td className="nowrap">{fmtDate(r.jv_date)}</td><td className="mono small">{r.jv_no}</td><td>{r.narration}{(r.party || r.memo) && <div className="muted small">{[r.party, r.memo].filter(Boolean).join(' · ')}</div>}</td>
            <td className="num mono">{amt(r.debit)}</td><td className="num mono">{amt(r.credit)}</td><td className="num mono">{amt(r.balance)}</td></tr>)}
          {data.length === 0 && <tr><td colSpan="6" className="muted pad">No entries in this period</td></tr>}
        </tbody>
      </table>}
      {A && <p className="small muted">Positive balance = debit. For liabilities, equity and income a credit balance shows in brackets.</p>}
    </div>
  )
}

function Vouchers({ p, canPost }) {
  const { refresh } = useApp()
  const { data, err } = useLoad(() => api.listJournal(p.from, p.to), [p.from, p.to])
  const [open, setOpen] = useState({})
  const [form, setForm] = useState(false)
  const [src, setSrc] = useState('')
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const rows = data.filter((j) => !src || (src === 'manual' ? j.kind === 'manual' : j.source.replace('_rev', '') === src))
  return (
    <>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <div className="filters">
        <select value={src} onChange={(e) => setSrc(e.target.value)}><option value="">All entries</option><option value="manual">Manual vouchers</option>{Object.entries(SRC).filter(([k]) => !k.startsWith('manual')).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <span className="grow" />{canPost && <button className="primary" onClick={() => setForm(true)}>New journal voucher</button>}
      </div>
      <div className="card scrollx"><table className="tbl">
        <thead><tr><th>Date</th><th>Voucher</th><th>Source</th><th>Narration</th><th className="num">Amount</th><th /></tr></thead>
        <tbody>{rows.slice(0, 400).map((j) => {
          const tot = j.lines.reduce((a, l) => a + Number(l.debit), 0)
          return [<tr key={j.id} onClick={() => setOpen({ ...open, [j.id]: !open[j.id] })} style={{ cursor: 'pointer' }} className={j.status === 'cancelled' ? 'off' : ''}>
            <td className="nowrap">{fmtDate(j.jv_date)}</td><td className="mono small">{j.jv_no}</td><td className="small">{srcLabel(j.source)}</td><td>{j.narration}</td><td className="num mono">{amt(tot)}</td>
            <td className="nowrap">{j.kind === 'manual' && j.source === 'manual' && j.status === 'posted' && canPost && <button className="ghost small" onClick={async (e) => { e.stopPropagation(); const n = await ask('Reason for cancelling ' + j.jv_no); if (n?.trim()) { try { await api.cancelManualJV(j.id, n); setMsg('Voucher cancelled with a reversing entry.'); refresh() } catch (x) { setMsg('Error: ' + x.message) } } }}>Cancel</button>}{j.status === 'cancelled' && <span className="chip gray">Cancelled</span>}</td></tr>,
          open[j.id] && <tr key={j.id + 'l'} className="sub"><td colSpan="6"><table className="tbl inner"><tbody>{j.lines.map((l, k) => <tr key={k}><td className="mono small">{l.account?.code}</td><td>{l.account?.name}{(l.party || l.memo) && <span className="muted small"> · {[l.party, l.memo].filter(Boolean).join(' · ')}</span>}</td><td className="num mono">{Number(l.debit) ? amt(l.debit) : ''}</td><td className="num mono">{Number(l.credit) ? amt(l.credit) : ''}</td></tr>)}</tbody></table></td></tr>]
        })}{rows.length === 0 && <tr><td colSpan="6" className="muted pad">No entries in this period</td></tr>}</tbody>
      </table>{rows.length > 400 && <p className="small muted">Showing the latest 400. Narrow the dates to see more.</p>}</div>
      {form && <JVForm onClose={() => setForm(false)} onDone={() => { setForm(false); setMsg('Journal voucher posted.'); refresh() }} />}
    </>
  )
}

function JVForm({ onClose, onDone }) {
  const { data: acc } = useLoad(() => api.glAccounts())
  const [f, set] = useForm({ jv_date: today(), narration: '' })
  const [lines, setLines] = useState([{ account_id: '', debit: '', credit: '', party: '' }, { account_id: '', debit: '', credit: '', party: '' }])
  const [err, setErr] = useState('')
  if (!acc) return <Modal title="Journal voucher" onClose={onClose}><Loading /></Modal>
  const ch = (i, k, v) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  const dr = lines.reduce((a, l) => a + (Number(l.debit) || 0), 0), cr = lines.reduce((a, l) => a + (Number(l.credit) || 0), 0)
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.postManualJV({ ...f, lines }); onDone() } catch (x) { setErr(x.message) } }
  return (
    <Modal title="New journal voucher" onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3"><label>Date<input type="date" value={f.jv_date} onChange={set('jv_date')} max={today()} /></label><label className="wide2">Narration (why)<input value={f.narration} onChange={set('narration')} required placeholder="e.g. Depreciation for October, correction of …" /></label></div>
        <div className="lines-ed"><table className="tbl"><thead><tr><th>Account</th><th>Party / note</th><th className="num">Debit</th><th className="num">Credit</th><th /></tr></thead>
          <tbody>{lines.map((l, i) => <tr key={i}>
            <td><select value={l.account_id} onChange={(e) => ch(i, 'account_id', e.target.value)}><option value="">Choose</option>{acc.filter((a) => a.active && !a.cash_account_id).map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></td>
            <td><input value={l.party} onChange={(e) => ch(i, 'party', e.target.value)} /></td>
            <td><input type="number" step="any" min="0" value={l.debit} onChange={(e) => ch(i, 'debit', e.target.value)} style={{ width: 120 }} /></td>
            <td><input type="number" step="any" min="0" value={l.credit} onChange={(e) => ch(i, 'credit', e.target.value)} style={{ width: 120 }} /></td>
            <td>{lines.length > 2 && <button type="button" className="ghost small" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove</button>}</td></tr>)}</tbody>
          <tfoot><tr><td colSpan="2">Total</td><td className="num mono">{amt(dr)}</td><td className="num mono">{amt(cr)}</td><td /></tr></tfoot></table>
          <button type="button" className="secondary small" onClick={() => setLines([...lines, { account_id: '', debit: '', credit: '', party: '' }])}>Add line</button></div>
        <p className={'small ' + (Math.abs(dr - cr) < 0.005 && dr > 0 ? 'good' : 'bad')}>{Math.abs(dr - cr) < 0.005 && dr > 0 ? 'Balanced' : 'Difference ' + amt(dr - cr)}</p>
        <p className="small muted">Cash and bank accounts are not in this list: money moves only through the cash book. Use vouchers for adjustments such as depreciation, accruals and corrections.</p>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Post voucher</button></div>
      </form>
    </Modal>
  )
}

function SalesTax({ p }) {
  const { data, err } = useLoad(() => api.taxSummary(p.from, p.to), [p.from, p.to])
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const v = (k) => Number(data.find((x) => x.k === k)?.amount || 0)
  const net = v('output_tax') - v('input_tax_local') - v('input_tax_import')
  return (
    <div className="card" style={{ maxWidth: 680 }}>
      <h2>Sales tax summary · {fmtDate(p.from)} to {fmtDate(p.to)}</h2>
      <table className="tbl stmt"><tbody>
        {data.map((x) => <tr key={x.k}><td>{x.label}</td><td className="num mono">{amt(x.amount)}</td></tr>)}
        <tr className="grand"><td>{net >= 0 ? 'Net sales tax payable' : 'Input tax carried forward'}</td><td className="num mono">{amt(Math.abs(net))}</td></tr>
      </tbody></table>
      <p className="small muted">Output tax minus input tax (local bills + imports). Check against FBR / PRA rules before filing; some input tax may be inadmissible.</p>
    </div>
  )
}

function BankRec() {
  const { refresh } = useApp()
  const { data: accs } = useLoad(() => api.cashAccounts())
  const [a, setA] = useState('')
  const { data, err } = useLoad(() => (a ? api.bankLines(a) : Promise.resolve([])), [a])
  const [sel, setSel] = useState({})
  const [d, setD] = useState(today())
  const [stmt, setStmt] = useState('')
  const [show, setShow] = useState('open')
  const [msg, setMsg] = useState('')
  if (!accs) return <Loading />
  const banks = accs.filter((x) => x.kind === 'bank')
  const book = (data || []).reduce((s, b) => s + Number(b.amount), 0)
  const unc = (data || []).filter((b) => !b.cleared_date)
  const cleared = book - unc.reduce((s, b) => s + Number(b.amount), 0)
  const ids = Object.keys(sel).filter((k) => sel[k]).map(Number)
  const run = async (fn, ok) => { setMsg(''); try { await fn(); setSel({}); setMsg(ok); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  const rows = (data || []).filter((b) => (show === 'open' ? !b.cleared_date : true))
  return (
    <>
      <div className="filters">
        <select value={a} onChange={(e) => { setA(e.target.value); setSel({}) }}><option value="">Choose bank account</option>{banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        <label className="inl">Bank statement balance <input type="number" step="any" value={stmt} onChange={(e) => setStmt(e.target.value)} style={{ width: 150 }} /></label>
        <select value={show} onChange={(e) => setShow(e.target.value)}><option value="open">Not yet on statement</option><option value="all">All lines</option></select>
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      {err && <Err msg={err} />}
      {a && data && <>
        <div className="kpis">
          <Kpi label="Balance as per books" value={money(book)} /><Kpi label="Cleared on statement" value={money(cleared)} sub={`${(data || []).length - unc.length} lines ticked`} />
          <Kpi label="Not yet on statement" value={money(book - cleared)} sub={`${unc.length} lines`} tone={unc.length ? 'warn' : ''} />
          {stmt !== '' && <Kpi label="Difference with statement" value={money(Number(stmt) - cleared)} tone={Math.abs(Number(stmt) - cleared) < 0.01 ? 'good' : 'bad'} sub={Math.abs(Number(stmt) - cleared) < 0.01 ? 'reconciled' : 'statement minus cleared'} />}
        </div>
        <div className="card scrollx">
          <div className="filters"><label className="inl">Cleared on <input type="date" value={d} onChange={(e) => setD(e.target.value)} /></label>
            <button className="primary small" disabled={!ids.length} onClick={() => run(() => api.bankClear(ids, d), ids.length + ' line(s) marked as on the statement.')}>Mark {ids.length || ''} as on statement</button>
            <button className="ghost small" disabled={!ids.length} onClick={() => run(() => api.bankUnclear(ids), 'Unmarked.')}>Unmark</button></div>
          <table className="tbl"><thead><tr><th /><th>Date</th><th>Doc</th><th>Party / details</th><th className="num">In</th><th className="num">Out</th><th>On statement</th></tr></thead>
            <tbody>{rows.map((b) => <tr key={b.id}><td><input type="checkbox" checked={!!sel[b.id]} onChange={(e) => setSel({ ...sel, [b.id]: e.target.checked })} /></td>
              <td className="nowrap">{fmtDate(b.txn_date)}</td><td className="mono small">{b.doc_no}</td><td>{b.party}<div className="muted small">{b.description}</div></td>
              <td className="num mono">{b.amount > 0 ? money(b.amount) : ''}</td><td className="num mono">{b.amount < 0 ? money(-b.amount) : ''}</td><td className="small">{b.cleared_date ? fmtDate(b.cleared_date) : '—'}</td></tr>)}
              {rows.length === 0 && <tr><td colSpan="7" className="muted pad">Everything is reconciled</td></tr>}</tbody></table>
        </div>
      </>}
    </>
  )
}

function Chart({ canEdit }) {
  const { refresh } = useApp()
  const { data, err } = useLoad(() => api.glAccounts())
  const { data: S } = useLoad(() => api.accountsSettings())
  const [edit, setEdit] = useState(null)
  const [msg, setMsg] = useState('')
  const [lock, setLock] = useState(null)
  if (err) return <Err msg={err} />
  if (!data || !S) return <Loading />
  const run = async (fn, ok) => { setMsg(''); try { await fn(); setEdit(null); setMsg(ok); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  return (
    <>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <div className="card"><div className="filters" style={{ marginBottom: 0 }}>
        <label className="inl">Books locked up to <input type="date" value={lock ?? S.lock_date ?? ''} disabled={!canEdit} onChange={(e) => setLock(e.target.value)} /></label>
        {canEdit && <button className="secondary small" onClick={() => run(() => api.saveAccountsSettings({ ...S, lock_date: lock || null }), 'Lock date saved.')}>Save lock date</button>}
        <span className="muted small">No manual voucher can be dated on or before this date.</span><span className="grow" />
        {canEdit && <button className="primary" onClick={() => setEdit({ type: 'expense' })}>Add account</button>}
      </div></div>
      <div className="card scrollx"><table className="tbl">
        <thead><tr><th>Code</th><th>Account</th><th>Type</th><th>Group</th><th>Use</th></tr></thead>
        <tbody>{data.map((a) => <tr key={a.id} className={a.active ? '' : 'off'} onClick={() => canEdit && !a.cash_account_id && setEdit(a)} style={{ cursor: canEdit && !a.cash_account_id ? 'pointer' : 'default' }}>
          <td className="mono">{a.code}</td><td>{a.name}</td><td>{TYPES.find((t) => t[0] === a.type)?.[1]}</td><td>{a.grp}</td>
          <td className="small muted">{a.cash_account_id ? 'Cash / bank (from Office Cash & Bank)' : a.sys_key ? 'Automatic postings' : 'Manual vouchers'}</td></tr>)}</tbody>
      </table></div>
      {edit && <AccForm a={edit} onClose={() => setEdit(null)} onSave={(p) => run(() => api.saveGlAccount(p), 'Account saved.')} />}
    </>
  )
}

function AccForm({ a, onClose, onSave }) {
  const [f, set] = useForm({ code: '', name: '', type: 'expense', grp: '', active: true, ...Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v ?? ''])) })
  const G = { asset: ['Current assets', 'Fixed assets', 'Cash and bank'], liability: ['Current liabilities', 'Long-term liabilities'], equity: ['Equity'], income: ['Revenue', 'Other income'], expense: ['Cost of sales', 'Operating expenses'] }
  return (
    <Modal title={a.id ? a.code + ' · ' + a.name : 'Add account'} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onSave({ ...f, id: a.id }) }}>
        <div className="grid3">
          <label>Code<input value={f.code} onChange={set('code')} required /></label>
          <label className="wide2">Name<input value={f.name} onChange={set('name')} required /></label>
          <label>Type<select value={f.type} onChange={set('type')} disabled={!!a.sys_key}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Report group<select value={f.grp} onChange={set('grp')}><option value="">Choose</option>{(G[f.type] || []).map((g) => <option key={g}>{g}</option>)}</select></label>
        </div>
        {a.id && !a.sys_key && <label className="chk"><input type="checkbox" checked={!!f.active} onChange={set('active')} /> Active</label>}
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save</button></div>
      </form>
    </Modal>
  )
}
