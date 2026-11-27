import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err } from '../components/ui'
import { Kpi, Tabs, downloadCsv } from '../components/kit'
import { BarChart, HBars } from './cm/common'
import { money, rs, fmtDate, fmtDT, today } from '../lib/util'
import { PRJST } from './Projects'
import { INVST } from './Sales'

const mon = (m) => new Date(m + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'short' })
const KIND = { document: 'Document', asset: 'Asset', guarantee: 'Guarantee', tender: 'Tender', milestone: 'Project', import: 'Import', gate_pass: 'Gate pass' }

export default function Ceo() {
  const nav = useNavigate()
  const { refresh } = useApp()
  const { data: d, err } = useLoad(() => api.ceoDashboard())
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!d) return <Loading />
  const run = async () => { setMsg(''); try { const n = await api.runDailyAlerts(); setMsg(n ? `${n} alert(s) sent to the responsible people.` : 'All of today\'s alerts were already sent.'); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  const chg = d.sales_last_month ? Math.round((100 * (d.sales_month - d.sales_last_month)) / d.sales_last_month) : null
  return (
    <>
      <div className="phead">
        <div><h1>Company dashboard</h1><p className="sub">The whole company on one screen · {fmtDT(d.as_of)}</p></div>
        <div className="row"><button className="secondary" onClick={run}>Send today's alerts</button><button className="ghost" onClick={() => refresh()}>Refresh</button></div>
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <div className="kpis">
        <Kpi label="Cash and bank" value={money(d.cash_total)} sub={`client cash box ${money(d.client_box)}`} onClick={() => nav('/cash')} />
        <Kpi label="Customers owe us" value={money(Number(d.receivable) + Number(d.cm_dues))} sub={`overdue ${money(d.receivable_overdue)} · client dues ${money(d.cm_dues)}`} tone={d.receivable_overdue > 0 ? 'bad' : ''} onClick={() => nav('/sales')} />
        <Kpi label="We owe suppliers" value={money(d.payable)} sub={`overdue ${money(d.payable_overdue)}`} tone={d.payable_overdue > 0 ? 'warn' : ''} onClick={() => nav('/payables')} />
        <Kpi label="Profit this month" value={money(d.profit_month)} sub={`financial year ${money(d.profit_fy)}`} tone={d.profit_month < 0 ? 'bad' : 'good'} onClick={() => nav('/accounts')} />
      </div>
      <div className="kpis">
        <Kpi label="Sales this month" value={money(d.sales_month)} sub={chg === null ? `client collections ${money(d.cm_collected_month)}` : `${chg >= 0 ? '+' : ''}${chg}% vs last month`} />
        <Kpi label="Stock value" value={money(d.stock_value)} sub={`${d.low_stock} item(s) below minimum`} tone={d.low_stock ? 'warn' : ''} onClick={() => nav('/stock')} />
        <Kpi label="Open complaints" value={d.open_complaints} sub={`${d.complaints_today} today · ${d.warranty_expiring} warranties end in 30 days`} tone={d.open_complaints > 10 ? 'warn' : ''} onClick={() => nav('/cm-complaints')} />
        <Kpi label="Sales pipeline" value={money(d.pipeline_value)} sub={`${d.leads_open} open leads · ${d.hot_leads} hot · ${d.quotes_pending} quotes waiting`} onClick={() => nav('/leads')} />
      </div>
      <div className="cmgrid">
        <div className="card scrollx"><h2>Sales, purchases and client collections · 12 months</h2>
          <BarChart data={d.trend.map((t) => ({ ...t, label: mon(t.month) }))} series={[{ key: 'sales', label: 'Sales (invoices, excl. tax)', cls: 's1' }, { key: 'purchases', label: 'Purchases and imports', cls: 's2' }, { key: 'cm', label: 'Client Management collections', cls: 'sg' }]} fmt={(v) => rs(v)} />
        </div>
        <div className="card"><h2>Needs attention (next 14 days)</h2>
          {d.alerts.length ? <table className="tbl"><tbody>{d.alerts.map((a, i) => <tr key={i} onClick={() => nav(a.link)} style={{ cursor: 'pointer' }}>
            <td className="small muted nowrap">{KIND[a.kind]}</td><td>{a.title}{a.detail && <div className="small muted">{a.detail}</div>}</td>
            <td className={'nowrap small ' + (a.days < 0 ? 'bad' : a.days <= 3 ? 'warnc' : '')}>{a.days < 0 ? `${-a.days}d over` : a.days === 0 ? 'today' : `${a.days}d`}</td></tr>)}</tbody></table> : <p className="muted">Nothing due. All clear.</p>}
        </div>
      </div>
      <div className="cols2">
        <div className="card"><h2>Cash and bank</h2><HBars rows={d.cash.map((c) => ({ label: c.name, value: Math.max(c.balance, 0) }))} fmt={(v) => money(v)} />
          {Number(d.staff_floats) > 0 && <p className="small muted">Cash with field staff (floats and collections): {money(d.staff_floats)}</p>}
          {Number(d.claims_to_pay) > 0 && <p className="small warnc">Approved expense claims waiting to be paid: {money(d.claims_to_pay)}</p>}</div>
        <div className="card"><h2>Stock value by store</h2><HBars rows={d.stock.map((s) => ({ label: s.store, value: s.value }))} fmt={(v) => money(v)} />
          {d.gate_pass_overdue > 0 && <p className="small bad">{d.gate_pass_overdue} returnable gate pass(es) overdue</p>}</div>
      </div>
      <div className="card scrollx"><div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Projects</h2><Link to="/projects" className="small">All projects</Link></div>
        <table className="tbl"><thead><tr><th>Project</th><th className="num">Value</th><th>Progress</th><th className="num">Cost so far</th><th className="num">Expected profit</th><th>Finish</th><th>Status</th></tr></thead>
          <tbody>{d.projects.map((p) => <tr key={p.id} onClick={() => nav('/projects/' + p.id)} style={{ cursor: 'pointer' }}><td><b className="mono">{p.code}</b><div className="small">{p.name}</div></td><td className="num mono">{money(p.value)}</td>
            <td style={{ minWidth: 120 }}><div className="pbar"><span style={{ width: (p.progress || 0) + '%' }} /></div><span className="small muted">{p.progress || 0}%</span></td><td className="num mono">{money(p.cost)}</td>
            <td className={'num mono' + (p.profit_expected < 0 ? ' bad' : '')}>{money(p.profit_expected)}</td><td className={'nowrap' + (p.end_date && p.end_date < today() ? ' bad' : '')}>{fmtDate(p.end_date)}</td><td><span className={'chip ' + PRJST[p.status][1]}>{PRJST[p.status][0]}</span></td></tr>)}
            {d.projects.length === 0 && <tr><td colSpan="7" className="muted pad">No live projects</td></tr>}</tbody></table></div>
      <div className="kpis">
        <Kpi label="Tenders" value={d.tenders_open} sub={`${d.tenders_due} due in 7 days · win rate ${d.tender_win_rate ?? '—'}%`} tone={d.tenders_due ? 'warn' : ''} onClick={() => nav('/tenders')} />
        <Kpi label="Imports" value={Number(d.imports_transit) + Number(d.imports_port)} sub={`${d.imports_transit} on the way · ${d.imports_port} at port`} tone={d.imports_port ? 'warn' : ''} onClick={() => nav('/import')} />
        <Kpi label="People" value={d.employees} sub={`${d.present_today} present today · last payroll ${money(d.payroll_last)}`} />
        <Kpi label="Client Management" value={d.clients_in_service} sub="sites in service" onClick={() => nav('/cm')} />
      </div>
    </>
  )
}

const REPORTS = [
  ['sales', 'Sales register', 'Invoices with tax, paid and balance'],
  ['purchases', 'Purchase register', 'Supplier bills with tax and status'],
  ['stock', 'Stock valuation', 'Quantity × average cost, by store'],
  ['receivables', 'Receivables ageing', 'Who owes us and how old'],
  ['payables', 'Payables ageing', 'What we owe suppliers'],
  ['expenses', 'Expenses by category', 'Expense claims, month-wise'],
  ['projects', 'Project profitability', 'Value, cost, billed, profit'],
  ['imports', 'Import files and landed cost', 'Invoice, costs, status'],
  ['tenders', 'Tender win / loss', 'Bids, results and competitor rates'],
]

export function Reports() {
  const [r, setR] = useState('sales')
  const [p, setP] = useState({ from: today().slice(0, 8) + '01', to: today() })
  return (
    <>
      <div className="phead"><div><h1>Reports</h1><p className="sub">Every report can be downloaded as CSV (opens in Excel). Financial statements are in Accounts.</p></div><Link className="btn secondary" to="/accounts">Profit &amp; loss, balance sheet</Link></div>
      <Tabs list={REPORTS.map((x) => x[1])} on={REPORTS.find((x) => x[0] === r)[1]} set={(l) => setR(REPORTS.find((x) => x[1] === l)[0])} />
      <p className="small muted">{REPORTS.find((x) => x[0] === r)[2]}</p>
      {['sales', 'purchases', 'expenses'].includes(r) && <div className="filters"><label className="inl">From <input type="date" value={p.from} onChange={(e) => setP({ ...p, from: e.target.value })} /></label><label className="inl">To <input type="date" value={p.to} onChange={(e) => setP({ ...p, to: e.target.value })} /></label></div>}
      <Report key={r} r={r} p={p} />
    </>
  )
}

function Report({ r, p }) {
  const nav = useNavigate()
  const loaders = { sales: () => api.listInvoices(), purchases: () => api.listBills(), stock: () => api.stockValuation(), receivables: () => api.salesReceivables(), payables: () => api.payables(),
    expenses: () => api.listExpenses(), projects: () => api.listProjects(), imports: () => api.listImports(), tenders: () => api.listTenders() }
  const { data, err } = useLoad(loaders[r], [r])
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const inP = (d) => d >= p.from && d <= p.to
  let cols = [], rows = [], foot = null, click = null
  if (r === 'sales') {
    rows = data.filter((i) => i.status !== 'cancelled' && inP(i.inv_date)).map((i) => ({ id: i.id, Invoice: i.inv_no, Date: fmtDate(i.inv_date), Customer: i.company?.name, 'Value excl. tax': Number(i.subtotal) - Number(i.discount_amount), 'Sales tax': Number(i.tax_amount), Total: Number(i.total), Balance: Number(i.balance), Status: INVST[i.status]?.[0] }))
    click = (x) => nav('/invoices/' + x.id)
  } else if (r === 'purchases') {
    rows = data.filter((b) => !['cancelled', 'rejected'].includes(b.status) && inP(b.bill_date)).map((b) => ({ id: b.id, Bill: b.bill_no, Date: fmtDate(b.bill_date), Supplier: b.supplier?.name, 'Supplier invoice': b.supplier_invoice, 'Value excl. tax': Number(b.subtotal), Tax: Number(b.tax_amount), Total: Number(b.total), Status: b.status }))
  } else if (r === 'stock') {
    rows = data.map((s) => ({ Store: s.store, Code: s.item_code, Item: s.item, Qty: Number(s.qty), Unit: s.unit, 'Average cost': Number(s.avg_cost), Value: Number(s.value) }))
  } else if (r === 'receivables') {
    rows = data.map((x) => ({ id: x.invoice_id, Invoice: x.inv_no, Customer: x.company, Due: fmtDate(x.due_date), Total: Number(x.total), Paid: Number(x.paid), Balance: Number(x.balance), 'Days overdue': x.days_overdue })); click = (x) => nav('/invoices/' + x.id)
  } else if (r === 'payables') {
    rows = data.map((x) => ({ Bill: x.bill_no, Supplier: x.supplier, 'Supplier invoice': x.supplier_invoice, Due: fmtDate(x.due_date), Total: Number(x.total), Paid: Number(x.paid), Balance: Number(x.balance), 'Days overdue': x.days_overdue }))
  } else if (r === 'expenses') {
    const by = {}
    data.filter((e) => ['approved', 'paid'].includes(e.status) && inP(e.claim_date)).forEach((e) => { by[e.category] = by[e.category] || { Category: e.category, Claims: 0, Paid: 0, 'Approved, not paid': 0 }; by[e.category].Claims += 1; by[e.category][e.status === 'paid' ? 'Paid' : 'Approved, not paid'] += Number(e.amount) })
    rows = Object.values(by).sort((a, b) => b.Paid - a.Paid)
  } else if (r === 'projects') {
    rows = data.filter((x) => x.summary).map((x) => ({ id: x.id, Project: x.code, Client: x.company?.name, Status: PRJST[x.status][0], Value: Number(x.value), 'Progress %': x.summary.progress, Cost: Number(x.summary.cost), Billed: Number(x.summary.invoiced), Received: Number(x.summary.received), 'Expected profit': Number(x.summary.profit_expected) }))
    click = (x) => nav('/projects/' + x.id)
  } else if (r === 'imports') {
    rows = data.map((f) => ({ id: f.id, File: f.imp_no, Supplier: f.supplier?.name, PI: f.pi_no, Currency: f.currency, 'Invoice (FC)': Number(f.fc_total), Rate: Number(f.fx_rate), 'Costs (Rs)': Number(f.cost_total), Unpaid: Number(f.unpaid), Status: f.status })); click = (x) => nav('/import/' + x.id)
  } else if (r === 'tenders') {
    rows = data.map((t) => ({ Tender: t.title, Organization: t.organization, Deadline: fmtDate(t.deadline), 'Our bid': t.bid_amount ? Number(t.bid_amount) : '', Status: t.status, Winner: t.winner || '', 'Winning amount': t.winning_amount ? Number(t.winning_amount) : '', Rank: t.our_rank || '' }))
  }
  cols = rows.length ? Object.keys(rows[0]).filter((k) => k !== 'id') : []
  const numCols = cols.filter((c) => rows.some((x) => typeof x[c] === 'number'))
  foot = numCols.filter((c) => !['Qty', 'Average cost', 'Rate', 'Progress %', 'Days overdue', 'Claims', 'Rank'].includes(c))
  return (
    <div className="card scrollx">
      <div className="row" style={{ justifyContent: 'space-between' }}><span className="small muted">{rows.length} row(s)</span>
        {rows.length > 0 && <button className="ghost small" onClick={() => downloadCsv(r + '-' + today(), rows.map(({ id, ...x }) => x))}>Download CSV</button>}</div>
      <table className="tbl"><thead><tr>{cols.map((c) => <th key={c} className={numCols.includes(c) ? 'num' : ''}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((x, i) => <tr key={i} onClick={() => click && click(x)} style={{ cursor: click ? 'pointer' : 'default' }}>{cols.map((c) => <td key={c} className={numCols.includes(c) ? 'num mono' : ''}>{typeof x[c] === 'number' && !['Qty', 'Rate', 'Progress %', 'Days overdue', 'Claims', 'Rank'].includes(c) ? money(x[c]) : x[c]}</td>)}</tr>)}
          {rows.length === 0 && <tr><td className="muted pad">Nothing in this report</td></tr>}</tbody>
        {rows.length > 0 && foot.length > 0 && <tfoot><tr>{cols.map((c, k) => <td key={c} className={numCols.includes(c) ? 'num mono' : ''}>{foot.includes(c) ? money(rows.reduce((a, x) => a + (Number(x[c]) || 0), 0)) : k === 0 ? 'Total' : ''}</td>)}</tr></tfoot>}
      </table>
    </div>
  )
}
