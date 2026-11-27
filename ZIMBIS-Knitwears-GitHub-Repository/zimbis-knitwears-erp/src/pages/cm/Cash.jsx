import { useState, useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../api'
import { useApp } from '../../App'
import { useLoad, Loading, Err, Modal, ask } from '../../components/ui'
import { today, fmtDate } from '../../lib/util'
import { useCmBase, KIND, n0, monthStart, downloadCSV, printReceipt, PaymentHistory, AccountForm, accountsOf, ACCT_TYPES } from './common'

const EFFECT = { in: 1, staff_return: 1, out: -1, handover: -1, staff_expense: 0, collection: 0 }
const dayName = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'short', year: 'numeric' })
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0') }

export default function CmCash() {
  const { me, lvl, refresh } = useApp()
  const { settings, staff } = useCmBase()
  const [sp] = useSearchParams()
  const { data: hold } = useLoad(() => api.cmCashHolding())
  const holdLim = Number(settings?.cash_hold_hours ?? 24)
  const [from, setFrom] = useState(sp.get('from') || addDays(today(), -6))
  const [to, setTo] = useState(sp.get('to') || today())
  const { data, err } = useLoad(() => api.cmCash(from, to), [from, to])
  const { data: pend } = useLoad(() => api.cmPending())
  const { data: sbal } = useLoad(() => api.cmStaffBalances())
  const { data: nowBox } = useLoad(() => api.cmBoxBalance(today()))
  const { data: pays } = useLoad(() => api.cmPayments(from, to), [from, to])
  const [form, setForm] = useState(null)
  const [closing, setClosing] = useState(false)
  const [head, setHead] = useState('')
  const [mode, setMode] = useState('all')            // all | cash | online
  const [what, setWhat] = useState(sp.get('what') || '') // '' | received | spent
  const [acct, setAcct] = useState('')               // '' | 'Cash' | account label
  const [q, setQ] = useState('')
  const [hist, setHist] = useState(null)             // { paymentId, clientId }
  const [boxInfo, setBoxInfo] = useState(false)
  const [addAcct, setAddAcct] = useState(false)
  const [allClose, setAllClose] = useState(false)
  const [msg, setMsg] = useState('')
  const [er, setEr] = useState('')
  const staffRef = useRef(null)
  if (err) return <Err msg={err} />
  if (!data || !pend || !sbal || !pays || !settings) return <Loading />
  const run = async (fn, m) => { setEr(''); setMsg(''); try { await fn(); setMsg(m); refresh() } catch (x) { setEr(x.message) } }
  const lastClose = data.closings[0]?.close_date || null
  const payBy = Object.fromEntries(pays.map((p) => [p.id, p]))
  const linked = new Set(data.rows.filter((r) => r.payment_id).map((r) => r.payment_id))
  const accounts = accountsOf(settings)
  // every client payment belongs in the day book: cash rows come from the box, online ones from the payment itself
  const extra = pays.filter((p) => p.status === 'posted' && (p.mode === 'online' || !linked.has(p.id))).map((p) => ({
    id: 'p-' + p.id, entry_no: p.receipt_no, entry_date: p.pay_date, kind: p.mode === 'online' ? 'online' : 'nobox', party: p.client?.name, client: p.client,
    description: 'Client payment ' + p.receipt_no + (p.reference ? ' · Ref ' + p.reference : '') + (p.notes ? ' · ' + p.notes : ''), amount: p.amount, status: 'posted', payment_id: p.id, payment: p, channel: p.channel,
  }))
  const srcOf = (r) => r.kind === 'online' ? ['online', 'Online · ' + (r.channel || 'Other')] : r.kind === 'nobox' ? ['warn', r.payment?.notes === 'Imported' ? 'Cash · imported, not in box' : 'Cash · not in box'] : r.kind === 'collection' ? ['cash', 'Cash · with ' + (r.staff?.name || 'staff')] : ['cash', 'Cash']
  const acctOf = (r) => r.kind === 'online' ? (r.channel || 'Other') : 'Cash'
  const ql = q.trim().toLowerCase()
  const match = (r) => {
    if (mode === 'cash' && r.kind === 'online') return false
    if (mode === 'online' && r.kind !== 'online') return false
    if (acct && acctOf(r) !== acct) return false
    if (head && r.head !== head) return false
    if (what === 'received' && !r.payment_id) return false
    if (what === 'spent' && !['out', 'staff_expense'].includes(r.kind)) return false
    if (ql) {
      const p = r.payment ? payBy[r.payment_id] || r.payment : null
      const hay = [r.entry_no, r.party, r.description, r.head, r.staff?.name, r.channel, p?.receipt_no, p?.reference, p?.client?.client_no, p?.client?.name, p?.client?.mobile].filter(Boolean).join(' ').toLowerCase()
      if (!hay.includes(ql)) return false
    }
    return true
  }
  const filtered = !!(mode !== 'all' || acct || head || what || ql)
  // group by day with opening and closing cash balance, like the Excel sheet
  const days = []
  let bal = data.opening
  const all = [...data.rows, ...extra]
  const dates = [...new Set(all.map((r) => r.entry_date))].sort()
  dates.forEach((d) => {
    const ob = bal
    let cin = 0, cout = 0, onl = 0, nob = 0
    const lines = data.rows.filter((r) => r.entry_date === d).map((r) => {
      const eff = r.status === 'posted' ? EFFECT[r.kind] : 0
      if (eff > 0) cin += Number(r.amount); if (eff < 0) cout += Number(r.amount)
      bal += eff * Number(r.amount)
      return { ...r, run: bal }
    })
    extra.filter((r) => r.entry_date === d).forEach((r) => { if (r.kind === 'online') onl += Number(r.amount); else nob += Number(r.amount); lines.push({ ...r, run: null }) })
    const shown = lines.filter(match).map((r, i) => ({ ...r, sr: i + 1 }))
    if (!filtered || shown.length) days.push({ d, ob, cin, cout, onl, nob, cb: bal, lines: shown, closed: lastClose && d <= lastClose })
  })
  const posted = data.rows.filter((r) => r.status === 'posted')
  const pp = pays.filter((p) => p.status === 'posted')
  const sumA = (a) => a.reduce((t, x) => t + Number(x.amount), 0)
  const recCash = sumA(pp.filter((p) => p.mode === 'cash')), recOnl = sumA(pp.filter((p) => p.mode === 'online'))
  const notBox = extra.filter((r) => r.kind === 'nobox')
  const sum = (f) => posted.filter(f).reduce((a, r) => a + Number(r.amount), 0)
  const spentBy = {}
  posted.filter((r) => ['out', 'staff_expense'].includes(r.kind)).forEach((r) => { spentBy[r.head || 'Other'] = (spentBy[r.head || 'Other'] || 0) + Number(r.amount) })
  const byAcct = {}
  pp.filter((p) => p.mode === 'online').forEach((p) => { byAcct[p.channel || 'Other'] = (byAcct[p.channel || 'Other'] || 0) + Number(p.amount) })
  const acctRows = [...accounts.filter((a) => a.active !== false || byAcct[a.label]), ...Object.keys(byAcct).filter((l) => !accounts.some((a) => a.label === l)).map((l) => ({ label: l, type: 'other', active: false }))]
  const viewPhoto = async (p) => { try { const u = await api.cmPhotoUrl(p); const w = window.open(); if (w) { if (u.startsWith('data:')) w.document.write(`<img src="${u}" style="max-width:100%">`); else w.location = u } } catch (x) { setEr(x.message) } }
  const openPay = (r) => { const p = payBy[r.payment_id] || r.payment; if (p) setHist({ paymentId: p.id, clientId: p.client_id }) }
  const clearAll = () => { setMode('all'); setAcct(''); setHead(''); setWhat(''); setQ('') }
  const lastC = data.closings[0]
  return (
    <>
      <div className="phead">
        <div><h1>Day Book</h1><p className="sub">Every client payment (cash and online), field cash and expenses, day by day · office money is in Office Cash and Bank</p></div>
        <div className="btnrow">
          <button className="ghost" onClick={() => downloadCSV(`day-book-${from}-to-${to}`, days.flatMap((x) => x.lines), [['Date', 'entry_date'], ['No.', 'entry_no'], ['Type', (r) => (KIND[r.kind] ? KIND[r.kind][0] : 'Client payment')], ['Source', (r) => srcOf(r)[1]], ['Paid to / received from', 'party'], ['Description', 'description'], ['Head', 'head'], ['In', (r) => (EFFECT[r.kind] > 0 || r.kind === 'online' || r.kind === 'nobox' ? r.amount : '')], ['Out', (r) => (EFFECT[r.kind] < 0 ? r.amount : '')], ['Staff spent', (r) => (r.kind === 'staff_expense' ? r.amount : '')], ['Cash balance', (r) => r.run ?? ''], ['Status', 'status']])}>Export to Excel</button>
          {lvl('cms') >= 2 && <button className="primary" onClick={() => setForm('out')}>New entry</button>}
        </div>
      </div>
      {msg && <div className="alert good">{msg}</div>}
      <Err msg={er} />
      <div className="kpis">
        <button className="kpi" onClick={() => setBoxInfo(true)}><span className="kl">Cash in box now</span><span className="kv">Rs {n0(nowBox)}</span><span className="ks">Click to see where it came from</span></button>
        <button className={'kpi good' + (what === 'received' ? ' on' : '')} onClick={() => { clearAll(); setWhat('received') }}><span className="kl">Received from clients · these dates</span><span className="kv">Rs {n0(recCash + recOnl)}</span><span className="ks">Cash Rs {n0(recCash)} · Online Rs {n0(recOnl)}{notBox.length ? ` · Rs ${n0(sumA(notBox))} not in box` : ''}</span></button>
        <button className={'kpi bad' + (what === 'spent' ? ' on' : '')} onClick={() => { clearAll(); setWhat('spent') }}><span className="kl">Spent · these dates</span><span className="kv">Rs {n0(sum((r) => ['out', 'staff_expense'].includes(r.kind)))}</span><span className="ks">Given to staff Rs {n0(sum((r) => r.kind === 'handover'))}</span></button>
        <button className="kpi" onClick={() => staffRef.current?.scrollIntoView({ behavior: 'smooth' })}><span className="kl">With staff (floats + collections)</span><span className="kv">Rs {n0(Object.values(sbal).reduce((a, v) => a + Math.max(0, v), 0))}</span><span className="ks">{staff.filter((s) => sbal[s.id] > 0).map((s) => s.name + ' ' + n0(sbal[s.id])).join(' · ') || 'Nobody'}</span></button>
      </div>
      <div className="cmgrid">
        <div className="card">
          <div className="cardh"><h2>Day closing</h2>{lvl('cms') >= 3 && <button className="primary small" onClick={() => setClosing(true)}>Close day</button>}</div>
          <p className="muted small" style={{ marginTop: 0 }}>{lastC ? <>Last closed <b>{fmtDate(lastC.close_date)}</b>: book Rs {n0(lastC.book_balance)}, counted Rs {n0(lastC.counted)}, {Number(lastC.difference) ? <span className="bad">difference Rs {n0(lastC.difference)}</span> : <span className="good">no difference</span>}. Entries up to this day are locked.</> : 'No day closed yet. Closing a day locks its entries.'}</p>
          <table className="tbl compact"><thead><tr><th>Day</th><th className="num">Book</th><th className="num">Counted</th><th className="num">Difference</th></tr></thead><tbody>
            {data.closings.slice(0, allClose ? 60 : 4).map((c) => <tr key={c.close_date} style={{ cursor: 'default' }}><td>{fmtDate(c.close_date)}{c.note && <div className="muted small">{c.note}</div>}</td><td className="num mono">{n0(c.book_balance)}</td><td className="num mono">{n0(c.counted)}</td><td className={'num mono' + (Number(c.difference) ? ' bad' : ' good')}>{Number(c.difference) ? n0(c.difference) : 'OK'}</td></tr>)}
          </tbody></table>
          {data.closings.length > 4 && <button className="ghost small" onClick={() => setAllClose(!allClose)}>{allClose ? 'Show fewer' : `Show all ${data.closings.length}`}</button>}
        </div>
        <div className="card">
          <div className="cardh"><h2>Account heads</h2>{lvl('cms') >= 3 && <button className="ghost small" onClick={() => setAddAcct(true)}>Add account</button>}</div>
          <p className="muted small" style={{ marginTop: 0 }}>Where client money comes in. Click one to see only its entries.</p>
          <table className="tbl compact"><tbody>
            <tr className={'click' + (acct === 'Cash' ? ' hl' : '')} onClick={() => { setAcct(acct === 'Cash' ? '' : 'Cash'); setMode('all') }}><td style={{ minWidth: 170 }}><b>Cash box</b><div className="muted small">Office cash and staff collections</div></td><td className="num mono">Rs {n0(recCash)}<div className="muted small">received · box now Rs {n0(nowBox)}</div></td><td /></tr>
            {acctRows.map((a) => (
              <tr key={a.label} className={'click' + (acct === a.label ? ' hl' : '')} onClick={() => { setAcct(acct === a.label ? '' : a.label); setMode('all') }}>
                <td style={{ minWidth: 170 }}><b className="nowrap">{a.label}</b><div className="muted small">{ACCT_TYPES[a.type] || 'Other'}{a.title ? ' · ' + a.title : ''}{a.active === false ? ' · hidden from forms' : ''}</div></td>
                <td className="num mono">Rs {n0(byAcct[a.label] || 0)}<div className="muted small">received</div></td>
                <td className="nowrap">{lvl('cms') >= 3 && <button className="ghost small" onClick={(e) => { e.stopPropagation(); run(() => api.cmSetAccount(a.label, a.active === false), a.label + (a.active === false ? ' shown in payment forms again.' : ' hidden from payment forms.')) }}>{a.active === false ? 'Show' : 'Hide'}</button>}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      </div>
      {pend.length > 0 && (
        <div className="card scrollx">
          <h2>Waiting for approval</h2>
          <table className="tbl compact">
            <tbody>
              {pend.map((p) => (
                <tr key={p.id} style={{ cursor: 'default' }}>
                  <td className="mono small">{p.entry_no}<div className="muted">{fmtDate(p.entry_date)}</div></td><td>{p.description}<div className="muted small">{p.head} · {p.party || p.staff?.name} · by {p.author?.full_name}</div></td>
                  <td className="num mono"><b>Rs {n0(p.amount)}</b></td>
                  <td className="nowrap">{lvl('cms') >= 3 && (p.created_by !== me.id || me.is_master) ? <>
                    <button className="primary small" onClick={() => run(() => api.cmCashDecide(p.id, true), p.entry_no + ' approved.')}>Approve</button>{' '}
                    <button className="ghost small" onClick={async () => { const n = await ask('Reason for rejecting'); if (n?.trim()) run(() => api.cmCashDecide(p.id, false, n), p.entry_no + ' rejected.') }}>Reject</button>
                  </> : <span className="muted small">Manager approves</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="filters">
        <div className="seg">{[['all', 'All'], ['cash', 'Cash'], ['online', 'Online']].map(([k, l]) => <button type="button" key={k} className={mode === k ? 'on' : ''} onClick={() => { setMode(k); setAcct('') }}>{l}</button>)}</div>
        <input type="search" placeholder="Search name, ID, receipt, reference, mobile" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the day book" style={{ minWidth: 220 }} />
        <label className="inl">From<input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="inl">To<input type="date" value={to} min={from} max={today()} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <button className="ghost small" onClick={() => { setFrom(monthStart()); setTo(today()) }}>This month</button>
        <select value={head} onChange={(e) => setHead(e.target.value)} aria-label="Expense head"><option value="">All heads</option>{(settings.heads || []).map((h) => <option key={h}>{h}</option>)}</select>
        {filtered && <span className="muted small">Showing {[mode !== 'all' && mode, acct, head, what === 'received' ? 'client payments' : what === 'spent' ? 'expenses' : '', ql && '"' + q.trim() + '"'].filter(Boolean).join(' · ')}{head ? ` · Rs ${n0(spentBy[head] || 0)} on ${head}` : ''} <button className="linkbtn" onClick={clearAll}>Show everything</button></span>}
      </div>
      {notBox.length > 0 && (mode !== 'online') && <div className="alert">Rs {n0(sumA(notBox))} of cash payments in these dates is not in the cash box ({notBox.length} payment{notBox.length > 1 ? 's' : ''}, marked "not in box" below). {notBox.some((r) => r.payment?.notes === 'Imported') ? 'They came from the Excel import. ' : 'They were recorded before the cash book started. '}They count in Received from clients, the same as on the overview, but they do not change the box balance.</div>}
      <div className="tablewrap">
        <table className="tbl compact cashbook">
          <thead><tr><th className="num">Sr</th><th>No.</th><th>Paid to / received from</th><th>Description</th><th>Source</th><th>Head</th><th className="num">In</th><th className="num">Out</th><th className="num">Cash balance</th><th /></tr></thead>
          <tbody>
            {days.length === 0 && <tr><td colSpan="10" className="muted pad">{filtered ? 'Nothing matches. ' : 'No entries in these dates. '}Opening cash balance Rs {n0(data.opening)}.</td></tr>}
            {[...days].reverse().map((x) => [
              <tr key={x.d + 'h'} className="dayh"><td colSpan="10">{dayName(x.d)}{x.closed && <span className="chip gray" style={{ marginLeft: 8 }}>Closed</span>}</td></tr>,
              !filtered && <tr key={x.d + 'o'} className="ob"><td /><td /><td /><td>Opening cash balance</td><td /><td /><td /><td /><td className={'num mono' + (x.ob < 0 ? ' bad' : '')}>{n0(x.ob)}</td><td /></tr>,
              ...x.lines.map((r) => {
                const [sc, sl] = srcOf(r)
                const isPay = !!r.payment_id
                return (
                  <tr key={r.id} onClick={isPay ? () => openPay(r) : undefined} title={isPay ? 'Click to see this payment and the client history' : undefined}
                    className={[isPay ? 'click' : '', r.kind === 'online' ? 'onl' : '', r.kind === 'nobox' ? 'nobox' : '', r.status === 'posted' ? (r.kind === 'staff_expense' ? 'staffx' : '') : r.status === 'pending' ? 'pend' : 'off'].filter(Boolean).join(' ')}>
                    <td className="num muted">{r.sr}</td>
                    <td className="mono small">{isPay ? <button type="button" className="linkbtn" onClick={(e) => { e.stopPropagation(); const p = payBy[r.payment_id] || r.payment; if (p) printReceipt(p, p.client, settings) }}>{(payBy[r.payment_id] || r.payment)?.receipt_no || r.entry_no}</button> : r.entry_no}{isPay && r.entry_no !== (payBy[r.payment_id] || r.payment)?.receipt_no && <div className="muted">{r.entry_no}</div>}</td>
                    <td>{r.party || r.staff?.name || '—'}{KIND[r.kind] && r.kind !== 'in' && r.kind !== 'out' && <div><span className={'chip ' + KIND[r.kind][1]}>{KIND[r.kind][0]}</span></div>}</td>
                    <td>{r.description}{r.status !== 'posted' && <div><span className={'chip ' + (r.status === 'pending' ? 'amber' : 'gray')}>{r.status === 'pending' ? 'Waiting approval' : r.status}</span></div>}{r.approver?.full_name && <div className="muted small">Approved by {r.approver.full_name}</div>}{r.cancel_reason && <div className="muted small">{r.cancel_reason}</div>}</td>
                    <td><span className={'srcchip ' + sc}>{sl}</span></td>
                    <td className="small">{r.head || ''}</td>
                    <td className="num mono good">{EFFECT[r.kind] > 0 || r.kind === 'online' || r.kind === 'nobox' ? n0(r.amount) : ''}{r.kind === 'collection' && <span className="muted" title="In the technician's hand until handed in">({n0(r.amount)} with staff)</span>}</td>
                    <td className="num mono">{EFFECT[r.kind] < 0 ? n0(r.amount) : r.kind === 'staff_expense' ? <span className="muted" title="Spent from staff cash, not from the box">({n0(r.amount)})</span> : ''}</td>
                    <td className={'num mono' + (r.run < 0 ? ' bad' : '')}>{r.status === 'posted' && r.run != null ? n0(r.run) : ''}</td>
                    <td className="nowrap" onClick={(e) => e.stopPropagation()}>
                      {r.photo_path && <button className="ghost small" onClick={() => viewPhoto(r.photo_path)}>Bill</button>}
                      {['posted', 'pending'].includes(r.status) && !x.closed && !r.payment_id && KIND[r.kind] && lvl('cms') >= 3 && <button className="ghost small" onClick={async () => { const n = await ask('Reason for cancelling ' + r.entry_no); if (n?.trim()) run(() => api.cmCashCancel(r.id, n), r.entry_no + ' cancelled.') }}>Cancel</button>}
                    </td>
                  </tr>
                )
              }),
              !filtered && <tr key={x.d + 't'} className="tot"><td /><td /><td /><td>Day total{x.onl ? ` · online Rs ${n0(x.onl)}` : ''}{x.nob ? ` · cash not in box Rs ${n0(x.nob)}` : ''} · cash closing balance</td><td /><td /><td className="num mono">{n0(x.cin + x.onl + x.nob)}</td><td className="num mono">{n0(x.cout)}</td><td className={'num mono' + (x.cb < 0 ? ' bad' : '')}>{n0(x.cb)}</td><td /></tr>,
            ])}
          </tbody>
        </table>
      </div>
      <div className="card" ref={staffRef} style={{ marginTop: 16 }}>
        <h2>Staff cash in hand (floats and collections)</h2>
        <table className="tbl compact"><tbody>
          {staff.filter((s) => s.active || sbal[s.id]).map((s) => <tr key={s.id} style={{ cursor: 'default' }}><td>{s.name}<div className="muted small">{s.role}</div></td><td className={'num mono' + (sbal[s.id] > 0 ? '' : ' muted')}>Rs {n0(sbal[s.id] || 0)}{(() => { const h = (hold || []).find((y) => y.staff_id === s.id); return h && sbal[s.id] > 0 ? <div className={'small ' + (h.hours > holdLim ? 'bad' : 'muted')}>{h.hours > holdLim ? 'Not handed in for ' : 'in hand '}{Math.max(0, Math.floor(h.hours))} h</div> : null })()}</td>
            <td className="nowrap">{lvl('cms') >= 2 && <><button className="ghost small" onClick={() => setForm({ kind: 'handover', staff_id: s.id })}>Give</button>{sbal[s.id] > 0 && <> <button className="ghost small" onClick={() => setForm({ kind: 'staff_expense', staff_id: s.id })}>Spent</button> <button className="ghost small" onClick={() => setForm({ kind: 'staff_return', staff_id: s.id, amount: sbal[s.id], description: 'Cash handed in' })}>Handed in</button></>}</>}</td></tr>)}
        </tbody></table>
      </div>
      {form && <CashForm init={typeof form === 'string' ? { kind: form } : form} settings={settings} staff={staff} sbal={sbal} lastClose={lastClose} onClose={() => setForm(null)} onSaved={(m) => { setForm(null); setMsg(m); refresh() }} />}
      {closing && <CloseDay lastClose={lastClose} onClose={() => setClosing(false)} onSaved={(m) => { setClosing(false); setMsg(m); refresh() }} />}
      {hist && <PaymentHistory {...hist} settings={settings} onClose={() => setHist(null)} />}
      {boxInfo && <BoxBreakdown lastClose={lastC} nowBox={nowBox} onPay={(r) => { setBoxInfo(false); openPay(r) }} onClose={() => setBoxInfo(false)} />}
      {addAcct && <AccountForm onClose={() => setAddAcct(false)} onSaved={(m) => { setAddAcct(false); setMsg(m); refresh() }} />}
    </>
  )
}

// Where the cash in the box came from: last counted closing + every movement since
function BoxBreakdown({ lastClose, nowBox, onPay, onClose }) {
  const start = lastClose ? addDays(lastClose.close_date, 1) : monthStart()
  const { data, err } = useLoad(() => api.cmCash(start, today()), [start])
  const rows = (data?.rows || []).filter((r) => r.status === 'posted' && EFFECT[r.kind])
  const grp = [
    ['Client payments received at the office', (r) => r.kind === 'in' && r.payment_id, 1],
    ['Other cash in', (r) => r.kind === 'in' && !r.payment_id, 1],
    ['Handed in by staff', (r) => r.kind === 'staff_return', 1],
    ['Expenses paid from the box', (r) => r.kind === 'out', -1],
    ['Given to staff', (r) => r.kind === 'handover', -1],
  ].map(([l, f, s]) => ({ l, s, items: rows.filter(f), t: rows.filter(f).reduce((a, r) => a + Number(r.amount), 0) }))
  const [open, setOpen] = useState('')
  return (
    <Modal title="Cash in box now: where it came from" onClose={onClose} wide>
      {err && <div className="err">{err}</div>}
      {!data ? <p className="muted">Loading</p> : <>
        <table className="tbl compact">
          <tbody>
            <tr style={{ cursor: 'default' }}><td><b>{lastClose ? 'Counted at day closing, ' + fmtDate(lastClose.close_date) : 'Opening balance, ' + fmtDate(addDays(start, -1))}</b>{lastClose && Number(lastClose.difference) ? <div className="muted small">Book said Rs {n0(lastClose.book_balance)}, difference Rs {n0(lastClose.difference)}</div> : null}</td><td className="num mono"><b>{n0(data.opening)}</b></td></tr>
            {grp.map((g) => [
              <tr key={g.l} className={g.items.length ? 'click' : ''} onClick={() => g.items.length && setOpen(open === g.l ? '' : g.l)} style={g.items.length ? undefined : { cursor: 'default' }}>
                <td>{g.s > 0 ? 'Plus' : 'Less'}: {g.l} <span className="muted small">({g.items.length}{g.items.length ? (open === g.l ? ', click to hide' : ', click to see') : ''})</span></td>
                <td className={'num mono' + (g.s > 0 ? ' good' : ' bad')}>{g.s > 0 ? '+' : '-'}{n0(g.t)}</td>
              </tr>,
              open === g.l && g.items.map((r) => (
                <tr key={r.id} className={r.payment_id ? 'click' : ''} onClick={() => r.payment_id && onPay(r)} style={r.payment_id ? undefined : { cursor: 'default' }}>
                  <td className="small" style={{ paddingLeft: 24 }}>{fmtDate(r.entry_date)} · {r.entry_no} · {r.party || r.staff?.name || ''} · {r.description}</td><td className="num mono small">{n0(r.amount)}</td>
                </tr>
              )),
            ])}
            <tr className="tot" style={{ cursor: 'default' }}><td><b>Cash in box now</b></td><td className="num mono"><b>{n0(data.opening + grp.reduce((a, g) => a + g.s * g.t, 0))}</b></td></tr>
          </tbody>
        </table>
        {Math.round(data.opening + grp.reduce((a, g) => a + g.s * g.t, 0)) !== Math.round(nowBox) && <p className="muted small">Entries dated after today are not included.</p>}
        <p className="muted small">Cash collected by staff is not in the box until they hand it in. Online payments go to the bank or wallet, not the box.</p>
      </>}
    </Modal>
  )
}

function CashForm({ init, settings, staff, sbal, lastClose, onClose, onSaved }) {
  const { lvl } = useApp()
  const [f, setF] = useState({ kind: 'out', entry_date: today(), amount: '', party: '', description: '', head: '', staff_id: '', photo_path: '', ...init })
  const [file, setFile] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const needStaff = ['handover', 'staff_expense', 'staff_return'].includes(f.kind), needHead = ['out', 'staff_expense'].includes(f.kind)
  const lim = Number(settings.approval_limit || 0)
  const save = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      let photo = f.photo_path
      if (file) photo = await api.uploadCmPhoto(file)
      await api.cmCashEntry({ ...f, photo_path: photo })
      const pending = needHead && lim > 0 && Number(f.amount) > lim && lvl('cms') < 3
      onSaved(pending ? `Saved. Rs ${n0(f.amount)} is above Rs ${n0(lim)}, so a manager has been asked to approve it.` : 'Entry saved.')
    } catch (x) { setErr(x.message) }
    setBusy(false)
  }
  const sname = staff.find((s) => s.id === Number(f.staff_id))?.name
  return (
    <Modal title="Cash book entry" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <div className="seg wrap">{Object.entries(KIND).filter(([k]) => k !== 'collection').map(([k, [l]]) => <button type="button" key={k} className={f.kind === k ? 'on' : ''} onClick={() => setF({ ...f, kind: k })}>{l}</button>)}</div>
        <p className="muted small" style={{ margin: 0 }}>{{ in: 'Money coming into the cash box (from office, collection handed in).', out: 'Money paid from the cash box.', handover: 'Cash given to a staff member to spend in the field.', staff_expense: 'What a staff member spent from the cash given to them. The box does not change.', staff_return: 'Cash a staff member hands in to the box: unspent float or money collected from clients.' }[f.kind]}</p>
        <div className="cols2">
          <label>Date<input type="date" value={f.entry_date} min={lastClose ? addDays(lastClose, 1) : undefined} max={today()} onChange={set('entry_date')} /></label>
          <label>Amount (Rs)<input type="number" min="1" step="any" value={f.amount} onChange={set('amount')} required autoFocus /></label>
          {needStaff ? <label>Staff<select value={f.staff_id} onChange={set('staff_id')} required><option value="">Select</option>{staff.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}{sbal[s.id] ? ' · has Rs ' + n0(sbal[s.id]) : ''}</option>)}</select></label>
            : <label>{f.kind === 'in' ? 'Received from' : 'Paid to'}<input value={f.party} onChange={set('party')} list="cm-staff-names" /><datalist id="cm-staff-names">{staff.map((s) => <option key={s.id} value={s.name} />)}</datalist></label>}
          {needHead && <label>Expense head<select value={f.head} onChange={set('head')} required><option value="">Select</option>{(settings.heads || []).map((h) => <option key={h}>{h}</option>)}</select></label>}
        </div>
        <label>Description<input value={f.description} onChange={set('description')} required placeholder={f.kind === 'out' ? 'e.g. Staff lunch, Service bike patrol' : f.kind === 'in' ? 'e.g. Cash received from office' : 'e.g. Float for complaint visits'} /></label>
        {needHead && <label>Photo of the bill (optional)<input type="file" accept="image/*" capture="environment" onChange={(e) => setFile(e.target.files?.[0] || null)} /></label>}
        {needHead && lim > 0 && Number(f.amount) > lim && lvl('cms') < 3 && <div className="alert">Above Rs {n0(lim)}: this goes to a manager for approval before it counts.</div>}
        {f.kind === 'staff_expense' && sname && <p className="muted small" style={{ margin: 0 }}>{sname} has Rs {n0(sbal[f.staff_id] || 0)} in hand.</p>}
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={busy}>{busy ? 'Saving' : 'Save entry'}</button></div>
      </form>
    </Modal>
  )
}

function CloseDay({ lastClose, onClose, onSaved }) {
  const [d, setD] = useState(today())
  const [book, setBook] = useState(null)
  const [counted, setCounted] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => { let live = true; api.cmBoxBalance(d).then((v) => live && setBook(v)); return () => { live = false } }, [d])
  const diff = counted === '' || book == null ? 0 : Number(counted) - book
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.cmCloseDay(d, counted, note); onSaved(`Cash book closed for ${fmtDate(d)}. Entries up to this day are now locked.`) } catch (x) { setErr(x.message) } }
  return (
    <Modal title="Close the day" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <p className="muted small" style={{ margin: 0 }}>Count the cash in the box and enter it. After closing, nobody can add or cancel entries on or before this day.{lastClose ? ' Last closed: ' + fmtDate(lastClose) + '.' : ''}</p>
        <div className="cols2">
          <label>Day<input type="date" value={d} min={lastClose ? addDays(lastClose, 1) : undefined} max={today()} onChange={(e) => setD(e.target.value)} /></label>
          <label>Book balance<input value={book == null ? '' : 'Rs ' + n0(book)} readOnly /></label>
          <label>Cash counted (Rs)<input type="number" min="0" step="any" value={counted} onChange={(e) => setCounted(e.target.value)} required autoFocus /></label>
          <label>Difference<input value={counted === '' ? '' : (diff > 0 ? '+' : '') + n0(diff)} readOnly className={diff ? 'bad' : ''} /></label>
        </div>
        {diff !== 0 && <label>Why is there a difference<input value={note} onChange={(e) => setNote(e.target.value)} required /></label>}
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Close day</button></div>
      </form>
    </Modal>
  )
}
