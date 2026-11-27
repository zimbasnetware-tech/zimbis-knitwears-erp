import { useParams, Link, useNavigate } from 'react-router-dom'
import { useApp } from '../App'
import { warrantyState } from './Equipment'
import { amcState } from './Amc'
import { TST, COV } from './Service'
import { QChip } from './Quotations'
import { api } from '../api'
import { useLoad, Loading, Err, StageBadge } from '../components/ui'
import { money, fmtDate, waLink, telLink } from '../lib/util'

export default function ClientDetail() {
  const { id } = useParams()
  const { data: c, err } = useLoad(() => api.getCompany(id), [id])
  if (err) return <Err msg={err} />
  if (!c) return <Loading />
  const won = c.leads.filter((l) => l.status === 'won')
  return (
    <>
      <div className="crumb"><Link to="/clients">Clients</Link> / {c.name}</div>
      <h1>{c.name} {c.is_client ? <span className="badge won">Client</span> : <span className="badge">Prospect</span>}</h1>
      <div className="muted">{c.type} · {[c.house_no, c.street, c.area, c.city].filter(Boolean).join(', ')}</div>
      <div className="kpis">
        <div className="kpi"><span className="kl">Total leads</span><span className="kv">{c.leads.length}</span></div>
        <div className="kpi good"><span className="kl">Won</span><span className="kv">{money(won.reduce((a, l) => a + Number(l.est_value || 0), 0))}</span></div>
        <div className="kpi"><span className="kl">Open</span><span className="kv">{c.leads.filter((l) => l.status === 'open').length}</span></div>
      </div>
      <div className="cols2">
        <section className="card">
          <h2>Contacts</h2>
          <ul className="list">
            {c.contacts.map((p) => (
              <li key={p.id}><b>{p.full_name}</b><span className="muted">{p.designation}</span>
                <span className="btnrow">
                  {telLink(p.mobile) && <a className="btn" href={telLink(p.mobile)}>Call {p.mobile}</a>}
                  {waLink(p.whatsapp || p.mobile) && <a className="btn wa" href={waLink(p.whatsapp || p.mobile)} target="_blank" rel="noreferrer">WhatsApp</a>}
                </span></li>
            ))}
          </ul>
        </section>
        <section className="card">
          <h2>Leads / Deals</h2>
          <ul className="list">
            {c.leads.map((l) => (
              <li key={l.id}><Link to={`/leads/${l.id}`}><b>{l.title}</b></Link>
                <span><StageBadge stageId={l.stage_id} /> {money(l.est_value)}</span>
                <span className="muted small">{l.lead_no} · {fmtDate(l.created_at)}</span></li>
            ))}
          </ul>
        </section>
      </div>
      <Client360 id={c.id} />
    </>
  )
}

// everything ASG has done for this client: quotations, equipment + warranty, AMC, complaints
function Client360({ id }) {
  const { lvl } = useApp()
  const nav = useNavigate()
  const svc = lvl('service') >= 1 || lvl('crm') >= 1
  const { data: quotes } = useLoad(() => (lvl('crm') >= 1 ? api.listQuotes() : Promise.resolve([])))
  const { data: ins } = useLoad(() => (svc ? api.listInstallations() : Promise.resolve([])))
  const { data: amcs } = useLoad(() => (svc ? api.listAmc() : Promise.resolve([])))
  const { data: tks } = useLoad(() => api.listTickets())
  const q = (quotes || []).filter((x) => x.company_id === id && x.status !== 'revised')
  const e = (ins || []).filter((x) => x.company_id === id)
  const a = (amcs || []).filter((x) => x.company_id === id)
  const t = (tks || []).filter((x) => x.company_id === id)
  return (
    <div className="cols2">
      <section className="card">
        <h2>Quotations</h2>
        {q.length === 0 ? <p className="muted small" style={{ margin: 0 }}>None</p> : <ul className="list">{q.map((x) => (
          <li key={x.id} style={{ cursor: 'pointer' }} onClick={() => nav('/quotations/' + x.id)}><span><b className="mono">{x.quote_no}</b> {x.subject}</span><span className="row"><span className="mono">{money(x.total)}</span><QChip q={x} /></span></li>))}</ul>}
      </section>
      <section className="card">
        <h2>Installed equipment and warranty</h2>
        {e.length === 0 ? <p className="muted small" style={{ margin: 0 }}>None registered</p> : <ul className="list">{e.map((x) => {
          const w = warrantyState(x, amcs)
          return <li key={x.id}><span><b>{x.description}</b> <span className="muted small">{x.serial_no}</span></span><span className={'chip ' + w[1]}>{w[0]}</span></li>
        })}</ul>}
        {a.length > 0 && <ul className="list" style={{ marginTop: 8 }}>{a.map((x) => <li key={x.id}><span>AMC <b className="mono">{x.contract_no}</b> · {fmtDate(x.start_date)} to {fmtDate(x.end_date)}</span><span className={'chip ' + amcState(x)[1]}>{amcState(x)[0]}</span></li>)}</ul>}
      </section>
      <section className="card" style={{ gridColumn: '1 / -1' }}>
        <h2>Complaints and service history</h2>
        {t.length === 0 ? <p className="muted small" style={{ margin: 0 }}>No complaints</p> : <ul className="list">{t.map((x) => (
          <li key={x.id} style={{ cursor: 'pointer' }} onClick={() => nav('/service/' + x.id)}><span><b className="mono">{x.ticket_no}</b> {x.complaint} <span className="muted small">{fmtDate(x.created_at)}</span></span>
            <span className="row"><span className={'chip ' + COV[x.coverage][1]}>{COV[x.coverage][0]}</span><span className={'chip ' + TST[x.status][1]}>{TST[x.status][0]}</span></span></li>))}</ul>}
      </section>
    </div>
  )
}
