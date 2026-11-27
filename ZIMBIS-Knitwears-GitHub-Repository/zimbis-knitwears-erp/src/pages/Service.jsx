import { useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import { rs, fmtDate, fmtDT, telLink, waLink } from '../lib/util'

export const TST = { open: ['Open', 'red'], assigned: ['Assigned', 'blue'], in_progress: ['In progress', 'blue'], on_hold: ['On hold', 'amber'], resolved: ['Resolved', 'green'], closed: ['Closed', 'gray'], cancelled: ['Cancelled', 'gray'] }
export const COV = { warranty: ['In warranty', 'green'], amc: ['Under AMC', 'blue'], chargeable: ['Chargeable', 'amber'] }
const PRI = { urgent: ['Urgent', 'red'], high: ['High', 'amber'], normal: ['Normal', 'gray'], low: ['Low', 'gray'] }
const CHANNELS = { phone: 'Phone call', whatsapp: 'WhatsApp', email: 'Email', visit: 'Walk-in / visit', website: 'Website' }
const live = (t) => ['open', 'assigned', 'in_progress', 'on_hold'].includes(t.status)
export const slaLeft = (t) => {
  if (!live(t)) return null
  const h = (new Date(t.sla_due) - Date.now()) / 3600000
  return h < 0 ? ['Overdue ' + fmtHrs(-h), 'red'] : h < 4 ? [fmtHrs(h) + ' left', 'amber'] : [fmtHrs(h) + ' left', 'gray']
}
const fmtHrs = (h) => (h >= 48 ? Math.round(h / 24) + ' days' : Math.max(1, Math.round(h)) + ' h')

export default function Service() {
  const { me, lvl } = useApp()
  const nav = useNavigate()
  const { data, err } = useLoad(() => api.listTickets())
  const [st, setSt] = useState('live')
  const [cov, setCov] = useState('')
  const [mine, setMine] = useState(lvl('service') === 2)
  const [q, setQ] = useState('')
  const [form, setForm] = useState(false)
  if (err) return <Err msg={err} />
  if (!data) return <Loading />

  const open = data.filter(live)
  const overdue = open.filter((t) => new Date(t.sla_due) < new Date())
  const unassigned = open.filter((t) => !t.assigned_to)
  const month = new Date().toISOString().slice(0, 7)
  const doneM = data.filter((t) => ['resolved', 'closed'].includes(t.status) && (t.resolved_at || '').slice(0, 7) === month)
  const avgH = doneM.length ? Math.round(doneM.reduce((a, t) => a + (new Date(t.resolved_at) - new Date(t.created_at)) / 3600000, 0) / doneM.length) : null
  const ql = q.toLowerCase()
  const rows = data.filter((t) => (st === 'live' ? live(t) : st === 'overdue' ? live(t) && new Date(t.sla_due) < new Date() : !st || t.status === st) &&
    (!cov || t.coverage === cov) && (!mine || t.assigned_to === me.id) &&
    (!ql || [t.ticket_no, t.company?.name, t.complaint, t.caller_name, t.installation?.serial_no].some((x) => x && x.toLowerCase().includes(ql))))

  return (
    <>
      <div className="phead">
        <div><h1>Complaints &amp; Service</h1><p className="sub">Every complaint is checked against warranty and AMC automatically</p></div>
        <button className="primary" onClick={() => setForm(true)}>Log complaint</button>
      </div>
      {lvl('service') >= 1 && (
        <div className="kpis">
          <button className="kpi" onClick={() => setSt('live')}><span className="kl">Open jobs</span><span className="kv">{open.length}</span><span className="ks">{open.filter((t) => t.coverage === 'chargeable').length} chargeable</span></button>
          <button className={'kpi' + (overdue.length ? ' bad' : ' good')} onClick={() => setSt('overdue')}><span className="kl">Past response time</span><span className="kv">{overdue.length}</span><span className="ks">SLA by priority</span></button>
          <button className={'kpi' + (unassigned.length ? ' warn' : '')} onClick={() => setSt('open')}><span className="kl">Not assigned</span><span className="kv">{unassigned.length}</span></button>
          <div className="kpi good"><span className="kl">Fixed this month</span><span className="kv">{doneM.length}</span><span className="ks">{avgH === null ? '—' : 'avg ' + fmtHrs(avgH) + ' to fix'}</span></div>
        </div>
      )}
      {overdue.length > 0 && lvl('service') >= 3 && <div className="alert">{overdue.length} job{overdue.length > 1 ? 's are' : ' is'} past the promised response time.</div>}
      <div className="filters">
        <input className="search" placeholder="Search ticket, client, complaint, serial no." value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={st} onChange={(e) => setSt(e.target.value)}>
          <option value="live">Open (all active)</option><option value="overdue">Past response time</option>
          {Object.entries(TST).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}<option value="">All</option>
        </select>
        <select value={cov} onChange={(e) => setCov(e.target.value)}><option value="">All coverage</option>{Object.entries(COV).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        {lvl('service') >= 1 && <label className="chk"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> My jobs</label>}
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Ticket</th><th>Client</th><th>Complaint</th><th>Coverage</th><th>Priority</th><th>Technician</th><th>Response</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((t) => {
              const s = slaLeft(t)
              return (
                <tr key={t.id} onClick={() => nav('/service/' + t.id)}>
                  <td className="mono"><b>{t.ticket_no}</b><div className="muted small" style={{ fontFamily: 'inherit' }}>{fmtDT(t.created_at)}</div></td>
                  <td>{t.company?.name}{t.installation && <div className="muted small">{t.installation.description}{t.installation.serial_no ? ' · ' + t.installation.serial_no : ''}</div>}</td>
                  <td>{t.complaint}</td>
                  <td><span className={'chip ' + COV[t.coverage][1]}>{COV[t.coverage][0]}</span></td>
                  <td><span className={'chip ' + PRI[t.priority][1]}>{PRI[t.priority][0]}</span></td>
                  <td className="small">{t.tech?.full_name || <span className="bad">Not assigned</span>}</td>
                  <td>{s ? <span className={'chip ' + s[1]}>{s[0]}</span> : <span className="muted small">{t.resolved_at ? 'Fixed ' + fmtDate(t.resolved_at) : '—'}</span>}</td>
                  <td><span className={'chip ' + TST[t.status][1]}>{TST[t.status][0]}</span></td>
                </tr>
              )
            })}
            {rows.length === 0 && <tr><td colSpan="8" className="muted pad">No complaints</td></tr>}
          </tbody>
        </table>
      </div>
      {form && <TicketForm onClose={() => setForm(false)} onSaved={(id) => { setForm(false); nav('/service/' + id) }} />}
    </>
  )
}

export function TicketForm({ onClose, onSaved, preset }) {
  const { data: ins } = useLoad(() => api.listInstallations())
  const { data: comps } = useLoad(() => api.listCompanies())
  const [f, setF] = useState({ company_id: preset?.company_id || '', installation_id: preset?.installation_id || '', caller_name: '', caller_phone: '', channel: 'phone', priority: 'normal', complaint: '' })
  const [sq, setSq] = useState('')
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const today = new Date().toISOString().slice(0, 10)
  const sel = ins?.find((i) => i.id === f.installation_id)
  const list = (ins || []).filter((i) => i.status === 'active' && (!f.company_id || i.company_id === f.company_id) &&
    (!sq || [i.serial_no, i.description, i.asset_no, i.company?.name].some((x) => x && x.toLowerCase().includes(sq.toLowerCase()))))
  const coverage = sel ? (sel.warranty_end >= today ? 'warranty' : null) : 'chargeable'
  const save = async (e) => { e.preventDefault(); setErr(''); try { onSaved(await api.createTicket(f)) } catch (x) { setErr(x.message) } }
  return (
    <Modal title="Log complaint" onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          <label>Client<select value={f.company_id} onChange={(e) => setF({ ...f, company_id: e.target.value, installation_id: '' })}><option value="">Select client</option>{(comps || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Find equipment (serial / name)<input value={sq} onChange={(e) => setSq(e.target.value)} placeholder="Type serial no." /></label>
          <label>Equipment<select value={f.installation_id} onChange={(e) => { const i = ins.find((x) => x.id === e.target.value); setF({ ...f, installation_id: e.target.value, company_id: i?.company_id || f.company_id }) }}>
            <option value="">Not registered / not sure</option>{list.map((i) => <option key={i.id} value={i.id}>{i.description}{i.serial_no ? ' · ' + i.serial_no : ''}{f.company_id ? '' : ' · ' + i.company?.name}</option>)}</select></label>
          <label>Caller name<input value={f.caller_name} onChange={set('caller_name')} /></label>
          <label>Caller phone<input value={f.caller_phone} onChange={set('caller_phone')} /></label>
          <label>Received by<select value={f.channel} onChange={set('channel')}>{Object.entries(CHANNELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Priority<select value={f.priority} onChange={set('priority')}>{Object.entries(PRI).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        {sel && <div className={coverage === 'warranty' ? 'alert good' : 'alert'}>{sel.description} · installed {fmtDate(sel.install_date)} · warranty {sel.warranty_end >= today ? 'valid until ' + fmtDate(sel.warranty_end) : 'ended ' + fmtDate(sel.warranty_end) + ' (AMC will be checked)'}</div>}
        {!sel && f.company_id && <p className="muted small" style={{ margin: 0 }}>Without equipment the job is treated as chargeable.</p>}
        <label>Complaint<textarea rows={3} value={f.complaint} onChange={set('complaint')} required placeholder="What is the problem? e.g. barrier arm not lifting since morning" /></label>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Create ticket</button></div>
      </form>
    </Modal>
  )
}

export function TicketDetail() {
  const { id } = useParams()
  const { me, lvl, lk, refresh } = useApp()
  const { data: t, err } = useLoad(() => api.getTicket(id), [id])
  const [modal, setModal] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!t) return <Loading />
  const mgr = lvl('service') >= 3, mine = t.assigned_to === me.id
  const run = async (fn, ok) => { setMsg(''); try { await fn(); setMsg(ok); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  const act = (a, p, ok) => run(() => api.ticketAction(t.id, a, p), ok)
  const s = slaLeft(t)
  const i = t.installation
  const pending = t.parts.filter((p) => p.status === 'requested')
  const techs = lk.users.filter((u) => u.active !== false)
  return (
    <>
      <div className="crumb"><Link to="/service">Complaints</Link> / {t.ticket_no}</div>
      <div className="phead">
        <div>
          <h1>{t.ticket_no} · {t.company?.name}</h1>
          <div className="row" style={{ marginTop: 6 }}>
            <span className={'chip ' + TST[t.status][1]}>{TST[t.status][0]}</span><span className={'chip ' + COV[t.coverage][1]}>{COV[t.coverage][0]}</span>
            <span className={'chip ' + PRI[t.priority][1]}>{PRI[t.priority][0]} priority</span>{s && <span className={'chip ' + s[1]}>{s[0]}</span>}
          </div>
        </div>
        <div className="row">
          {mgr && live(t) && <button className={t.assigned_to ? 'secondary' : 'primary'} onClick={() => setModal('assign')}>{t.assigned_to ? 'Reassign' : 'Assign technician'}</button>}
          {(mine || mgr) && ['assigned', 'on_hold'].includes(t.status) && <button className="primary" onClick={() => act('start', {}, 'Job started.')}>Start job</button>}
          {(mine || mgr) && live(t) && t.assigned_to && <>
            <button className="secondary" onClick={() => setModal('parts')}>Request parts</button>
            {t.status !== 'on_hold' && <button className="secondary" onClick={async () => { const n = await ask('Why on hold? (e.g. waiting for parts)'); if (n?.trim()) act('hold', { note: n }, 'Job put on hold.') }}>Put on hold</button>}
            <button className="primary" onClick={() => setModal('resolve')}>Mark resolved</button>
          </>}
          {mgr && t.status === 'resolved' && <button className="primary" onClick={() => setModal('close')}>Close ticket</button>}
          {mgr && ['resolved', 'closed'].includes(t.status) && <button className="ghost" onClick={async () => { const n = await ask('Why reopen?'); if (n?.trim()) act('reopen', { note: n }, 'Ticket reopened.') }}>Reopen</button>}
          {(mgr || t.created_by === me.id) && !['closed', 'cancelled'].includes(t.status) && <button className="ghost danger" onClick={async () => { const n = await ask('Reason for cancelling'); if (n?.trim()) act('cancel', { note: n }, 'Ticket cancelled.') }}>Cancel</button>}
        </div>
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      {pending.length > 0 && lvl('store') >= 2 && <div className="alert">{pending.length} part line{pending.length > 1 ? 's are' : ' is'} waiting to be issued from the store. <button className="link small" onClick={() => setModal('issue')}>Issue parts</button></div>}
      {t.status === 'on_hold' && t.hold_reason && <div className="alert">On hold: {t.hold_reason}</div>}

      <div className="cols2 detail">
        <div>
          <section className="card">
            <h2>Complaint</h2>
            <p style={{ marginTop: 0, fontSize: 15 }}>{t.complaint}</p>
            <dl className="dl">
              <dt>Caller</dt><dd>{t.caller_name || '—'}{t.caller_phone && <> · <a href={telLink(t.caller_phone)}>{t.caller_phone}</a>{waLink(t.caller_phone) && <> · <a href={waLink(t.caller_phone)} target="_blank" rel="noreferrer">WhatsApp</a></>}</>}</dd>
              <dt>Received</dt><dd>{fmtDT(t.created_at)} · {CHANNELS[t.channel] || t.channel} · by {t.author?.full_name || '—'}</dd>
              <dt>Respond by</dt><dd>{fmtDT(t.sla_due)}</dd>
              <dt>Technician</dt><dd>{t.tech?.full_name || <span className="bad">Not assigned</span>}</dd>
            </dl>
          </section>
          <section className="card">
            <h2>Equipment</h2>
            {i ? (
              <dl className="dl">
                <dt>Equipment</dt><dd><b>{i.description}</b> · {i.asset_no}</dd>
                <dt>Serial no.</dt><dd className="mono">{i.serial_no || '—'}</dd>
                <dt>Location</dt><dd>{i.location || '—'}</dd>
                <dt>Installed</dt><dd>{fmtDate(i.install_date)}</dd>
                <dt>Warranty</dt><dd className={i.warranty_end >= new Date().toISOString().slice(0, 10) ? 'good' : 'bad'}>{i.warranty_end >= new Date().toISOString().slice(0, 10) ? 'Valid until ' : 'Ended '}{fmtDate(i.warranty_end)}</dd>
                {t.amc && <><dt>AMC</dt><dd>{t.amc.contract_no} · until {fmtDate(t.amc.end_date)}</dd></>}
              </dl>
            ) : <p className="muted small" style={{ margin: 0 }}>Not linked to registered equipment.</p>}
          </section>
          {(t.resolution || t.coverage === 'chargeable') && (
            <section className="card">
              <h2>Result</h2>
              <dl className="dl">
                {t.resolution && <><dt>Work done</dt><dd>{t.resolution}</dd></>}
                {t.root_cause && <><dt>Root cause</dt><dd>{t.root_cause}</dd></>}
                {t.resolved_at && <><dt>Fixed</dt><dd>{fmtDT(t.resolved_at)} · {fmtHrs((new Date(t.resolved_at) - new Date(t.created_at)) / 3600000)} after complaint</dd></>}
                {t.coverage === 'chargeable' && <><dt>Charges</dt><dd>{t.charge_amount ? rs(t.charge_amount) : 'Set when resolved'}{t.charge_amount > 0 && ' — receive in Cash & Bank, Receivables'}</dd></>}
                {t.feedback_rating && <><dt>Client rating</dt><dd>{t.feedback_rating} / 5</dd></>}
              </dl>
            </section>
          )}
        </div>
        <div>
          <section className="card">
            <h2>Spare parts</h2>
            {t.parts.length === 0 ? <p className="muted small" style={{ margin: 0 }}>No parts used.</p> : (
              <table className="tbl"><thead><tr><th>Item</th><th className="num">Qty</th><th>Status</th></tr></thead><tbody>
                {t.parts.map((p) => <tr key={p.id} style={{ cursor: 'default' }}><td>{p.item?.name}<div className="muted small">{p.item?.item_code}</div></td><td className="num">{p.qty} {p.item?.unit}</td>
                  <td><span className={'chip ' + (p.status === 'issued' ? 'green' : p.status === 'requested' ? 'amber' : 'gray')}>{p.status === 'issued' ? 'Issued ' + (p.move?.move_no || '') : p.status === 'requested' ? 'Waiting for store' : 'Cancelled'}</span></td></tr>)}
              </tbody></table>
            )}
          </section>
          <section className="card">
            <h2>History</h2>
            <AddNote onAdd={(n) => act('note', { note: n }, 'Note added.')} />
            <ul className="timeline">
              {[...t.log].reverse().map((l) => (
                <li key={l.id}><span className="ti">{l.action.replace('_', ' ')}</span><div><b>{l.note || l.action}</b><div className="muted small">{fmtDT(l.at)} · {l.who?.full_name || ''}</div></div></li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      {modal === 'assign' && (
        <AssignForm techs={techs} cur={t.assigned_to} onClose={() => setModal(null)} onSave={(tech, d, n) => { setModal(null); act('assign', { technician: tech, visit_date: d, note: n }, 'Technician assigned and notified.') }} />
      )}
      {modal === 'resolve' && <ResolveForm t={t} onClose={() => setModal(null)} onSave={(p) => { setModal(null); act('resolve', p, 'Marked as resolved.') }} />}
      {modal === 'close' && (
        <Modal title={'Close ' + t.ticket_no} onClose={() => setModal(null)}>
          <p className="muted small">Ask the client how satisfied they are.</p>
          <div className="types">{[1, 2, 3, 4, 5].map((r) => <button key={r} type="button" onClick={() => { setModal(null); act('close', { rating: r }, 'Ticket closed.') }}>{r} / 5</button>)}</div>
          <div className="actions"><button className="ghost" onClick={() => setModal(null)}>Cancel</button><button className="primary" onClick={() => { setModal(null); act('close', {}, 'Ticket closed.') }}>Close without rating</button></div>
        </Modal>
      )}
      {modal === 'parts' && <PartsForm onClose={() => setModal(null)} onSave={(lines) => { setModal(null); run(() => api.requestParts(t.id, lines), 'Parts requested. The store has been notified.') }} />}
      {modal === 'issue' && <IssueForm t={t} onClose={() => setModal(null)} onSave={(store) => { setModal(null); run(() => api.issueParts(t.id, store), 'Parts issued. Stock Out posted against ' + t.ticket_no + '.') }} />}
    </>
  )
}

function AddNote({ onAdd }) {
  const [n, setN] = useState('')
  return <form className="row" style={{ marginBottom: 10 }} onSubmit={(e) => { e.preventDefault(); if (n.trim()) { onAdd(n.trim()); setN('') } }}><input value={n} onChange={(e) => setN(e.target.value)} placeholder="Add a note (call with client, update...)" /><button className="secondary small">Add</button></form>
}

function AssignForm({ techs, cur, onClose, onSave }) {
  const [tech, setTech] = useState(cur || '')
  const [d, setD] = useState(new Date().toISOString().slice(0, 10))
  const [n, setN] = useState('')
  return (
    <Modal title="Assign technician" onClose={onClose}>
      <div className="form">
        <label>Technician<select value={tech} onChange={(e) => setTech(e.target.value)}><option value="">Select</option>{techs.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></label>
        <label>Visit date<input type="date" value={d} onChange={(e) => setD(e.target.value)} /></label>
        <label>Instructions (optional)<input value={n} onChange={(e) => setN(e.target.value)} /></label>
        <div className="actions"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={!tech} onClick={() => onSave(tech, d, n)}>Assign</button></div>
      </div>
    </Modal>
  )
}

function ResolveForm({ t, onClose, onSave }) {
  const { data: S } = useLoad(() => api.svcSettings())
  const [f, setF] = useState({ resolution: '', root_cause: '', charge_amount: '' })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  return (
    <Modal title={'Resolve ' + t.ticket_no} onClose={onClose}>
      <div className="form">
        <label>Work done<textarea rows={3} value={f.resolution} onChange={set('resolution')} placeholder="What was fixed / replaced" /></label>
        <label>Root cause (optional)<input value={f.root_cause} onChange={set('root_cause')} placeholder="e.g. water in limit switch" /></label>
        {t.coverage === 'chargeable' ? (
          <label>Service charges (Rs)<input type="number" min="0" value={f.charge_amount} onChange={set('charge_amount')} placeholder={S ? 'default ' + S.visit_charge : ''} /></label>
        ) : <p className="muted small" style={{ margin: 0 }}>{t.coverage === 'warranty' ? 'Covered by warranty — no charges.' : 'Covered by AMC — no charges.'}</p>}
        <div className="actions"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" onClick={() => onSave(f)}>Mark resolved</button></div>
      </div>
    </Modal>
  )
}

function PartsForm({ onClose, onSave }) {
  const { data } = useLoad(() => api.listStock())
  const [lines, setLines] = useState([{ item_id: '', qty: 1 }])
  const total = (id) => (data?.balances || []).filter((b) => b.item_id === id).reduce((a, b) => a + Number(b.qty), 0)
  return (
    <Modal title="Request spare parts" onClose={onClose}>
      <div className="form">
        {lines.map((l, k) => (
          <div className="row" key={k}>
            <select value={l.item_id} onChange={(e) => setLines(lines.map((x, i) => (i === k ? { ...x, item_id: e.target.value } : x)))} style={{ flex: 3 }}>
              <option value="">Select part</option>{(data?.items || []).map((i) => <option key={i.id} value={i.id}>{i.item_code} · {i.name} (in stock {total(i.id)})</option>)}</select>
            <input type="number" min="0" step="any" value={l.qty} onChange={(e) => setLines(lines.map((x, i) => (i === k ? { ...x, qty: e.target.value } : x)))} style={{ flex: 1 }} />
          </div>
        ))}
        <button type="button" className="secondary small" onClick={() => setLines([...lines, { item_id: '', qty: 1 }])}>Add line</button>
        <p className="muted small" style={{ margin: 0 }}>The store issues the parts. Stock goes down only when issued.</p>
        <div className="actions"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" onClick={() => onSave(lines)}>Send request</button></div>
      </div>
    </Modal>
  )
}

function IssueForm({ t, onClose, onSave }) {
  const { lk } = useApp()
  const [store, setStore] = useState(lk.stores[0]?.id)
  return (
    <Modal title={'Issue parts for ' + t.ticket_no} onClose={onClose}>
      <ul className="list">{t.parts.filter((p) => p.status === 'requested').map((p) => <li key={p.id}><span>{p.item?.name}</span><b>{p.qty} {p.item?.unit}</b></li>)}</ul>
      <label>From store<select value={store} onChange={(e) => setStore(Number(e.target.value))}>{lk.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <div className="actions"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" onClick={() => onSave(store)}>Issue and post Stock Out</button></div>
    </Modal>
  )
}
