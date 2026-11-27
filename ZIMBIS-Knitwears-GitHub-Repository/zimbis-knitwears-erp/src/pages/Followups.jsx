import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, PriorityBadge, ask } from '../components/ui'
import { fmtDT, startOfToday, endOfToday, waLink, telLink } from '../lib/util'

export default function Followups() {
  const { refresh } = useApp()
  const [tab, setTab] = useState('due')
  const { data, err } = useLoad(() => api.listFollowups())
  if (err) return <Err msg={err} />
  if (!data) return <Loading />

  const s = startOfToday(), e = endOfToday()
  const groups = {
    overdue: data.filter((f) => new Date(f.due_at) < s),
    today: data.filter((f) => new Date(f.due_at) >= s && new Date(f.due_at) <= e),
    upcoming: data.filter((f) => new Date(f.due_at) > e),
  }
  const rows = tab === 'due' ? [...groups.overdue, ...groups.today] : groups.upcoming

  const done = async (f) => {
    const o = await ask('Outcome?', { placeholder: 'e.g. client gave time on Monday' })
    if (o === null) return
    await api.completeActivity(f.id, o)
    if (await ask('Schedule next follow-up tomorrow at 11 AM?', { yesNo: true })) {
      const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(11, 0, 0, 0)
      await api.addActivity(f.lead_id, { type: 'followup', summary: 'Follow-up', due_at: d.toISOString(), done: false })
    }
    refresh()
  }

  return (
    <>
      <h1>Follow-ups</h1>
      <div className="tabs">
        <button className={tab === 'due' ? 'on' : ''} onClick={() => setTab('due')}>Overdue <b className="bad">{groups.overdue.length}</b> + Today <b>{groups.today.length}</b></button>
        <button className={tab === 'up' ? 'on' : ''} onClick={() => setTab('up')}>Upcoming <b>{groups.upcoming.length}</b></button>
      </div>
      {rows.length === 0 && <p className="muted pad">Nothing pending</p>}
      <div className="fus">
        {rows.map((f) => {
          const late = new Date(f.due_at) < s
          const c = f.lead.contact || {}
          return (
            <div key={f.id} className={'fu card' + (late ? ' late' : '')}>
              <div>
                <Link to={`/leads/${f.lead_id}`}><b>{f.lead.title}</b></Link> <PriorityBadge p={f.lead.priority} />
                <div className="muted small">{f.lead.lead_no} · {c.full_name} · {f.lead.assignee?.full_name}</div>
                <div>{f.summary} — <span className={late ? 'bad' : ''}>{fmtDT(f.due_at)}</span></div>
              </div>
              <div className="btnrow">
                {telLink(c.mobile) && <a className="btn" href={telLink(c.mobile)}>Call</a>}
                {waLink(c.whatsapp || c.mobile) && <a className="btn wa" href={waLink(c.whatsapp || c.mobile)} target="_blank" rel="noreferrer">WhatsApp</a>}
                <button className="primary" onClick={() => done(f)}>Mark done</button>
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}
