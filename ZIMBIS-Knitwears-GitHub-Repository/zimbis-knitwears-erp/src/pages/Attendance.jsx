import { useEffect, useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err } from '../components/ui'
import { today, fmtDate } from '../lib/util'

export const ATT = { present: ['P', 'Present', 'green'], absent: ['A', 'Absent', 'red'], leave: ['L', 'Leave', 'blue'], half_day: ['H', 'Half day', 'amber'], holiday: ['G', 'Holiday', 'gray'], off: ['O', 'Off', 'gray'] }
const monthDays = (m) => { const d = new Date(m + '-01T00:00:00'); const n = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); return Array.from({ length: n }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`) }

export default function Attendance() {
  const [tab, setTab] = useState('Daily')
  return (
    <>
      <div className="phead"><div><h1>Attendance</h1><p className="sub">Mark one day for everyone, or see the full month register</p></div></div>
      <div className="tabs">{['Daily', 'Monthly register'].map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      {tab === 'Daily' ? <Daily /> : <Register />}
    </>
  )
}

function Daily() {
  const { lvl } = useApp()
  const { data: emps, err } = useLoad(() => api.listEmployees())
  const { data: H } = useLoad(() => api.hrLookups())
  const [d, setD] = useState(today())
  const [site, setSite] = useState('')
  const [rows, setRows] = useState(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!emps) return
    setRows(null)
    api.attendanceRange(d, d).then((att) => {
      const m = {}
      emps.filter((e) => e.status === 'active' && e.join_date <= d).forEach((e) => {
        const a = att.find((x) => x.employee_id === e.id)
        m[e.id] = { status: a?.status || '', late_minutes: a?.late_minutes || '', ot_hours: a?.ot_hours || '', remarks: a?.remarks || '', site_id: a?.site_id || e.site_id || '', saved: !!a }
      })
      setRows(m)
    }).catch((e) => setMsg('Error: ' + e.message))
  }, [d, emps])
  if (err) return <Err msg={err} />
  if (!emps || !H || !rows) return <Loading />

  const can = lvl('hr') >= 2
  const list = emps.filter((e) => rows[e.id] && (!site || String(rows[e.id].site_id) === site))
  const setR = (id, patch) => setRows({ ...rows, [id]: { ...rows[id], ...patch } })
  const allTo = (st) => { const n = { ...rows }; list.forEach((e) => { if (!n[e.id].status || st !== 'present') n[e.id] = { ...n[e.id], status: st } }); setRows(n) }
  const counts = Object.fromEntries(Object.keys(ATT).map((k) => [k, list.filter((e) => rows[e.id].status === k).length]))
  const unmarked = list.filter((e) => !rows[e.id].status).length
  const save = async () => {
    setBusy(true); setMsg('')
    try {
      const n = await api.markAttendance(d, list.map((e) => ({ employee_id: e.id, ...rows[e.id] })))
      setMsg(`Attendance saved for ${n} employee${n === 1 ? '' : 's'} on ${fmtDate(d)}.`)
      const m = { ...rows }; list.forEach((e) => (m[e.id] = { ...m[e.id], saved: !!m[e.id].status })); setRows(m)
    } catch (e) { setMsg('Error: ' + e.message) } finally { setBusy(false) }
  }
  const offDay = H.settings?.weekly_off || 'Sunday'
  const isOff = new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long' }) === offDay
  return (
    <>
      <div className="filters">
        <label className="chk">Date <input type="date" value={d} max={today()} onChange={(e) => setD(e.target.value)} /></label>
        <select value={site} onChange={(e) => setSite(e.target.value)}><option value="">All sites</option>{H.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        {can && <>
          <button className="secondary" onClick={() => allTo('present')}>Mark unmarked as present</button>
          {isOff && <button className="secondary" onClick={() => allTo('off')}>Mark all off ({offDay})</button>}
          <button className="secondary" onClick={() => allTo('holiday')}>Mark all holiday</button>
        </>}
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <div className="row small" style={{ marginBottom: 10, gap: 14 }}>
        {Object.entries(ATT).map(([k, [, l, c]]) => <span key={k}><span className={'chip ' + c}>{l}</span> {counts[k]}</span>)}
        <span className={unmarked ? 'bad' : 'muted'}>Not marked: {unmarked}</span>
      </div>
      <div className="tablewrap">
        <table className="tbl att">
          <thead><tr><th>Employee</th><th>Status</th><th style={{ width: 110 }}>Late (min)</th><th style={{ width: 100 }}>Overtime (h)</th><th>Site</th><th>Remarks</th></tr></thead>
          <tbody>
            {list.map((e) => {
              const r = rows[e.id]
              return (
                <tr key={e.id} style={{ cursor: 'default' }}>
                  <td><b>{e.full_name}</b><div className="muted small">{e.emp_code} · {e.designation}</div></td>
                  <td>
                    <div className="attbtns">
                      {Object.entries(ATT).map(([k, [s, l, c]]) => (
                        <button key={k} type="button" title={l} disabled={!can} className={r.status === k ? 'on ' + c : ''} onClick={() => setR(e.id, { status: r.status === k ? '' : k })}>{s}</button>
                      ))}
                    </div>
                  </td>
                  <td><input type="number" min="0" disabled={!can || !['present', 'half_day'].includes(r.status)} value={r.late_minutes} onChange={(x) => setR(e.id, { late_minutes: x.target.value })} /></td>
                  <td><input type="number" min="0" max="16" step="0.5" disabled={!can || !['present', 'half_day', 'holiday', 'off'].includes(r.status)} value={r.ot_hours} onChange={(x) => setR(e.id, { ot_hours: x.target.value })} /></td>
                  <td><select disabled={!can} value={r.site_id} onChange={(x) => setR(e.id, { site_id: x.target.value })}>{H.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></td>
                  <td><input disabled={!can} value={r.remarks} onChange={(x) => setR(e.id, { remarks: x.target.value })} placeholder="optional" /></td>
                </tr>
              )
            })}
            {list.length === 0 && <tr><td colSpan="6" className="muted pad">No active employees on this date</td></tr>}
          </tbody>
        </table>
      </div>
      {can && list.length > 0 && <div className="actions"><span className="muted small grow">Late counts only after the grace time set in HR rules. P present · A absent · L leave · H half day · G holiday · O weekly off. Click again to clear.</span><button className="primary" disabled={busy} onClick={save}>{busy ? 'Saving' : 'Save attendance'}</button></div>}
    </>
  )
}

function Register() {
  const [m, setM] = useState(today().slice(0, 7))
  const { data: emps } = useLoad(() => api.listEmployees())
  const { data: H } = useLoad(() => api.hrLookups())
  const days = monthDays(m)
  const off = H?.settings?.weekly_off || 'Sunday'
  const grace = Number(H?.settings?.late_grace_minutes ?? 15)
  const { data: att, err } = useLoad(() => api.attendanceRange(days[0], days[days.length - 1]), [m])
  if (err) return <Err msg={err} />
  if (!emps || !att) return <Loading />
  const by = {}
  att.forEach((a) => (by[a.employee_id + a.att_date] = a))
  const list = emps.filter((e) => e.join_date <= days[days.length - 1] && (e.status === 'active' || (e.leave_date && e.leave_date >= days[0])))
  return (
    <>
      <div className="filters"><label className="chk">Month <input type="month" value={m} max={today().slice(0, 7)} onChange={(e) => setM(e.target.value)} /></label></div>
      <div className="tablewrap">
        <table className="tbl reg">
          <thead><tr><th>Employee</th>{days.map((d) => <th key={d} className={new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long' }) === off ? 'sun' : ''}>{Number(d.slice(8))}</th>)}<th>P</th><th>A</th><th>L</th><th>H</th><th>Late</th><th>OT</th></tr></thead>
          <tbody>
            {list.map((e) => {
              const mine = days.map((d) => by[e.id + d])
              const c = (s) => mine.filter((a) => a?.status === s).length
              return (
                <tr key={e.id} style={{ cursor: 'default' }}>
                  <td className="nowrap"><b>{e.full_name}</b></td>
                  {mine.map((a, i) => <td key={i} className={'rc ' + (a ? ATT[a.status][2] : '')}>{a ? ATT[a.status][0] + (a.late_minutes > grace ? "'" : '') : ''}</td>)}
                  <td className="num">{c('present')}</td><td className="num bad">{c('absent')}</td><td className="num">{c('leave')}</td><td className="num">{c('half_day')}</td>
                  <td className="num">{mine.filter((a) => a && a.late_minutes > grace).length}</td><td className="num">{mine.reduce((s, a) => s + Number(a?.ot_hours || 0), 0)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">A mark like P' means present but late. Highlighted dates are the weekly off.</p>
    </>
  )
}
