import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, ScoreChip, Untouched, ask } from '../components/ui'
import { money, fmtDate } from '../lib/util'

export default function Pipeline() {
  const { lk, refresh } = useApp()
  const { data, err, setData } = useLoad(() => api.listLeads())
  const [drag, setDrag] = useState(null)
  const [over, setOver] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!data) return <Loading />

  const drop = async (stage, id = drag) => {
    setOver(null)
    const l = data.find((x) => x.id === id); setDrag(null)
    if (!l || l.stage_id === stage.id) return
    let patch = { stage_id: stage.id }
    if (stage.is_lost) {
      const r = await ask('Reason for loss? (required)', { placeholder: 'e.g. Price too high' })
      if (!r) return
      patch.lost_reason = r
    }
    setData(data.map((x) => (x.id === l.id ? { ...x, stage_id: stage.id } : x)))
    try { await api.updateLead(l.id, patch) } catch (e) { setMsg(e.message) }
    refresh()
  }
  const recent = (l) => l.status === 'open' || (Date.now() - new Date(l.updated_at)) / 86400000 < 30

  return (
    <>
      <h1>Pipeline <span className="muted small">— drag a card to move it to another stage</span></h1>
      <Err msg={msg} />
      <div className="board">
        {lk.stages.map((s) => {
          const ls = data.filter((l) => l.stage_id === s.id && recent(l))
          return (
            <div key={s.id} className={'col' + (over === s.id ? ' over' : '') + (s.is_won ? ' w' : s.is_lost ? ' l' : '')}
              onDragOver={(e) => { e.preventDefault(); setOver(s.id) }} onDragLeave={() => setOver(null)} onDrop={() => drop(s)}>
              <div className="colh"><b>{s.name}</b><span>{ls.length} · {money(ls.reduce((a, l) => a + Number(l.est_value || 0), 0))}</span></div>
              {ls.map((l) => (
                <div key={l.id} className="kcard" draggable onDragStart={() => setDrag(l.id)}>
                  <Link to={`/leads/${l.id}`}><b>{l.title}</b></Link>
                  <div className="muted small">{l.company?.name || l.contact?.full_name}</div>
                  <div className="krow"><span>{l.est_value ? money(l.est_value) : ''}</span><ScoreChip lead={l} /></div>
                  <div className="muted small">{l.assignee?.full_name}{l.next_followup_at ? ` · follow-up ${fmtDate(l.next_followup_at)}` : ''} <Untouched lead={l} /></div>
                  <select className="mobile-move" value={l.stage_id} onChange={(e) => drop(lk.stages.find((x) => x.id === Number(e.target.value)), l.id)}>
                    {lk.stages.map((x) => <option key={x.id} value={x.id}>Move to {x.name}</option>)}
                  </select>
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </>
  )
}
