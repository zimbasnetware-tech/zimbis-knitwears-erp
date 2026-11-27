import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../api'
import { useApp } from '../../App'
import { useLoad, Loading, Err } from '../../components/ui'
import { today, telLink } from '../../lib/util'
import { useCmBase, BarChart, HBars, n0, monthStart, monthLabel, reminderLink, downloadCSV, PaymentForm, warranty } from './common'

export default function CmDashboard() {
  const { lvl, refresh } = useApp()
  const [year, setYear] = useState(Number(today().slice(0, 4)))
  const { settings, staff } = useCmBase()
  const { data: rep, err } = useLoad(() => api.cmMonthReport(year), [year])
  const { data: clients } = useLoad(() => api.cmClients())
  const m0 = monthStart()
  const { data: cash } = useLoad(() => api.cmCash(m0, today()))
  const { data: pend } = useLoad(() => api.cmPending())
  const { data: comps } = useLoad(() => api.cmComplaints())
  const [paying, setPaying] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!rep || !clients || !cash || !comps) return <Loading />

  const cur = rep.find((r) => r.month === m0) || {}
  const firstActive = rep.find((r) => r.billed || r.received || r.complaints || r.expenses)?.month || m0
  const shown = rep.filter((r) => r.month >= firstActive)
  const ytd = rep.filter((r) => r.month <= m0)
  const sum = (k, rows = ytd) => rows.reduce((a, r) => a + Number(r[k] || 0), 0)
  const owed = clients.filter((c) => Number(c.dues.balance) > 0)
  const outstanding = owed.reduce((a, c) => a + Number(c.dues.balance), 0)
  const rate = sum('billed') ? Math.round((100 * sum('received')) / sum('billed')) : 0
  const active = clients.filter((c) => c.status === 'active')
  const open = comps.filter((c) => ['new', 'in_progress'].includes(c.status))
  const sys = clients.flatMap((c) => (c.systems || []).filter((x) => x.active !== false))
  const soon = sys.filter((s) => warranty(s).soon)
  let box = cash.opening
  cash.rows.filter((r) => r.status === 'posted').forEach((r) => { box += ({ in: 1, staff_return: 1, out: -1, handover: -1 }[r.kind] || 0) * Number(r.amount) })
  const heads = {}
  cash.rows.filter((r) => r.status === 'posted' && ['out', 'staff_expense'].includes(r.kind)).forEach((r) => { heads[r.head || 'Other'] = (heads[r.head || 'Other'] || 0) + Number(r.amount) })
  const headRows = Object.entries(heads).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)
  const top = [...owed].sort((a, b) => (a.dues.oldest_unpaid || '').localeCompare(b.dues.oldest_unpaid || '') || b.dues.balance - a.dues.balance).slice(0, 8)
  const chart = rep.map((r) => ({ label: monthLabel(r.month).slice(0, 3), billed: r.billed, cash: r.cash, online: r.online, received: r.received }))
  const resolved = comps.filter((c) => c.status === 'done' && c.resolved_at && c.opened_at.slice(0, 7) === m0.slice(0, 7))
  const avgHrs = resolved.length ? Math.round(resolved.reduce((a, c) => a + (new Date(c.resolved_at) - new Date(c.opened_at)) / 3600000, 0) / resolved.length) : null

  return (
    <>
      <div className="phead">
        <div><h1>Client Management</h1><p className="sub">Complaints, invoices, collections, warranty and daily cash at a glance · {monthLabel(m0, true)}</p></div>
        <div className="btnrow">
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year">{[0, 1, 2].map((k) => <option key={k} value={Number(today().slice(0, 4)) - k}>{Number(today().slice(0, 4)) - k}</option>)}</select>
          {lvl('cms') >= 2 && <button className="primary" onClick={() => setPaying({})}>Record payment</button>}
        </div>
      </div>
      {msg && <div className="alert good">{msg}</div>}
      <div className="kpis">
        <div className="kpi"><span className="kl">Invoiced this month</span><span className="kv">Rs {n0(cur.billed)}</span><span className="ks">{active.length} clients in service · {sys.length} systems</span></div>
        <Link className="kpi good" to={`/cm-cash?from=${m0}&to=${today()}&what=received`}><span className="kl">Received this month</span><span className="kv">Rs {n0(cur.received)}</span><span className="ks">Cash {n0(cur.cash)} · Online {n0(cur.online)} · open in Day Book</span></Link>
        <Link className={'kpi' + (outstanding ? ' bad' : '')} to="/cm-recovery"><span className="kl">Outstanding</span><span className="kv">Rs {n0(outstanding)}</span><span className="ks">{owed.length} clients · {owed.reduce((a, c) => a + c.dues.months_due, 0)} invoices</span></Link>
        <div className={'kpi' + (rate >= 90 ? ' good' : rate >= 75 ? ' warn' : ' bad')}><span className="kl">Collection rate {year}</span><span className="kv">{rate}%</span><span className="ks">Rs {n0(sum('received'))} of Rs {n0(sum('billed'))}</span></div>
        <Link className={'kpi' + (open.length ? ' warn' : '')} to="/cm-complaints"><span className="kl">Open complaints</span><span className="kv">{open.length}</span><span className="ks">{avgHrs != null ? `Avg fix time ${avgHrs} h this month` : 'No fixes this month yet'}</span></Link>
        <Link className="kpi" to="/cm-cash"><span className="kl">Cash in box</span><span className="kv">Rs {n0(box)}</span><span className="ks">Spent this month Rs {n0(cur.expenses)}</span></Link>
        <Link className={'kpi' + (soon.length ? ' warn' : '')} to="/cm-clients"><span className="kl">Warranty ending in 30 days</span><span className="kv">{soon.length}</span><span className="ks">{sys.filter((s) => warranty(s).ok).length} systems under warranty</span></Link>
        {(pend || []).length > 0 && <Link className="kpi warn" to="/cm-cash"><span className="kl">Expenses to approve</span><span className="kv">{pend.length}</span><span className="ks">Rs {n0(pend.reduce((a, p) => a + Number(p.amount), 0))}</span></Link>}
      </div>

      <div className="cmgrid">
        <div className="card">
          <h2>Invoiced and received · {year}</h2>
          <BarChart data={chart} series={[{ key: 'billed', label: 'Invoiced', cls: 's2' }, { key: 'cash', label: 'Received in cash', cls: 's1' }, { key: 'online', label: 'Received online', cls: 's3' }]} fmt={(v) => 'Rs ' + n0(v)} />
        </div>
        <div className="card">
          <h2>Spent this month by head</h2>
          <HBars rows={headRows.slice(0, 8)} />
          <div className="muted small" style={{ marginTop: 10 }}>Total Rs {n0(headRows.reduce((a, r) => a + r.value, 0))} · <Link to="/cm-cash">Day Book</Link></div>
        </div>
      </div>

      <div className="cmgrid">
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}><h2>Collect first</h2><Link to="/cm-recovery" className="small">All dues</Link></div>
          <table className="tbl compact">
            <thead><tr><th>Site address</th><th className="num">Invoices</th><th className="num">Balance</th><th /></tr></thead>
            <tbody>
              {top.map((c) => (
                <tr key={c.id}>
                  <td><Link to={'/cm-clients/' + c.id}><b>{c.name}</b></Link><div className="muted small">{[c.contact_person, c.app_id].filter(Boolean).join(' · ')}</div></td>
                  <td className={'num' + (c.dues.months_due >= 3 ? ' bad' : '')}>{c.dues.months_due}</td>
                  <td className="num mono">Rs {n0(c.dues.balance)}</td>
                  <td className="nowrap">
                    {reminderLink(c, settings) && <a className="btn small" href={reminderLink(c, settings)} target="_blank" rel="noreferrer">WhatsApp</a>}{' '}
                    {c.mobile && <a className="btn small ghost" href={telLink(c.mobile)}>Call</a>}{' '}
                    {lvl('cms') >= 2 && <button className="small secondary" onClick={() => setPaying(c)}>Paid</button>}
                  </td>
                </tr>
              ))}
              {top.length === 0 && <tr><td colSpan="4" className="muted pad">Nobody owes anything.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h2>Complaints · {year}</h2>
          <BarChart height={260} width={420} data={shown.map((r) => ({ label: monthLabel(r.month).slice(0, 3), done: r.done, open: r.pending + r.in_progress }))} series={[{ key: 'done', label: 'Done', cls: 'sg' }, { key: 'open', label: 'Still open', cls: 's1' }]} />
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Month-wise financial report · {year}</h2>
          <button className="small ghost" onClick={() => downloadCSV('financial-report-' + year, rep, [['Month', (r) => monthLabel(r.month)], ['Total billed', 'billed'], ['Cash', 'cash'], ['Online', 'online'], ['Total received', 'received'], ['Balance', 'balance'], ['Expenses', 'expenses']])}>Export to Excel</button>
        </div>
        <div className="tablewrap flat">
          <table className="tbl compact">
            <thead><tr><th>Month</th><th className="num">Total billed</th><th className="num">Cash</th><th className="num">Online</th><th className="num">Total received</th><th className="num">Balance</th><th className="num">Expenses</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.month} className={r.month > m0 ? 'off' : ''}>
                  <td>{monthLabel(r.month)}</td><td className="num mono"><b>{n0(r.billed) === '0' ? '—' : n0(r.billed)}</b></td><td className="num mono">{n0(r.cash)}</td><td className="num mono">{n0(r.online)}</td>
                  <td className="num mono">{n0(r.received)}</td><td className={'num mono' + (r.balance > 0 ? ' bad' : '')}><b>{r.billed || r.received ? n0(r.balance) : '—'}</b></td><td className="num mono">{n0(r.expenses)}</td>
                </tr>
              ))}
              <tr className="tot"><td>Total</td><td className="num mono">{n0(sum('billed', rep))}</td><td className="num mono">{n0(sum('cash', rep))}</td><td className="num mono">{n0(sum('online', rep))}</td><td className="num mono">{n0(sum('received', rep))}</td><td className="num mono">{n0(sum('balance', rep))}</td><td className="num mono">{n0(sum('expenses', rep))}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Month-wise complaints report · {year}</h2>
          <button className="small ghost" onClick={() => downloadCSV('complaints-report-' + year, rep, [['Month', (r) => monthLabel(r.month)], ['Total', 'complaints'], ['Done', 'done'], ['Pending', 'pending'], ['In progress', 'in_progress'], ['Cancelled', 'cancelled']])}>Export to Excel</button>
        </div>
        <div className="tablewrap flat">
          <table className="tbl compact">
            <thead><tr><th>Month</th><th className="num">Total</th><th className="num">Done</th><th className="num">Pending</th><th className="num">In progress</th><th className="num">Cancelled</th></tr></thead>
            <tbody>
              {shown.map((r) => <tr key={r.month} className={r.month > m0 ? 'off' : ''}><td>{monthLabel(r.month)}</td><td className="num"><b>{r.complaints || '—'}</b></td><td className="num good">{r.done || ''}</td><td className={'num' + (r.pending ? ' bad' : '')}>{r.pending || ''}</td><td className="num">{r.in_progress || ''}</td><td className="num muted">{r.cancelled || ''}</td></tr>)}
              <tr className="tot"><td>Total</td><td className="num">{sum('complaints', rep)}</td><td className="num">{sum('done', rep)}</td><td className="num">{sum('pending', rep)}</td><td className="num">{sum('in_progress', rep)}</td><td className="num">{sum('cancelled', rep)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
      {paying && <PaymentForm client={paying.id ? paying : null} clients={clients} settings={settings} staff={staff} onClose={() => setPaying(null)} onSaved={(id, m) => { setPaying(null); setMsg(m); refresh() }} />}
    </>
  )
}
