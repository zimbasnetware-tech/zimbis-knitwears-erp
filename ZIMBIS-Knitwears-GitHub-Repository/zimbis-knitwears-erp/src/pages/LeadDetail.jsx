import { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { LeadQuotes } from './Quotations'
import { useLoad, Loading, Err, ScoreChip, Untouched, Modal, ask } from '../components/ui'
import { money, fmtDate, fmtDT, waLink, telLink, ACTIVITY_TYPES, actLabel, PRIORITIES, toLocalInput, tomorrowAt11 } from '../lib/util'

export default function LeadDetail() {
  const { id } = useParams()
  const { lk, isMgr, lvl, refresh } = useApp()
  const { data: l, err } = useLoad(() => api.getLead(id), [id])
  const [lostFor, setLostFor] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!l) return <Loading />

  const stage = lk.stages.find((s) => s.id === l.stage_id)
  const run = async (fn) => { setMsg(''); try { await fn(); refresh() } catch (e) { setMsg(e.message) } }
  const setStage = (s) => {
    if (s.id === l.stage_id) return
    if (s.is_lost) return setLostFor(s)
    run(() => api.updateLead(l.id, { stage_id: s.id }))
  }
  const c = l.contact || {}
  const wa = waLink(c.whatsapp || c.mobile)

  return (
    <>
      <div className="crumb"><Link to="/leads">Leads</Link> / {l.lead_no}</div>
      <div className="phead">
        <div>
          <h1>{l.title}</h1>
          <div className="muted">{l.lead_no} · created {fmtDate(l.created_at)} <ScoreChip lead={l} /> <Untouched lead={l} /></div>
        </div>
      </div>

      <div className="stepper">
        {lk.stages.map((s) => (
          <button key={s.id} onClick={() => setStage(s)}
            className={(s.id === l.stage_id ? 'cur ' : '') + (s.sort < stage.sort && !stage.is_lost ? 'done ' : '') + (s.is_won ? 'w ' : '') + (s.is_lost ? 'l' : '')}>
            {s.name}
          </button>
        ))}
      </div>
      {l.status === 'lost' && l.lost_reason && <div className="alert">Lost reason: {l.lost_reason}</div>}
      {l.status === 'won' && <div className="alert good">Won — {l.company?.name || 'this company'} is now marked as a client. (A project will be created automatically once the Projects module is live.)</div>}
      <Err msg={msg} />

      <div className="cols2 detail">
        <div>
          <section className="card">
            <h2>Contact</h2>
            <div className="big">{c.full_name || '—'}</div>
            <div className="muted">{c.designation}{l.company ? <> · <Link to={`/clients/${l.company.id}`}>{l.company.name}</Link></> : ''}</div>
            <div className="btnrow">
              {telLink(c.mobile) && <a className="btn" href={telLink(c.mobile)} onClick={() => api.addActivity(l.id, { type: 'call', summary: 'Called (via button)', done: true }).then(refresh)}>Call {c.mobile}</a>}
              {wa && <a className="btn wa" href={wa} target="_blank" rel="noreferrer" onClick={() => api.addActivity(l.id, { type: 'whatsapp', summary: 'Opened WhatsApp chat', done: true }).then(refresh)}>WhatsApp</a>}
              {c.email && <a className="btn" href={`mailto:${c.email}`}>Email</a>}
            </div>
            {l.company_full && (
              <div className="muted small addr">Address: {[l.company_full.house_no, l.company_full.street, l.company_full.area, l.company_full.city].filter(Boolean).join(', ') || '—'}</div>
            )}
          </section>
          <section className="card">
            <h2>Detail</h2>
            <dl className="dl">
              <dt>Value</dt><dd>{l.est_value ? money(l.est_value) : '—'}</dd>
              <dt>Product</dt><dd>{lk.categories.find((x) => x.id === l.category_id)?.name || '—'}</dd>
              <dt>Source</dt><dd>{lk.sources.find((x) => x.id === l.source_id)?.name || '—'}{l.source_detail ? ` · ${l.source_detail}` : ''}</dd>
              <dt>Priority</dt>
              <dd><select value={l.priority} onChange={(e) => run(() => api.updateLead(l.id, { priority: e.target.value }))}>
                {PRIORITIES.map((p) => <option key={p.v} value={p.v}>{p.label}</option>)}</select></dd>
              <dt>Assigned</dt>
              <dd><select value={l.assigned_to || ''} disabled={!isMgr} onChange={(e) => run(() => api.updateLead(l.id, { assigned_to: e.target.value }))}>
                {lk.users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></dd>
              <dt>Expected close</dt><dd>{fmtDate(l.expected_close)}</dd>
              <dt>First response</dt><dd>{l.first_response_at ? fmtDT(l.first_response_at) : <span className="bad">not yet</span>}</dd>
              {l.tender_no && <><dt>Tender</dt><dd>{l.tender_no} · deadline {fmtDT(l.tender_deadline)}</dd></>}
              {l.requirement && <><dt>Requirement</dt><dd>{l.requirement}</dd></>}
            </dl>
          </section>
          <LeadQuotes leadId={l.id} canAdd={lvl('crm') >= 2} />
        </div>
        <div>
          <AddActivity leadId={l.id} onDone={refresh} />
          <section className="card">
            <h2>History</h2>
            <ul className="timeline">
              {l.activities.map((a) => (
                <li key={a.id} className={!a.done ? 'pending' : a.type === 'stage_change' ? 'sys' : ''}>
                  <span className={"ti t-" + a.type}>{actLabel(a.type)}</span>
                  <div>
                    <b>{a.summary}</b>{a.outcome && <span> — {a.outcome}</span>}
                    <div className="muted small">
                      {a.done ? fmtDT(a.created_at) : <>Due {fmtDT(a.due_at)}</>} · {a.author?.full_name || ''}
                      {!a.done && <button className="link" onClick={async () => { const o = await ask('Outcome? (optional)'); if (o !== null) run(() => api.completeActivity(a.id, o)) }}>Mark done</button>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      {lostFor && (
        <LostModal onClose={() => setLostFor(null)} onSave={(reason) => { setLostFor(null); run(() => api.updateLead(l.id, { stage_id: lostFor.id, lost_reason: reason })) }} />
      )}
    </>
  )
}

function AddActivity({ leadId, onDone }) {
  const [type, setType] = useState('call')
  const [summary, setSummary] = useState('')
  const [outcome, setOutcome] = useState('')
  const [next, setNext] = useState(true)
  const [due, setDue] = useState(toLocalInput(tomorrowAt11()))
  const [busy, setBusy] = useState(false)
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    await api.addActivity(leadId, { type, summary: summary.trim(), outcome: outcome || null, done: true })
    if (next && due) await api.addActivity(leadId, { type: 'followup', summary: 'Follow-up', due_at: new Date(due).toISOString(), done: false })
    setSummary(''); setOutcome(''); setBusy(false); onDone()
  }
  return (
    <section className="card">
      <h2>Log activity</h2>
      <form onSubmit={save} className="form">
        <div className="types">
          {ACTIVITY_TYPES.filter((t) => !['stage_change', 'followup'].includes(t.v)).map((t) => (
            <button type="button" key={t.v} className={type === t.v ? 'on' : ''} onClick={() => setType(t.v)}>{t.label}</button>
          ))}
        </div>
        <input placeholder="What happened / what was done *" value={summary} onChange={(e) => setSummary(e.target.value)} required />
        <input placeholder="Outcome (optional) — e.g. site survey on Monday" value={outcome} onChange={(e) => setOutcome(e.target.value)} />
        <div className="row">
          <label className="chk"><input type="checkbox" checked={next} onChange={(e) => setNext(e.target.checked)} /> Next follow-up</label>
          {next && <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />}
          <button className="primary" disabled={busy}>Save</button>
        </div>
      </form>
    </section>
  )
}

function LostModal({ onClose, onSave }) {
  const [r, setR] = useState('')
  const reasons = ['Price too high', 'Lost to competitor', 'No budget', 'Project cancelled', 'No response', 'Requirement mismatch']
  return (
    <Modal title="Lead lost — what was the reason?" onClose={onClose}>
      <div className="types">{reasons.map((x) => <button key={x} type="button" className={r === x ? 'on' : ''} onClick={() => setR(x)}>{x}</button>)}</div>
      <input placeholder="Or type a reason" value={r} onChange={(e) => setR(e.target.value)} />
      <p className="muted small">This reason feeds the win/loss report — to quote better next time.</p>
      <div className="actions"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={!r} onClick={() => onSave(r)}>Mark as lost</button></div>
    </Modal>
  )
}
