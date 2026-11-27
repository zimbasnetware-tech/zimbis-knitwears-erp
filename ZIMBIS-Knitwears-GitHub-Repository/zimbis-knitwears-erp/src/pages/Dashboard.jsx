import { Link } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, StageBadge, ScoreChip, useScore } from '../components/ui'
import { money, fmtDT, isUntouched, startOfToday, endOfToday, daysSince } from '../lib/util'

export default function Dashboard() {
  const { lk, me } = useApp()
  const score = useScore()
  const { data, err } = useLoad(() => Promise.all([api.listLeads(), api.listFollowups()]))
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const [leads, fus] = data

  const open = leads.filter((l) => l.status === 'open')
  const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0)
  const wonMonth = leads.filter((l) => l.status === 'won' && new Date(l.updated_at) >= month)
  const overdue = fus.filter((f) => new Date(f.due_at) < startOfToday())
  const today = fus.filter((f) => new Date(f.due_at) >= startOfToday() && new Date(f.due_at) <= endOfToday())
  const untouched = open.filter(isUntouched)
  const responded = leads.filter((l) => l.first_response_at)
  const avgResp = responded.length
    ? responded.reduce((s, l) => s + (new Date(l.first_response_at) - new Date(l.created_at)) / 3600000, 0) / responded.length
    : null

  const byStage = lk.stages.map((s) => {
    const ls = leads.filter((l) => l.stage_id === s.id)
    return { ...s, n: ls.length, v: ls.reduce((a, l) => a + Number(l.est_value || 0), 0) }
  })
  const maxV = Math.max(1, ...byStage.map((s) => s.v))
  const bySource = lk.sources.map((s) => {
    const ls = leads.filter((l) => l.source_id === s.id)
    const won = ls.filter((l) => l.status === 'won').length
    return { name: s.name, n: ls.length, won, pct: ls.length ? Math.round((won * 100) / ls.length) : 0 }
  }).filter((s) => s.n).sort((a, b) => b.n - a.n)
  const hot = open.map((l) => ({ ...l, sc: score(l) })).sort((a, b) => b.sc - a.sc).slice(0, 5)

  return (
    <>
      <h1>Welcome, {me.full_name.split(' ')[0]}</h1>
      <div className="kpis">
        <Kpi label="Open leads" v={open.length} />
        <Kpi label="Pipeline value" v={money(open.reduce((a, l) => a + Number(l.est_value || 0), 0))} />
        <Kpi label="Follow-ups today" v={today.length} to="/followups" />
        <Kpi label="Overdue follow-ups" v={overdue.length} tone={overdue.length ? 'bad' : ''} to="/followups" />
        <Kpi label="Untouched 7+ days" v={untouched.length} tone={untouched.length ? 'warn' : ''} to="/leads?f=untouched" />
        <Kpi label="Won this month" v={money(wonMonth.reduce((a, l) => a + Number(l.est_value || 0), 0))} sub={`${wonMonth.length} deals`} tone="good" />
        <Kpi label="Avg first response" v={avgResp === null ? '—' : avgResp < 24 ? `${avgResp.toFixed(1)} hrs` : `${(avgResp / 24).toFixed(1)} days`} sub="speed-to-lead" />
      </div>

      <div className="cols2">
        <section className="card">
          <h2>Pipeline</h2>
          {byStage.map((s) => (
            <div key={s.id} className="bar">
              <span className="bl">{s.name}</span>
              <span className="bt"><i className={s.is_won ? 'won' : s.is_lost ? 'lost' : ''} style={{ width: `${(s.v / maxV) * 100}%` }} /></span>
              <span className="bv">{s.n} · {money(s.v)}</span>
            </div>
          ))}
        </section>
        <section className="card">
          <h2>Follow-ups (overdue + today)</h2>
          {[...overdue, ...today].length === 0 && <p className="muted">All clear</p>}
          <ul className="list">
            {[...overdue, ...today].slice(0, 8).map((f) => (
              <li key={f.id}>
                <Link to={`/leads/${f.lead_id}`}><b>{f.lead.title}</b></Link>
                <span className={new Date(f.due_at) < startOfToday() ? 'bad' : 'muted'}>{fmtDT(f.due_at)}</span>
                <span className="muted small">{f.summary} · {f.lead.assignee?.full_name}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="cols2">
        <section className="card">
          <h2>Top leads (score)</h2>
          <ul className="list">
            {hot.map((l) => (
              <li key={l.id}>
                <Link to={`/leads/${l.id}`}><b>{l.title}</b></Link>
                <span><ScoreChip lead={l} /> <StageBadge stageId={l.stage_id} /></span>
                <span className="muted small">{l.company?.name || l.contact?.full_name} · {money(l.est_value)}</span>
              </li>
            ))}
          </ul>
          {untouched.length > 0 && (
            <div className="alert">{untouched.length} lead(s) untouched for 7+ days — oldest: <b>{untouched.sort((a, b) => daysSince(b.updated_at) - daysSince(a.updated_at))[0].title}</b> ({daysSince(untouched[0].updated_at)} days)</div>
          )}
        </section>
        <section className="card">
          <h2>Source report — where deals come from</h2>
          <table className="tbl">
            <thead><tr><th>Source</th><th>Leads</th><th>Won</th><th>Win %</th></tr></thead>
            <tbody>{bySource.map((s) => <tr key={s.name}><td>{s.name}</td><td>{s.n}</td><td>{s.won}</td><td>{s.pct}%</td></tr>)}</tbody>
          </table>
        </section>
      </div>
    </>
  )
}

function Kpi({ label, v, sub, tone = '', to }) {
  const body = (<><span className="kl">{label}</span><span className="kv">{v}</span>{sub && <span className="ks">{sub}</span>}</>)
  return to ? <Link to={to} className={'kpi ' + tone}>{body}</Link> : <div className={'kpi ' + tone}>{body}</div>
}
