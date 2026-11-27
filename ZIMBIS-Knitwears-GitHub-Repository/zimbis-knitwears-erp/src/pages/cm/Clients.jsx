import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../../api'
import { useApp } from '../../App'
import { useLoad, Loading, Err, ask } from '../../components/ui'
import { fmtDate, telLink, fmtDT, waLink } from '../../lib/util'
import { useCmBase, ClientForm, PaymentForm, BillForm, ComplaintForm, CLST, CST, n0, monthLabel, reminderLink, downloadCSV, printReceipt, warranty } from './common'
import { ComplaintView } from './Complaints'

const activeSys = (c) => (c.systems || []).filter((x) => x.active !== false)

export default function CmClients() {
  const { lvl, refresh } = useApp()
  const nav = useNavigate()
  const { settings } = useCmBase()
  const { data, err } = useLoad(() => api.cmClients())
  const [q, setQ] = useState('')
  const [st, setSt] = useState('active')
  const [area, setArea] = useState('')
  const [sysT, setSysT] = useState('')
  const [wf, setWf] = useState('')
  const [dueOnly, setDueOnly] = useState(false)
  const [edit, setEdit] = useState(null)
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const areas = [...new Set(data.map((c) => c.area).filter(Boolean))].sort()
  const allSys = data.flatMap((c) => activeSys(c).map((s) => ({ ...s, c })))
  const types = [...new Set(allSys.map((s) => s.system_type))].sort()
  const ql = q.toLowerCase().trim(), qd = ql.replace(/\D/g, '')
  const wOf = (c) => activeSys(c).map((s) => warranty(s))
  const rows = data.filter((c) => (!st || c.status === st) && (!area || c.area === area) && (!dueOnly || Number(c.dues.balance) > 0) &&
    (!sysT || activeSys(c).some((s) => s.system_type === sysT)) &&
    (!wf || (wf === 'in' ? wOf(c).some((w) => w.ok) : wf === 'soon' ? wOf(c).some((w) => w.soon) : wOf(c).length && wOf(c).every((w) => !w.ok))) &&
    (!ql || [c.name, c.client_no, c.app_id, c.file_no, c.contact_person, c.area, c.ref_by].some((x) => x && x.toLowerCase().includes(ql)) || (qd.length >= 4 && [c.mobile_norm, (c.whatsapp || '').replace(/\D/g, '')].some((x) => (x || '').includes(qd)))))
  const inService = data.filter((c) => c.status === 'active')
  const owed = data.filter((c) => Number(c.dues.balance) > 0)
  const underW = allSys.filter((s) => warranty(s).ok)
  const soon = allSys.filter((s) => warranty(s).soon)
  const byType = types.map((t) => [t, allSys.filter((s) => s.system_type === t).length]).sort((a, b) => b[1] - a[1])
  return (
    <>
      <div className="phead">
        <div><h1>Clients</h1><p className="sub">Every site with its systems, install dates and warranty · search by site address, contact person, App ID or number</p></div>
        <div className="btnrow">
          <button className="ghost" onClick={() => downloadCSV('clients', rows, [['File No.', 'file_no'], ['App ID', 'app_id'], ['Status', (c) => CLST[c.status][0]], ['Site address', 'name'], ['Area', 'area'], ['Contact person', 'contact_person'], ['Contact no', 'mobile'], ['WhatsApp', 'whatsapp'], ['Email', 'email'],
            ['Systems', (c) => activeSys(c).map((s) => s.system_type).join(', ')], ['Install dates', (c) => activeSys(c).map((s) => s.install_date || '').join(', ')], ['Ref. by', 'ref_by'], ['Remarks', 'notes'], ['Balance', (c) => c.dues.balance]])}>Export to Excel</button>
          {lvl('cms') >= 2 && <button className="primary" onClick={() => setEdit({})}>New client</button>}
        </div>
      </div>
      <div className="kpis">
        <button className="kpi" onClick={() => { setSt('active'); setDueOnly(false); setWf('') }}><span className="kl">In service</span><span className="kv">{inService.length}</span><span className="ks">{data.filter((c) => c.status === 'paused').length} no service · {data.length} total</span></button>
        <div className="kpi"><span className="kl">Systems installed</span><span className="kv">{allSys.length}</span><span className="ks">{byType.slice(0, 3).map(([t, n]) => t + ' ' + n).join(' · ')}</span></div>
        <button className="kpi good" onClick={() => { setWf('in'); setSt('') }}><span className="kl">Under warranty</span><span className="kv">{underW.length}</span><span className="ks">systems</span></button>
        <button className={'kpi' + (soon.length ? ' warn' : '')} onClick={() => { setWf('soon'); setSt('') }}><span className="kl">Warranty ends in 30 days</span><span className="kv">{soon.length}</span><span className="ks">Offer them a service plan</span></button>
        <button className={'kpi' + (owed.length ? ' bad' : '')} onClick={() => { setDueOnly(true); setSt('') }}><span className="kl">Clients with dues</span><span className="kv">{owed.length}</span><span className="ks">Rs {n0(owed.reduce((a, c) => a + Number(c.dues.balance), 0))}</span></button>
      </div>
      <div className="filters">
        <input className="search" placeholder="Search site address, contact person, App ID, file no, number" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={st} onChange={(e) => setSt(e.target.value)}><option value="">All statuses</option>{Object.entries(CLST).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        <select value={sysT} onChange={(e) => setSysT(e.target.value)}><option value="">All systems</option>{byType.map(([t, n]) => <option key={t} value={t}>{t} ({n})</option>)}</select>
        <select value={wf} onChange={(e) => setWf(e.target.value)}><option value="">Any warranty</option><option value="in">Under warranty</option><option value="soon">Ending in 30 days</option><option value="out">Warranty ended</option></select>
        <select value={area} onChange={(e) => setArea(e.target.value)}><option value="">All areas</option>{areas.map((a) => <option key={a}>{a}</option>)}</select>
        <label className="chk"><input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} /> With dues</label>
        <span className="muted small">{rows.length} shown</span>
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>App ID</th><th>Site address</th><th>Contact</th><th>Systems</th><th className="num">Balance</th><th>Status</th></tr></thead>
          <tbody>
            {rows.slice(0, 500).map((c) => (
              <tr key={c.id} onClick={() => nav('/cm-clients/' + c.id)}>
                <td className="mono small">{c.app_id || c.client_no}{c.file_no && <div className="muted">File {c.file_no}</div>}</td>
                <td><b>{c.name}</b>{c.area && c.name.indexOf(c.area) < 0 && <div className="muted small">{c.area}</div>}</td>
                <td onClick={(e) => e.stopPropagation()}>{c.contact_person || <span className="muted">—</span>}{c.mobile && <div className="small"><a href={telLink(c.mobile)}>{c.mobile}</a></div>}</td>
                <td>{activeSys(c).length ? activeSys(c).map((s) => { const w = warranty(s); return <div key={s.id} className="sysline"><span>{s.system_type}</span><span className="muted small">{s.install_date ? fmtDate(s.install_date) : 'no date'}</span><span className={'wdot ' + (w.ok ? (w.soon ? 'amber' : 'green') : 'gray')} title={w.label} /></div> }) : <span className="muted small">No system</span>}</td>
                <td className={'num mono' + (Number(c.dues.balance) > 0 ? ' bad' : '')}>{Number(c.dues.balance) > 0 ? n0(c.dues.balance) : Number(c.dues.balance) < 0 ? <span className="good">Advance {n0(-c.dues.balance)}</span> : '—'}</td>
                <td><span className={'chip ' + CLST[c.status][1]}>{CLST[c.status][0]}</span></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan="6" className="muted pad">No clients match. {data.length === 0 && 'Add your first client or import your Excel client list on Setup & Import.'}</td></tr>}
          </tbody>
        </table>
        {rows.length > 500 && <div className="muted small pad">Showing first 500 of {rows.length}. Narrow the search to see the rest.</div>}
      </div>
      <div className="muted small" style={{ marginTop: 8 }}>Dot after each system: green under warranty, amber ends within 30 days, grey warranty ended.</div>
      {edit && <ClientForm c={edit} settings={settings} onClose={() => setEdit(null)} onSaved={(id) => { setEdit(null); refresh(); nav('/cm-clients/' + id) }} />}
    </>
  )
}

export function CmClientDetail() {
  const { id } = useParams()
  const { lvl, refresh } = useApp()
  const { settings, staff } = useCmBase()
  const { data: c, err } = useLoad(() => api.getCmClient(id), [id])
  const { data: due } = useLoad(() => api.cmBillStatus())
  const [tab, setTab] = useState('Systems')
  const [modal, setModal] = useState(null)
  const [view, setView] = useState(null)
  const [msg, setMsg] = useState('')
  const [er, setEr] = useState('')
  if (err) return <Err msg={err} />
  if (!c || !due) return <Loading />
  const run = async (fn, m) => { setEr(''); try { await fn(); setMsg(m); refresh() } catch (x) { setMsg(''); setEr(x.message) } }
  const lines = [
    ...c.bills.map((b) => ({ d: b.created_at.slice(0, 10), sort: b.created_at, no: b.bill_no, text: b.description, debit: b.status === 'open' ? Number(b.amount) : 0, credit: 0, off: b.status !== 'open', obj: b, type: 'bill' })),
    ...c.payments.map((p) => ({ d: p.pay_date, sort: p.created_at, no: p.receipt_no, text: (p.mode === 'cash' ? 'Paid in cash' + (p.staff?.name ? ' to ' + p.staff.name : '') : 'Paid via ' + p.channel + (p.reference ? ' · ' + p.reference : '')) + (p.notes && p.notes !== 'Imported' ? ' · ' + p.notes : ''), debit: 0, credit: p.status === 'posted' ? Number(p.amount) : 0, off: p.status !== 'posted', obj: p, type: 'pay' })),
  ].sort((a, b) => a.d.localeCompare(b.d) || a.sort.localeCompare(b.sort))
  let bal = 0
  lines.forEach((l) => { bal += l.debit - l.credit; l.bal = bal })
  const wa = reminderLink({ ...c, mobile: c.whatsapp || c.mobile }, settings)
  const sys = activeSys(c)
  const openC = c.complaints.filter((x) => ['new', 'in_progress'].includes(x.status)).length
  const cWithClient = c.complaints.map((x) => ({ ...x, client: { id: c.id, name: c.name, app_id: c.app_id } }))
  return (
    <>
      <div className="crumb"><Link to="/cm-clients">Clients</Link> / {c.app_id || c.client_no}</div>
      <div className="phead">
        <div>
          <h1>{c.name} <span className={'chip ' + CLST[c.status][1]} style={{ verticalAlign: 'middle' }}>{CLST[c.status][0]}</span></h1>
          <p className="sub">{[c.contact_person, c.mobile, c.area, c.app_id && 'App ID ' + c.app_id, c.file_no && 'File ' + c.file_no].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="btnrow">
          {wa && Number(c.dues.balance) > 0 && <a className="btn" href={wa} target="_blank" rel="noreferrer">WhatsApp reminder</a>}
          {!(wa && Number(c.dues.balance) > 0) && (c.whatsapp || c.mobile) && waLink(c.whatsapp || c.mobile) && <a className="btn ghost" href={waLink(c.whatsapp || c.mobile)} target="_blank" rel="noreferrer">WhatsApp</a>}
          {c.mobile && <a className="btn ghost" href={telLink(c.mobile)}>Call</a>}
          {lvl('cms') >= 2 && <>
            <button className="ghost" onClick={() => setModal('edit')}>Edit</button>
            <button className="ghost" onClick={() => setModal('bill')}>New invoice</button>
            <button className="ghost" onClick={() => setModal('pay')}>Record payment</button>
            <button className="primary" onClick={() => setModal('complaint')}>New complaint</button>
          </>}
        </div>
      </div>
      {msg && <div className="alert good">{msg}</div>}
      <Err msg={er} />
      <div className="kpis">
        <div className="kpi"><span className="kl">Systems</span><span className="kv">{sys.length}</span><span className="ks">{sys.filter((s) => warranty(s).ok).length} under warranty</span></div>
        <div className={'kpi' + (openC ? ' warn' : '')}><span className="kl">Complaints</span><span className="kv">{c.complaints.length}</span><span className="ks">{openC} open · {c.complaints.filter((x) => x.equipment_changed).length} with parts changed</span></div>
        <div className={'kpi' + (Number(c.dues.balance) > 0 ? ' bad' : ' good')}><span className="kl">{Number(c.dues.balance) < 0 ? 'Advance paid' : 'Balance due'}</span><span className="kv">Rs {n0(Math.abs(c.dues.balance))}</span><span className="ks">{c.dues.months_due ? `${c.dues.months_due} unpaid invoice(s)` : 'All paid'}</span></div>
        <div className="kpi"><span className="kl">Last payment</span><span className="kv">{c.dues.last_payment ? fmtDate(c.dues.last_payment) : '—'}</span><span className="ks">Total paid Rs {n0(c.dues.paid)}</span></div>
      </div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="tabs">{['Systems', 'Complaints', 'Statement', 'Details'].map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
        {tab === 'Statement' && <button className="small ghost" onClick={() => downloadCSV((c.app_id || c.client_no) + '-statement', lines, [['Date', 'd'], ['No.', 'no'], ['Details', 'text'], ['Invoice', 'debit'], ['Paid', 'credit'], ['Balance', 'bal']])}>Export statement</button>}
      </div>
      {tab === 'Systems' && (
        <div className="tablewrap">
          <table className="tbl compact">
            <thead><tr><th>System</th><th>Installed on</th><th className="num">Warranty</th><th>Warranty status</th><th className="num">Complaints</th><th>Last complaint</th></tr></thead>
            <tbody>
              {(c.systems || []).map((s) => { const w = warranty(s), cs = c.complaints.filter((x) => x.system_id === s.id); return (
                <tr key={s.id} className={s.active === false ? 'off' : ''} style={{ cursor: 'default' }}>
                  <td><b>{s.system_type}</b>{s.active === false && <span className="chip gray" style={{ marginLeft: 6 }}>Removed</span>}</td>
                  <td>{s.install_date ? fmtDate(s.install_date) : <span className="muted">Not saved</span>}</td><td className="num">{s.warranty_months} months</td>
                  <td><span className={'chip ' + w.cls}>{w.label}</span></td><td className="num">{cs.length || ''}</td><td className="small">{cs[0] ? fmtDate(cs[0].opened_at) + ' · ' + cs[0].description : ''}</td>
                </tr>) })}
              {(c.systems || []).length === 0 && <tr><td colSpan="6" className="muted pad">No system saved. Use Edit to add the systems installed at this site.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {tab === 'Complaints' && (
        <div className="tablewrap">
          <table className="tbl compact">
            <thead><tr><th>ID</th><th>Opened</th><th>System</th><th>Complaint</th><th>Technician</th><th>Invoice</th><th>Status</th></tr></thead>
            <tbody>
              {cWithClient.map((x) => (
                <tr key={x.id} onClick={() => setView(x)}>
                  <td className="mono"><b>{x.complaint_no}</b></td><td className="nowrap">{fmtDT(x.opened_at)}</td><td>{x.system?.system_type || '—'}</td>
                  <td>{x.description}{x.parts && <div className="muted small">Changed: {x.parts}</div>}{x.resolution && <div className="muted small">{x.resolution}</div>}</td>
                  <td>{x.staff?.name || '—'}</td>
                  <td className="nowrap">{x.bill ? <>Rs {n0(x.charge)} <span className={'chip ' + (due[x.bill.id] > 0 ? 'red' : 'green')}>{due[x.bill.id] > 0 ? 'Unpaid' : 'Paid'}</span></> : ''}</td>
                  <td><span className={'chip ' + CST[x.status][1]}>{CST[x.status][0]}</span></td>
                </tr>
              ))}
              {c.complaints.length === 0 && <tr><td colSpan="7" className="muted pad">No complaints</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {tab === 'Statement' && (
        <div className="tablewrap">
          <table className="tbl compact">
            <thead><tr><th>Date</th><th>No.</th><th>Details</th><th className="num">Invoice</th><th className="num">Paid</th><th className="num">Balance</th><th /></tr></thead>
            <tbody>
              {[...lines].reverse().map((l) => (
                <tr key={l.no} className={l.off ? 'off' : ''} style={{ cursor: 'default' }}>
                  <td className="nowrap">{fmtDate(l.d)}</td><td className="mono small">{l.no}</td>
                  <td>{l.text}{l.off && <span className="chip gray" style={{ marginLeft: 6 }}>Cancelled</span>}{l.off && l.obj.cancel_reason && <div className="muted small">{l.obj.cancel_reason}</div>}</td>
                  <td className="num mono">{l.debit ? n0(l.debit) : ''}</td><td className="num mono good">{l.credit ? n0(l.credit) : ''}</td><td className={'num mono' + (l.bal > 0 ? ' bad' : '')}>{n0(l.bal)}</td>
                  <td className="nowrap">
                    {l.type === 'pay' && <button className="ghost small" onClick={() => printReceipt(l.obj, c, settings)}>Receipt</button>}{' '}
                    {!l.off && lvl('cms') >= 3 && <button className="ghost small" onClick={async () => { const r = await ask(`Reason for cancelling ${l.no}`); if (r?.trim()) run(() => (l.type === 'bill' ? api.cancelCmBill(l.obj.id, r) : api.cancelCmPayment(l.obj.id, r)), l.no + ' cancelled.') }}>Cancel</button>}
                  </td>
                </tr>
              ))}
              {lines.length === 0 && <tr><td colSpan="7" className="muted pad">No invoices or payments yet. Invoices are made when a complaint is closed with a charge.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {tab === 'Details' && (
        <div className="card">
          <dl className="dl">
            <dt>Site address</dt><dd>{c.name}</dd><dt>Area / city</dt><dd>{[c.area, c.city].filter(Boolean).join(', ') || '—'}</dd>
            <dt>Contact person</dt><dd>{c.contact_person || '—'}</dd><dt>Contact no</dt><dd>{c.mobile || '—'}</dd><dt>WhatsApp</dt><dd>{c.whatsapp || c.mobile || '—'}</dd>
            <dt>Email</dt><dd>{c.email || '—'}</dd><dt>File no. / App ID</dt><dd className="mono">{c.file_no || '—'} / {c.app_id || '—'}</dd>
            <dt>Reference by</dt><dd>{c.ref_by || '—'}</dd><dt>Remarks</dt><dd>{c.notes || '—'}</dd><dt>System code</dt><dd className="mono">{c.client_no}</dd>
          </dl>
        </div>
      )}
      {modal === 'edit' && <ClientForm c={c} settings={settings} onClose={() => setModal(null)} onSaved={() => { setModal(null); setMsg('Client saved.'); refresh() }} />}
      {modal === 'pay' && <PaymentForm client={c} settings={settings} staff={staff} onClose={() => setModal(null)} onSaved={(pid, m) => { setModal(null); setMsg(m); refresh() }} />}
      {modal === 'bill' && <BillForm client={c} onClose={() => setModal(null)} onSaved={() => { setModal(null); setMsg('Invoice made.'); refresh() }} />}
      {modal === 'complaint' && <ComplaintForm client={c} clients={[c]} settings={settings} staff={staff} onClose={() => setModal(null)} onSaved={() => { setModal(null); setMsg('Complaint registered.'); setTab('Complaints'); refresh() }} />}
      {view && <ComplaintView c={view} due={due} clients={[c]} settings={settings} staff={staff} onClose={() => setView(null)} onDone={(m) => { setView(null); setMsg(m); refresh() }} />}
    </>
  )
}
