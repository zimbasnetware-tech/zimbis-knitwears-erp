import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../api'
import { useApp } from '../../App'
import { useLoad, Loading, Err, ask } from '../../components/ui'
import { today, fmtDate, telLink } from '../../lib/util'
import { useCmBase, PaymentForm, n0, monthStart, monthLabel, shiftMonth, downloadCSV, printReceipt, reminderLink } from './common'

export default function CmBilling() {
  const { lvl, refresh } = useApp()
  const { settings, staff } = useCmBase()
  const [tab, setTab] = useState('Invoices')
  const [month, setMonth] = useState(monthStart())
  const { data: bills, err } = useLoad(() => api.cmBills(month), [month])
  const { data: clients } = useLoad(() => api.cmClients())
  const { data: due } = useLoad(() => api.cmBillStatus())
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(today())
  const { data: pays } = useLoad(() => api.cmPayments(from, to), [from, to])
  const [mode, setMode] = useState('')
  const [q, setQ] = useState('')
  const [paying, setPaying] = useState(null)
  const [msg, setMsg] = useState('')
  const [er, setEr] = useState('')
  if (err) return <Err msg={err} />
  if (!bills || !clients || !pays || !due) return <Loading />
  const run = async (fn, m) => { setEr(''); setMsg(''); try { const r = await fn(); setMsg(typeof m === 'function' ? m(r) : m); refresh() } catch (x) { setEr(x.message) } }
  const byId = Object.fromEntries(clients.map((c) => [c.id, c]))
  const open = bills.filter((b) => b.status === 'open')
  const billed = open.reduce((a, b) => a + Number(b.amount), 0)
  const paidState = (b) => (due[b.id] > 0 ? 'due' : 'paid')
  const qs = q.toLowerCase().trim()
  const billRows = bills.filter((b) => !qs || [b.client?.name, b.client?.client_no, b.bill_no, b.client?.area].some((x) => x && x.toLowerCase().includes(qs)))
  const payRows = pays.filter((p) => (!mode || p.mode === mode || p.channel === mode) && (!qs || [p.client?.name, p.client?.client_no, p.receipt_no, p.reference].some((x) => x && x.toLowerCase().includes(qs))))
  const posted = payRows.filter((p) => p.status === 'posted')
  const tot = (rows, f) => rows.filter(f).reduce((a, p) => a + Number(p.amount), 0)
  return (
    <>
      <div className="phead">
        <div><h1>Invoices and payments</h1><p className="sub">Invoices come from closed complaints (and any extra charge) · every payment gets a receipt number</p></div>
        <div className="btnrow">{lvl('cms') >= 2 && <button className="primary" onClick={() => setPaying({})}>Record payment</button>}</div>
      </div>
      {msg && <div className="alert good">{msg}</div>}
      <Err msg={er} />
      <div className="tabs">{['Invoices', 'Payments received'].map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      {tab === 'Invoices' && <>
        <div className="filters">
          <button className="ghost small" onClick={() => setMonth(shiftMonth(month, -1))}>Previous</button>
          <input type="month" value={month.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value + '-01')} aria-label="Month" />
          <button className="ghost small" onClick={() => setMonth(shiftMonth(month, 1))}>Next</button>
          <input className="search" placeholder="Search site address, invoice no., App ID" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="ghost small" onClick={() => downloadCSV('invoices-' + month.slice(0, 7), billRows, [['Invoice', 'bill_no'], ['Date', (b) => b.created_at.slice(0, 10)], ['App ID', (b) => b.client?.app_id], ['Site address', (b) => b.client?.name], ['Contact person', (b) => b.client?.contact_person], ['Details', 'description'], ['Amount', 'amount'], ['Unpaid', (b) => (b.status === 'open' ? due[b.id] || 0 : '')], ['Status', (b) => (b.status === 'open' ? paidState(b) : b.status)]])}>Export to Excel</button>
        </div>
        <div className="kpis">
          <div className="kpi"><span className="kl">Invoiced in {monthLabel(month)}</span><span className="kv">Rs {n0(billed)}</span><span className="ks">{open.length} invoices</span></div>
          <div className="kpi good"><span className="kl">Paid</span><span className="kv">{open.filter((b) => paidState(b) === 'paid').length}</span><span className="ks">Rs {n0(open.reduce((a, b) => a + Number(b.amount) - (due[b.id] || 0), 0))}</span></div>
          <div className={'kpi' + (open.some((b) => paidState(b) === 'due') ? ' bad' : '')}><span className="kl">Still unpaid</span><span className="kv">{open.filter((b) => paidState(b) === 'due').length}</span><span className="ks">Rs {n0(open.reduce((a, b) => a + (due[b.id] || 0), 0))}</span></div>
        </div>
        <div className="tablewrap">
          <table className="tbl compact">
            <thead><tr><th>Invoice</th><th>Site address</th><th>Details</th><th>Date</th><th className="num">Amount</th><th>Status</th><th /></tr></thead>
            <tbody>
              {billRows.map((b) => {
                const s = b.status !== 'open' ? 'cancelled' : paidState(b), c = byId[b.client_id]
                return (
                  <tr key={b.id} className={b.status !== 'open' ? 'off' : ''}>
                    <td className="mono small">{b.bill_no}</td>
                    <td><Link to={'/cm-clients/' + b.client_id}><b>{b.client?.name}</b></Link><div className="muted small">{[b.client?.app_id, b.client?.contact_person].filter(Boolean).join(' · ')}</div></td>
                    <td className="small">{b.description}</td>
                    <td className="nowrap">{fmtDate(b.created_at)}</td>
                    <td className="num mono">{n0(b.amount)}</td>
                    <td>{s === 'paid' ? <span className="chip green">Paid</span> : s === 'due' ? <span className="chip red">{due[b.id] < Number(b.amount) ? 'Part paid' : 'Unpaid'}</span> : <span className="chip gray">Cancelled</span>}</td>
                    <td className="nowrap">{s === 'due' && c && <>
                      {reminderLink(c, settings) && <a className="btn small ghost" href={reminderLink(c, settings)} target="_blank" rel="noreferrer">Remind</a>}{' '}
                      {lvl('cms') >= 2 && <button className="small secondary" onClick={() => setPaying(c)}>Paid</button>}
                    </>}</td>
                  </tr>
                )
              })}
              {billRows.length === 0 && <tr><td colSpan="7" className="muted pad">No invoices in {monthLabel(month, true)}.</td></tr>}
            </tbody>
          </table>
        </div>
      </>}
      {tab === 'Payments received' && <>
        <div className="filters">
          <label className="inl">From<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="inl">To<input type="date" value={to} min={from} max={today()} onChange={(e) => setTo(e.target.value)} /></label>
          <select value={mode} onChange={(e) => setMode(e.target.value)}><option value="">Cash and online</option><option value="cash">Cash only</option><option value="online">Online only</option>{(settings.channels || []).map((c) => <option key={c} value={c}>{c}</option>)}</select>
          <input className="search" placeholder="Search client, receipt, reference" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="ghost small" onClick={() => downloadCSV(`payments-${from}-to-${to}`, payRows, [['Receipt', 'receipt_no'], ['Date', 'pay_date'], ['Client code', (p) => p.client?.client_no], ['Client', (p) => p.client?.name], ['Mode', 'mode'], ['Channel', 'channel'], ['Reference', 'reference'], ['Collected by', (p) => p.staff?.name], ['Amount', 'amount'], ['Status', 'status']])}>Export to Excel</button>
        </div>
        <div className="kpis">
          <div className="kpi good"><span className="kl">Received</span><span className="kv">Rs {n0(tot(posted, () => true))}</span><span className="ks">{posted.length} payments</span></div>
          <div className="kpi"><span className="kl">Cash</span><span className="kv">Rs {n0(tot(posted, (p) => p.mode === 'cash'))}</span></div>
          <div className="kpi"><span className="kl">Online</span><span className="kv">Rs {n0(tot(posted, (p) => p.mode === 'online'))}</span><span className="ks">{(settings.channels || []).map((ch) => [ch, tot(posted, (p) => p.channel === ch)]).filter(([, v]) => v).map(([ch, v]) => ch + ' ' + n0(v)).join(' · ')}</span></div>
        </div>
        <div className="tablewrap">
          <table className="tbl compact">
            <thead><tr><th>Receipt</th><th>Date</th><th>Client</th><th>Mode</th><th>Reference</th><th className="num">Amount</th><th /></tr></thead>
            <tbody>
              {payRows.map((p) => (
                <tr key={p.id} className={p.status !== 'posted' ? 'off' : ''}>
                  <td className="mono small">{p.receipt_no}{p.status !== 'posted' && <div><span className="chip gray">Cancelled</span></div>}</td><td className="nowrap">{fmtDate(p.pay_date)}</td>
                  <td><Link to={'/cm-clients/' + p.client_id}><b>{p.client?.name}</b></Link><div className="muted small">{p.client?.client_no}</div></td>
                  <td>{p.mode === 'cash' ? 'Cash' : p.channel}{p.staff?.name && <div className="muted small">by {p.staff.name}</div>}</td>
                  <td className="small">{p.reference || ''}{p.client?.mobile && <div><a className="small" href={telLink(p.client.mobile)}>{p.client.mobile}</a></div>}</td>
                  <td className="num mono">{n0(p.amount)}</td>
                  <td className="nowrap">
                    <button className="ghost small" onClick={() => printReceipt(p, p.client, settings)}>Receipt</button>{' '}
                    {p.status === 'posted' && lvl('cms') >= 3 && <button className="ghost small" onClick={async () => { const r = await ask('Reason for cancelling ' + p.receipt_no); if (r?.trim()) run(() => api.cancelCmPayment(p.id, r), p.receipt_no + ' cancelled.') }}>Cancel</button>}
                  </td>
                </tr>
              ))}
              {payRows.length === 0 && <tr><td colSpan="7" className="muted pad">No payments in this period</td></tr>}
            </tbody>
          </table>
        </div>
      </>}
      {paying && <PaymentForm client={paying.id ? paying : null} clients={clients} settings={settings} staff={staff} onClose={() => setPaying(null)} onSaved={async (id, m) => { setPaying(null); setEr(''); setMsg(m); refresh() }} />}
    </>
  )
}

export function CmRecovery() {
  const { lvl, refresh } = useApp()
  const { settings, staff } = useCmBase()
  const { data, err } = useLoad(() => api.cmClients())
  const [band, setBand] = useState('')
  const [area, setArea] = useState('')
  const [paying, setPaying] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const owed = data.filter((c) => Number(c.dues.balance) > 0).sort((a, b) => (a.dues.oldest_unpaid || '').localeCompare(b.dues.oldest_unpaid || '') || b.dues.balance - a.dues.balance)
  const ageM = (c) => { if (!c.dues.oldest_unpaid) return 0; const a = new Date(c.dues.oldest_unpaid + 'T00:00:00'), t = new Date(); return (t.getFullYear() - a.getFullYear()) * 12 + t.getMonth() - a.getMonth() }
  const inBand = (c, b) => (b === '1' ? ageM(c) === 0 : b === '2' ? ageM(c) === 1 : b === '3' ? ageM(c) >= 2 : true)
  const sum = (rows) => rows.reduce((a, c) => a + Number(c.dues.balance), 0)
  const rows = owed.filter((c) => inBand(c, band) && (!area || c.area === area))
  const areas = [...new Set(owed.map((c) => c.area).filter(Boolean))].sort()
  const byArea = areas.map((a) => [a, sum(owed.filter((c) => c.area === a))]).sort((x, y) => y[1] - x[1])
  return (
    <>
      <div className="phead">
        <div><h1>Recovery</h1><p className="sub">Who owes what, oldest first · reminders go out on WhatsApp with the amount filled in</p></div>
        <button className="ghost" onClick={() => downloadCSV('recovery-list-' + today(), rows, [['App ID', 'app_id'], ['Site address', 'name'], ['Contact', 'contact_person'], ['Mobile', 'mobile'], ['Area', 'area'], ['Unpaid invoices', (c) => c.dues.months_due], ['Oldest unpaid month', (c) => c.dues.oldest_unpaid], ['Balance', (c) => c.dues.balance], ['Last payment', (c) => c.dues.last_payment]])}>Export recovery list</button>
      </div>
      {msg && <div className="alert good">{msg}</div>}
      <div className="kpis">
        <button className={'kpi' + (band === '' ? ' bad' : '')} onClick={() => setBand('')}><span className="kl">Total outstanding</span><span className="kv">Rs {n0(sum(owed))}</span><span className="ks">{owed.length} clients</span></button>
        <button className="kpi" onClick={() => setBand('1')}><span className="kl">This month</span><span className="kv">Rs {n0(sum(owed.filter((c) => inBand(c, '1'))))}</span><span className="ks">{owed.filter((c) => inBand(c, '1')).length} clients</span></button>
        <button className="kpi warn" onClick={() => setBand('2')}><span className="kl">From last month</span><span className="kv">Rs {n0(sum(owed.filter((c) => inBand(c, '2'))))}</span><span className="ks">{owed.filter((c) => inBand(c, '2')).length} clients</span></button>
        <button className="kpi bad" onClick={() => setBand('3')}><span className="kl">2 months or older</span><span className="kv">Rs {n0(sum(owed.filter((c) => inBand(c, '3'))))}</span><span className="ks">{owed.filter((c) => inBand(c, '3')).length} clients · call them first</span></button>
      </div>
      <div className="filters">
        <select value={area} onChange={(e) => setArea(e.target.value)}><option value="">All areas</option>{byArea.map(([a, v]) => <option key={a} value={a}>{a} · Rs {n0(v)}</option>)}</select>
        <span className="muted small">Tip: give each field staff one area per day and send them this list filtered by area.</span>
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Site address</th><th>Contact</th><th>Area</th><th className="num">Unpaid invoices</th><th>Oldest unpaid</th><th>Last paid</th><th className="num">Balance</th><th /></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} style={{ cursor: 'default' }}>
                <td><Link to={'/cm-clients/' + c.id}><b>{c.name}</b></Link><div className="muted small">{c.app_id || c.client_no}</div></td>
                <td className="nowrap">{c.contact_person}<div>{c.mobile ? <a href={telLink(c.mobile)}>{c.mobile}</a> : '—'}</div></td><td>{c.area}</td>
                <td className={'num' + (ageM(c) >= 2 ? ' bad' : '')}><b>{c.dues.months_due}</b></td><td>{monthLabel(c.dues.oldest_unpaid)}</td>
                <td className="nowrap">{c.dues.last_payment ? fmtDate(c.dues.last_payment) : 'Never'}</td>
                <td className="num mono"><b>{n0(c.dues.balance)}</b></td>
                <td className="nowrap">
                  {reminderLink(c, settings) ? <a className="btn small" href={reminderLink(c, settings)} target="_blank" rel="noreferrer">WhatsApp</a> : <span className="muted small">No mobile</span>}{' '}
                  {lvl('cms') >= 2 && <button className="small secondary" onClick={() => setPaying(c)}>Paid</button>}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan="8" className="muted pad">No dues here.</td></tr>}
          </tbody>
        </table>
      </div>
      {paying && <PaymentForm client={paying} settings={settings} staff={staff} onClose={() => setPaying(null)} onSaved={(id, m) => { setPaying(null); setMsg(m); refresh() }} />}
    </>
  )
}
