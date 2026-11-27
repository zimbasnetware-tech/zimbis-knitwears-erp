import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal } from '../components/ui'
import { rs, today } from '../lib/util'
import { ATT } from './Attendance'
import { Payslip, monthLabel } from './Payroll'
import EmpDocs from '../components/EmpDocs'

// Self-service for an employee whose ERP login is linked to the employee record
export default function MyHR() {
  const { me } = useApp()
  const m = today().slice(0, 7)
  const { data: emp } = useLoad(() => api.listEmployees().then((r) => r.find((e) => e.id === me.employee_id) || null))
  const { data: att } = useLoad(() => api.attendanceRange(m + '-01', today(), me.employee_id))
  const { data: slips, err } = useLoad(() => api.mySlips(me.employee_id))
  const { data: advs } = useLoad(() => api.listAdvances())
  const { data: H } = useLoad(() => api.hrLookups())
  const grace = Number(H?.settings?.late_grace_minutes ?? 15)
  const [open, setOpen] = useState(null)
  if (!me.employee_id) return <div className="card pad"><h2>My HR</h2><p className="muted">Your ERP login is not linked to an employee record. Ask HR to link it.</p></div>
  if (err) return <Err msg={err} />
  if (!emp || !att || !slips) return <Loading />
  const c = (s) => att.filter((a) => a.status === s).length
  const mine = (advs || []).filter((a) => a.employee_id === me.employee_id)
  const out = mine.filter((a) => a.status === 'paid').reduce((s, a) => s + a.amount - a.recovered, 0)
  return (
    <>
      <div className="phead"><div><h1>My HR</h1><p className="sub">{emp.full_name} · {emp.emp_code} · {emp.designation}</p></div></div>
      <div className="kpis">
        <div className="kpi good"><span className="kl">Present this month</span><span className="kv">{c('present')}</span><span className="ks">Half days {c('half_day')}</span></div>
        <div className="kpi bad"><span className="kl">Absent</span><span className="kv">{c('absent')}</span></div>
        <div className="kpi"><span className="kl">Leave</span><span className="kv">{c('leave')}</span></div>
        <div className="kpi warn"><span className="kl">Late arrivals</span><span className="kv">{att.filter((a) => a.late_minutes > grace).length}</span></div>
        <div className="kpi"><span className="kl">Advance outstanding</span><span className="kv">{rs(out)}</span></div>
      </div>
      <div className="cols2">
        <section className="card">
          <h2>My payslips</h2>
          {slips.length === 0 ? <p className="muted small">No payslip yet.</p> : (
            <ul className="list">{slips.sort((a, b) => b.run.month.localeCompare(a.run.month)).map((s) => (
              <li key={s.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(s)}><b>{monthLabel(s.run.month)}</b><span className="row"><span className="mono">{rs(s.net)}</span><span className={'chip ' + (s.paid ? 'green' : 'blue')}>{s.paid ? 'Paid' : 'Approved'}</span></span></li>
            ))}</ul>
          )}
        </section>
        <section className="card">
          <h2>This month attendance</h2>
          <div className="mycal">{att.sort((a, b) => a.att_date.localeCompare(b.att_date)).map((a) => (
            <span key={a.id} className={'rc ' + ATT[a.status][2]} title={ATT[a.status][1]}>{Number(a.att_date.slice(8))}<b>{ATT[a.status][0]}</b></span>
          ))}</div>
        </section>
      </div>
      <section className="card"><h2>My documents</h2><p className="small muted">Keep your CNIC, police verification and other papers here. HR verifies them; you get a reminder before anything expires.</p><EmpDocs emp={emp} self /></section>
      {open && <Modal title="Payslip" onClose={() => setOpen(null)} wide><Payslip s={open} month={open.run.month} />
        <div className="actions noprint"><button className="secondary" onClick={() => window.print()}>Print</button><button className="primary" onClick={() => setOpen(null)}>Close</button></div></Modal>}
    </>
  )
}
