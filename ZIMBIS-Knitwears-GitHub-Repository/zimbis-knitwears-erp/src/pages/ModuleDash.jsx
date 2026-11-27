// One dashboard per module: every tile shows a number, clicking it lists the records behind it,
// clicking a record opens its detail page.
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal } from '../components/ui'
import { money, fmtDate, today } from '../lib/util'

const T = () => today()
const safe = (p) => Promise.resolve().then(p).catch(() => null)
const in7 = () => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
const r = (t, s, link) => ({ t, s, link })
const tile = (label, rows, opts = {}) => ({ label, rows, value: opts.value ?? rows.length, sub: opts.sub, tone: typeof opts.tone === 'function' ? opts.tone(rows) : opts.tone, link: opts.link })

const MODS = {
  store: { title: 'Store dashboard', sub: 'Stock, movements and gate passes', async load() {
    const [S, mv, gp] = await Promise.all([safe(() => api.listStock()), safe(() => api.listMoves()), safe(() => api.listGatePasses())])
    const bal = {}; (S?.balances || []).forEach((b) => (bal[b.item_id] = (bal[b.item_id] || 0) + Number(b.qty)))
    const items = (S?.items || []).filter((i) => i.active !== false)
    const low = items.filter((i) => Number(i.min_level) > 0 && (bal[i.id] || 0) < Number(i.min_level))
    const out0 = items.filter((i) => (bal[i.id] || 0) <= 0)
    const M = (mv || []).filter((m) => m.status !== 'cancelled'), td = M.filter((m) => m.move_date === T())
    const G = gp || [], outR = G.filter((g) => g.returnable && g.status === 'exited'), over = outR.filter((g) => g.expected_return && g.expected_return < T())
    return [
      tile('Items in stock', items.filter((i) => (bal[i.id] || 0) > 0).map((i) => r(i.name, `${bal[i.id]} ${i.unit} · ${i.item_code}`, '/stock')), { sub: `${items.length} items in the list`, link: '/stock' }),
      tile('Below minimum', low.map((i) => r(i.name, `${bal[i.id] || 0} in stock, minimum ${i.min_level}`, '/stock')), { tone: (x) => (x.length ? 'bad' : 'good'), sub: 'order these' }),
      tile('Out of stock', out0.map((i) => r(i.name, i.item_code, '/stock')), { tone: (x) => (x.length ? 'warn' : '') }),
      tile('Movements today', td.map((m) => r(`${m.move_no} · ${m.type}`, [m.party, m.reference, m.project].filter(Boolean).join(' · '), '/moves')), { link: '/moves' }),
      tile('GRN this month', M.filter((m) => m.type === 'in' && m.move_date >= T().slice(0, 8) + '01').map((m) => r(m.move_no, [m.party, m.reference].filter(Boolean).join(' · '), '/moves'))),
      tile('Issues this month', M.filter((m) => m.type === 'out' && m.move_date >= T().slice(0, 8) + '01').map((m) => r(m.move_no, [m.party, m.project].filter(Boolean).join(' · '), '/moves'))),
      tile('Returnable items outside', outR.map((g) => r(g.gp_no, `${g.party || ''} · return ${fmtDate(g.expected_return)}`, '/gatepasses/' + g.id))),
      tile('Gate passes overdue', over.map((g) => r(g.gp_no, `${g.party || ''} · was due ${fmtDate(g.expected_return)}`, '/gatepasses/' + g.id)), { tone: (x) => (x.length ? 'bad' : '') }),
    ] } },
  purchase: { title: 'Purchase dashboard', sub: 'Requests, orders, goods awaited and supplier bills', async load() {
    const [pr, po, bills, pay] = await Promise.all([safe(() => api.listPRs()), safe(() => api.listPOs()), safe(() => api.listBills()), safe(() => api.payables())])
    const P = po || []
    return [
      tile('Requests to approve', (pr || []).filter((x) => x.status === 'pending').map((x) => r(x.pr_no, x.purpose || '', '/purchase')), { tone: (x) => (x.length ? 'warn' : '') }),
      tile('POs waiting approval', P.filter((x) => x.status === 'pending_approval').map((x) => r(x.po_no, `${x.supplier?.name || ''} · ${money(x.total)}`, '/purchase/' + x.id)), { tone: (x) => (x.length ? 'warn' : '') }),
      tile('Goods awaited', P.filter((x) => ['approved', 'sent', 'partial'].includes(x.status)).map((x) => r(x.po_no, `${x.supplier?.name || ''} · expected ${fmtDate(x.expected_date)}`, '/purchase/' + x.id))),
      tile('Late deliveries', P.filter((x) => ['approved', 'sent', 'partial'].includes(x.status) && x.expected_date && x.expected_date < T()).map((x) => r(x.po_no, `${x.supplier?.name || ''} · was due ${fmtDate(x.expected_date)}`, '/purchase/' + x.id)), { tone: (x) => (x.length ? 'bad' : '') }),
      tile('Bills to approve', (bills || []).filter((b) => b.status === 'pending').map((b) => r(b.bill_no, `${b.supplier?.name || ''} · ${money(b.total)}`, '/payables')), { tone: (x) => (x.length ? 'warn' : '') }),
      tile('We owe suppliers', (pay || []).map((b) => r(b.bill_no, `${b.supplier} · ${money(b.balance)}${b.days_overdue ? ' · ' + b.days_overdue + ' days overdue' : ''}`, '/payables')), { value: money((pay || []).reduce((a, b) => a + Number(b.balance), 0)) }),
      tile('Overdue to pay', (pay || []).filter((b) => b.days_overdue > 0).map((b) => r(b.bill_no, `${b.supplier} · ${money(b.balance)}`, '/payables')), { tone: (x) => (x.length ? 'bad' : '') }),
    ] } },
  import: { title: 'Import dashboard', sub: 'Every import file by stage, alerts and unpaid costs', async load() {
    const [F, A] = await Promise.all([safe(() => api.listImports()), safe(() => api.importAlerts())])
    const f = (s) => (F || []).filter((x) => x.status === s).map((x) => r(x.imp_no, `${x.supplier?.name || ''} · PI ${x.pi_no || '—'}`, '/import/' + x.id))
    return [
      tile('PI received', f('pi')), tile('LC / TT done', f('payment')), tile('On the way', f('shipped')), tile('At port', f('arrived'), { tone: (x) => (x.length ? 'warn' : '') }),
      tile('Cleared, to receive', f('cleared')),
      tile('Alerts', (A || []).map((a) => r(`${a.imp_no}: ${a.title}`, fmtDate(a.due), '/import/' + a.import_id)), { tone: (x) => (x.length ? 'bad' : 'good') }),
      tile('Costs unpaid', (F || []).filter((x) => Number(x.unpaid) > 0).map((x) => r(x.imp_no, money(x.unpaid), '/import/' + x.id)), { value: money((F || []).reduce((a, x) => a + Number(x.unpaid || 0), 0)) }),
    ] } },
  sales: { title: 'Sales dashboard', sub: 'Orders, deliveries, invoices and money to collect', async load() {
    const [S, I, R] = await Promise.all([safe(() => api.listSOs()), safe(() => api.listInvoices()), safe(() => api.salesReceivables())])
    const O = (S || []).filter((o) => ['open', 'partial', 'delivered'].includes(o.status))
    const mo = T().slice(0, 8) + '01', inv = (I || []).filter((i) => i.status !== 'cancelled')
    return [
      tile('Open orders', O.map((o) => r(o.so_no, `${o.company?.name || ''} · ${money(o.total)}`, '/sales/' + o.id))),
      tile('To deliver', O.filter((o) => (o.lines || []).some((l) => l.item_id && l.delivered_qty < l.qty)).map((o) => r(o.so_no, o.company?.name, '/sales/' + o.id)), { tone: (x) => (x.length ? 'warn' : '') }),
      tile('Ready to invoice', O.filter((o) => (o.lines || []).some((l) => (l.item_id ? l.delivered_qty : l.qty) > l.invoiced_qty)).map((o) => r(o.so_no, o.company?.name, '/sales/' + o.id))),
      tile('Invoiced this month', inv.filter((i) => i.inv_date >= mo).map((i) => r(i.inv_no, `${i.company?.name || ''} · ${money(i.total)}`, '/invoices/' + i.id)), { value: money(inv.filter((i) => i.inv_date >= mo).reduce((a, i) => a + Number(i.total), 0)) }),
      tile('To collect', (R || []).map((x) => r(x.inv_no, `${x.company} · ${money(x.balance)}`, '/invoices/' + x.invoice_id)), { value: money((R || []).reduce((a, x) => a + Number(x.balance), 0)) }),
      tile('Overdue', (R || []).filter((x) => x.days_overdue > 0).map((x) => r(x.inv_no, `${x.company} · ${money(x.balance)} · ${x.days_overdue} days`, '/invoices/' + x.invoice_id)), { tone: (x) => (x.length ? 'bad' : 'good') }),
    ] } },
  accounts: { title: 'Accounts dashboard', sub: 'Cash and bank, claims, receipts and what is due', async load() {
    const [A, E, Adv, R, P] = await Promise.all([safe(() => api.cashAccounts()), safe(() => api.listExpenses()), safe(() => api.listAdvances()), safe(() => api.salesReceivables()), safe(() => api.payables())])
    return [
      tile('Cash and bank', (A || []).filter((a) => a.active).map((a) => r(a.name, money(a.balance), '/cash')), { value: money((A || []).filter((a) => a.active).reduce((s, a) => s + Number(a.balance || 0), 0)) }),
      tile('Claims to approve', (E || []).filter((c) => c.status === 'submitted').map((c) => r(c.claim_no, `${c.claimant_name || c.who?.full_name || ''} · ${c.category} · ${money(c.amount)}`, '/expenses')), { tone: (x) => (x.length ? 'warn' : '') }),
      tile('Claims to pay', (E || []).filter((c) => c.status === 'approved').map((c) => r(c.claim_no, `${c.pay_to || ''} · ${money(c.amount)}`, '/cash')), { tone: (x) => (x.length ? 'warn' : '') }),
      tile('Advances to pay', (Adv || []).filter((a) => a.status === 'approved').map((a) => r(a.adv_no || 'Advance', `${a.employee?.full_name || ''} · ${money(a.amount)}`, '/cash'))),
      tile('Customers overdue', (R || []).filter((x) => x.days_overdue > 0).map((x) => r(x.inv_no, `${x.company} · ${money(x.balance)}`, '/invoices/' + x.invoice_id)), { tone: (x) => (x.length ? 'bad' : '') }),
      tile('Supplier bills due in 7 days', (P || []).filter((b) => b.due_date && b.due_date <= in7()).map((b) => r(b.bill_no, `${b.supplier} · ${money(b.balance)} · ${fmtDate(b.due_date)}`, '/payables'))),
    ] } },
  hr: { title: 'HR dashboard', sub: 'People, attendance today, advances and documents', async load() {
    const [Em, At, Adv, D, Pr] = await Promise.all([safe(() => api.listEmployees()), safe(() => api.attendanceRange(T(), T())), safe(() => api.listAdvances()), safe(() => api.employeeDocStatus()), safe(() => api.payrollRuns())])
    const act = (Em || []).filter((e) => e.status === 'active'), nm = (id) => (Em || []).find((e) => e.id === id)?.full_name || ''
    const at = (s) => (At || []).filter((a) => a.status === s).map((a) => r(nm(a.employee_id), a.late_minutes ? `${a.late_minutes} min late` : '', '/attendance'))
    const marked = new Set((At || []).map((a) => a.employee_id))
    const last = (Pr || [])[0]
    return [
      tile('Active employees', act.map((e) => r(e.full_name, `${e.emp_code} · ${e.designation || ''}`, '/employees')), { link: '/employees' }),
      tile('Present today', [...at('present'), ...at('half_day')], { tone: 'good', link: '/attendance' }),
      tile('Absent today', at('absent'), { tone: (x) => (x.length ? 'bad' : '') }),
      tile('On leave', at('leave')),
      tile('Attendance not marked', act.filter((e) => !marked.has(e.id)).map((e) => r(e.full_name, e.emp_code, '/attendance')), { tone: (x) => (x.length ? 'warn' : '') }),
      tile('Advance requests', (Adv || []).filter((a) => a.status === 'requested').map((a) => r(a.employee?.full_name || nm(a.employee_id), money(a.amount), '/advances')), { tone: (x) => (x.length ? 'warn' : '') }),
      tile('Documents missing', (D || []).filter((d) => d.missing.length).map((d) => r(nm(d.employee_id), d.missing.join(', '), '/employees')), { tone: (x) => (x.length ? 'bad' : 'good') }),
      tile('Documents expired / expiring', (D || []).filter((d) => d.expired.length || d.expiring.length).map((d) => r(nm(d.employee_id), [...d.expired.map((x) => x + ' (expired)'), ...d.expiring].join(', '), '/employees')), { tone: (x) => (x.length ? 'warn' : '') }),
      tile('Last payroll', last ? [r(last.month.slice(0, 7), `${last.status} · net ${money(last.total_net)}`, '/payroll')] : [], { value: last ? last.status : '—', link: '/payroll' }),
    ] } },
  projects: { title: 'Projects dashboard', sub: 'Progress, cost against budget, milestones and guarantees', async load() {
    const [P, G] = await Promise.all([safe(() => api.listProjects()), safe(() => api.listGuarantees())])
    const L = (P || []).filter((p) => ['planning', 'active', 'on_hold'].includes(p.status))
    return [
      tile('Live projects', L.map((p) => r(p.code, `${p.name} · ${p.summary?.progress || 0}%`, '/projects/' + p.id)), { sub: money(L.reduce((a, p) => a + Number(p.value), 0)) }),
      tile('Over budget', L.filter((p) => p.summary?.budget > 0 && p.summary.cost > p.summary.budget).map((p) => r(p.code, `cost ${money(p.summary.cost)} of ${money(p.summary.budget)}`, '/projects/' + p.id)), { tone: (x) => (x.length ? 'bad' : 'good') }),
      tile('Past finish date', L.filter((p) => p.end_date && p.end_date < T()).map((p) => r(p.code, `finish was ${fmtDate(p.end_date)}`, '/projects/' + p.id)), { tone: (x) => (x.length ? 'bad' : '') }),
      tile('Expected loss', L.filter((p) => p.summary && p.summary.profit_expected < 0).map((p) => r(p.code, money(p.summary.profit_expected), '/projects/' + p.id)), { tone: (x) => (x.length ? 'bad' : 'good') }),
      tile('Guarantees expiring (30 days)', (G || []).filter((g) => g.status === 'active' && g.expiry_date && g.expiry_date <= new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)).map((g) => r(g.instrument_no || g.kind, `${money(g.amount)} · ${fmtDate(g.expiry_date)}`, '/projects')), { tone: (x) => (x.length ? 'warn' : '') }),
    ] } },
  admin: { title: 'Assets and documents dashboard', sub: 'Assets, vehicles papers and company documents', async load() {
    const [A, D] = await Promise.all([safe(() => api.listAssets()), safe(() => api.listDocuments())])
    const due = (d, n = 15) => d && d <= new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
    const live = (A || []).filter((a) => a.status !== 'disposed')
    return [
      tile('Assets with staff / sites', live.filter((a) => a.status === 'in_use').map((a) => r(a.name, a.holder?.full_name || a.site?.name || a.location, '/assets'))),
      tile('In store', live.filter((a) => a.status === 'in_store').map((a) => r(a.name, a.asset_code, '/assets'))),
      tile('In repair', live.filter((a) => a.status === 'repair').map((a) => r(a.name, a.condition || '', '/assets')), { tone: (x) => (x.length ? 'warn' : '') }),
      tile('Vehicle papers due', live.flatMap((a) => [['Insurance', a.insurance_expiry], ['Token tax', a.token_tax_expiry], ['Fitness', a.fitness_expiry]].filter(([, d]) => due(d)).map(([w, d]) => r(`${w}: ${a.name}`, fmtDate(d), '/assets'))), { tone: (x) => (x.length ? 'bad' : 'good') }),
      tile('Documents expiring', (D || []).filter((d) => d.status === 'active' && due(d.expiry_date, d.remind_days)).map((d) => r(d.title, fmtDate(d.expiry_date), '/documents')), { tone: (x) => (x.length ? 'bad' : 'good') }),
      tile('Documents', (D || []).filter((d) => d.status === 'active').map((d) => r(d.title, d.category, '/documents')), { link: '/documents' }),
    ] } },
}
export const DASH_MODS = MODS

export default function ModuleDash() {
  const { m } = useParams()
  const nav = useNavigate()
  const cfg = MODS[m]
  const { data, err } = useLoad(() => (cfg ? cfg.load() : Promise.resolve([])), [m])
  const [open, setOpen] = useState(null)
  if (!cfg) return <Err msg="No dashboard for this module." />
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  return (
    <>
      <div className="phead"><div><h1>{cfg.title}</h1><p className="sub">{cfg.sub} · click any box to see the list, click a line to open it</p></div></div>
      <div className="dashtiles">{data.map((t) => (
        <button key={t.label} className={'kpi dtile' + (t.tone ? ' ' + t.tone : '')} onClick={() => setOpen(t)}>
          <span className="kl">{t.label}</span><span className="kv">{t.value}</span><span className="ks">{t.sub || (t.rows.length ? 'click to see' : 'nothing here')}</span>
        </button>))}</div>
      {open && <Modal title={open.label + ' (' + open.rows.length + ')'} onClose={() => setOpen(null)}>
        {open.rows.length ? <table className="tbl"><tbody>{open.rows.map((x, i) => <tr key={i} onClick={() => x.link && nav(x.link)} style={{ cursor: x.link ? 'pointer' : 'default' }}><td><b>{x.t}</b>{x.s && <div className="small muted">{x.s}</div>}</td><td className="small" style={{ textAlign: 'right' }}>{x.link ? 'Open' : ''}</td></tr>)}</tbody></table> : <p className="muted">Nothing here right now.</p>}
        <div className="actions">{open.link && <button className="secondary" onClick={() => nav(open.link)}>Go to the full page</button>}<button className="primary" onClick={() => setOpen(null)}>Close</button></div>
      </Modal>}
    </>
  )
}
