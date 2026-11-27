import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import EmpDocs from '../components/EmpDocs'
import { rs, money, fmtDate, today } from '../lib/util'

export const EMP_TYPES = { permanent: 'Permanent', contract: 'Contract', probation: 'Probation', daily_wage: 'Daily wage' }
export const monthlyCost = (e) => (e.salary_type === 'daily' ? e.daily_rate * 26 : e.basic_salary + e.house_rent + e.conveyance + e.other_allowance)

export default function Employees() {
  const { me, lvl, lk, refresh } = useApp()
  const { data: emps, err } = useLoad(() => api.listEmployees())
  const [rules, setRules] = useState(false)
  const [org, setOrg] = useState(false)
  const { data: H } = useLoad(() => api.hrLookups())
  const { data: DS } = useLoad(() => api.employeeDocStatus())
  const [q, setQ] = useState('')
  const [dep, setDep] = useState('')
  const [site, setSite] = useState('')
  const [st, setSt] = useState('active')
  const [edit, setEdit] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!emps || !H) return <Loading />

  const dname = (id) => H.departments.find((d) => d.id === id)?.name || '—'
  const sname = (id) => H.sites.find((d) => d.id === id)?.name || '—'
  const act = emps.filter((e) => e.status === 'active')
  const cost = act.reduce((s, e) => s + monthlyCost(e), 0)
  const ql = q.toLowerCase()
  const rows = emps.filter((e) => (!st || e.status === st) && (!dep || e.department_id === Number(dep)) && (!site || e.site_id === Number(site)) &&
    (!ql || [e.emp_code, e.full_name, e.designation, e.cnic, e.phone].some((x) => x && x.toLowerCase().includes(ql))))
  const add = async (kind) => {
    const n = await ask(kind === 'dept' ? 'New department name' : 'New site / location name')
    if (!n?.trim()) return
    try { await (kind === 'dept' ? api.addDept(n.trim()) : api.addSite(n.trim())); setMsg(`${n.trim()} added.`); refresh() } catch (e) { setMsg('Error: ' + e.message) }
  }

  return (
    <>
      <div className="phead">
        <div><h1>Employees</h1><p className="sub">No limit — add as many people, departments and sites as you need</p></div>
        <div className="row">
          {(me.is_master || lvl('hr') >= 4) && <button className="secondary" onClick={() => setRules(true)}>HR rules</button>}
          {lvl('hr') >= 3 && <button className="secondary" onClick={() => setOrg(true)}>Departments &amp; sites</button>}
          {lvl('hr') >= 2 && <button className="primary" onClick={() => setEdit({})}>Add employee</button>}
        </div>
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <div className="kpis">
        <div className="kpi good"><span className="kl">Active employees</span><span className="kv">{act.length}</span><span className="ks">{emps.length - act.length} left</span></div>
        <div className="kpi"><span className="kl">Monthly salary cost</span><span className="kv">{money(cost)}</span><span className="ks">gross, before deductions</span></div>
        <div className="kpi"><span className="kl">Daily-wage workers</span><span className="kv">{act.filter((e) => e.salary_type === 'daily').length}</span></div>
        <div className="kpi"><span className="kl">Departments / sites</span><span className="kv">{H.departments.length} / {H.sites.length}</span></div>
      </div>
      <div className="filters">
        <input className="search" placeholder="Search name, code, CNIC, phone, designation" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={dep} onChange={(e) => setDep(e.target.value)}><option value="">All departments</option>{H.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <select value={site} onChange={(e) => setSite(e.target.value)}><option value="">All sites</option>{H.sites.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <select value={st} onChange={(e) => setSt(e.target.value)}><option value="active">Active</option><option value="left">Left</option><option value="">All</option></select>
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Code</th><th>Name</th><th>Designation</th><th>Department</th><th>Site</th><th>Type</th><th>Joined</th><th className="num">Salary</th><th>Documents</th><th>ERP login</th></tr></thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} className={e.status === 'left' ? 'off' : ''} onClick={() => setEdit(e)}>
                <td className="mono"><b>{e.emp_code}</b></td>
                <td><b>{e.full_name}</b><div className="muted small">{e.phone}</div></td>
                <td>{e.designation}</td><td>{dname(e.department_id)}</td><td>{sname(e.site_id)}</td>
                <td><span className={'chip ' + (e.salary_type === 'daily' ? 'amber' : e.employment_type === 'probation' ? 'blue' : 'gray')}>{EMP_TYPES[e.employment_type]}</span></td>
                <td className="nowrap">{fmtDate(e.join_date)}</td>
                <td className="num mono">{e.salary_type === 'daily' ? rs(e.daily_rate) + ' / day' : rs(monthlyCost(e))}</td>
                <td className="small nowrap">{(() => { const d = (DS || []).find((x) => x.employee_id === e.id); if (!d || e.status !== 'active') return '—'
                  return d.missing.length || d.expired.length ? <span className="bad">{[d.missing.length && d.missing.length + ' missing', d.expired.length && d.expired.length + ' expired'].filter(Boolean).join(', ')}</span> : <span className="good">Complete{d.expiring.length ? ' · ' + d.expiring.length + ' expiring' : ''}</span> })()}</td>
                <td className="small">{e.profile_id ? lk.users.find((u) => u.id === e.profile_id)?.full_name || 'Linked' : <span className="muted">—</span>}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan="10" className="muted pad">No employees found</td></tr>}
          </tbody>
        </table>
      </div>
      {emps.length === 0 && <div className="card soonbox"><p style={{ margin: 0 }}>No employees yet. {lvl('hr') >= 3 && H.departments.length === 0 ? 'Start with Departments & sites, then ' : ''}click Add employee. There is no limit.</p></div>}
      {rules && <HrRules S={H.settings} onClose={() => setRules(false)} onSaved={() => { setRules(false); setMsg('HR rules saved. They apply the next time payroll is calculated.'); refresh() }} />}
      {org && <OrgForm H={H} add={add} onClose={() => setOrg(false)} onChanged={refresh} />}
      {edit && <EmployeeForm emp={edit} H={H} onClose={() => setEdit(null)} onSaved={(m) => { setEdit(null); setMsg(m); refresh() }} />}
    </>
  )
}

function EmployeeForm({ emp, H, onClose, onSaved }) {
  const { lvl, lk } = useApp()
  const isNew = !emp.id
  const canSalary = isNew || lvl('payroll') >= 3 || lvl('hr') >= 4
  const canEdit = lvl('hr') >= 2
  const [f, setF] = useState({
    full_name: '', father_name: '', cnic: '', phone: '', emergency_phone: '', address: '', department_id: '', designation: '', site_id: H.sites[0]?.id || '',
    join_date: today(), employment_type: 'permanent', salary_type: 'monthly', basic_salary: '', house_rent: '', conveyance: '', other_allowance: '', daily_rate: '', overtime_rate: '',
    bank_name: '', bank_account: '', profile_id: '', status: 'active', leave_date: '', notes: '', ...Object.fromEntries(Object.entries(emp).map(([k, v]) => [k, v ?? ''])),
  })
  const [err, setErr] = useState('')
  const [tab, setTab] = useState('Details')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const daily = f.salary_type === 'daily'
  const gross = daily ? Number(f.daily_rate || 0) * 26 : ['basic_salary', 'house_rent', 'conveyance', 'other_allowance'].reduce((s, k) => s + Number(f[k] || 0), 0)
  const save = async (e) => {
    e.preventDefault(); setErr('')
    try { await api.saveEmployee({ ...f, id: emp.id }); onSaved(isNew ? `${f.full_name} added.` : `${f.full_name} saved.`) } catch (x) { setErr(x.message) }
  }
  return (
    <Modal title={isNew ? 'Add employee' : `${emp.emp_code} · ${emp.full_name}`} onClose={onClose} wide>
      {!isNew && <div className="tabs">{['Details', 'Documents'].map((t) => <button key={t} type="button" className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>}
      {tab === 'Documents' ? <EmpDocs emp={emp} /> :
      <form className="form" onSubmit={save}>
        <fieldset disabled={!canEdit}><legend>Personal</legend>
          <div className="grid4">
            <label>Full name<input value={f.full_name} onChange={set('full_name')} required /></label>
            <label>Father name<input value={f.father_name} onChange={set('father_name')} /></label>
            <label>CNIC<input value={f.cnic} onChange={set('cnic')} placeholder="35202-1234567-1" /></label>
            <label>Mobile<input value={f.phone} onChange={set('phone')} /></label>
            <label>Emergency contact<input value={f.emergency_phone} onChange={set('emergency_phone')} /></label>
            <label style={{ gridColumn: 'span 3' }}>Address<input value={f.address} onChange={set('address')} /></label>
          </div>
        </fieldset>
        <fieldset disabled={!canEdit}><legend>Job</legend>
          <div className="grid4">
            <label>Designation<input value={f.designation} onChange={set('designation')} placeholder="e.g. Technician" /></label>
            <label>Department<select value={f.department_id} onChange={set('department_id')}><option value="">—</option>{H.departments.filter((d) => d.active || d.id === Number(f.department_id)).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
            <label>Site / location<select value={f.site_id} onChange={set('site_id')}><option value="">—</option>{H.sites.filter((d) => d.active || d.id === Number(f.site_id)).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
            <label>Employment type<select value={f.employment_type} onChange={(e) => setF({ ...f, employment_type: e.target.value, salary_type: e.target.value === 'daily_wage' ? 'daily' : f.salary_type === 'daily' ? 'monthly' : f.salary_type })}>
              {Object.entries(EMP_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Joining date<input type="date" value={f.join_date} onChange={set('join_date')} /></label>
            {!isNew && <label>Status<select value={f.status} onChange={set('status')}><option value="active">Active</option><option value="left">Left the company</option></select></label>}
            {f.status === 'left' && <label>Leaving date<input type="date" value={f.leave_date} onChange={set('leave_date')} /></label>}
            {lvl('hr') >= 3 && (
              <label>ERP login (for own payslips)<select value={f.profile_id} onChange={set('profile_id')}><option value="">Not linked</option>{lk.users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></label>
            )}
          </div>
        </fieldset>
        <fieldset disabled={!canSalary || !canEdit}><legend>Salary {!canSalary && '(only Payroll Manager can change)'}</legend>
          <div className="grid4">
            <label>Salary type<select value={f.salary_type} onChange={set('salary_type')}><option value="monthly">Monthly</option><option value="daily">Daily wage</option></select></label>
            {daily ? (
              <label>Daily rate (Rs)<input type="number" min="0" value={f.daily_rate} onChange={set('daily_rate')} /></label>
            ) : (<>
              <label>Basic salary (Rs)<input type="number" min="0" value={f.basic_salary} onChange={set('basic_salary')} /></label>
              <label>House rent (Rs)<input type="number" min="0" value={f.house_rent} onChange={set('house_rent')} /></label>
              <label>Conveyance (Rs)<input type="number" min="0" value={f.conveyance} onChange={set('conveyance')} /></label>
              <label>Other allowance (Rs)<input type="number" min="0" value={f.other_allowance} onChange={set('other_allowance')} /></label>
            </>)}
            <label>Overtime rate per hour<input type="number" min="0" value={f.overtime_rate} onChange={set('overtime_rate')} placeholder="auto" /></label>
            <label>Bank<input value={f.bank_name} onChange={set('bank_name')} /></label>
            <label>Account / IBAN<input value={f.bank_account} onChange={set('bank_account')} /></label>
          </div>
          <p className="muted small" style={{ margin: 0 }}>{daily ? 'Approx. monthly at 26 days: ' : 'Monthly gross: '}<b>{rs(gross)}</b>. Overtime rate left empty is worked out from the salary.</p>
        </fieldset>
        <label>Notes<input value={f.notes} onChange={set('notes')} disabled={!canEdit} /></label>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Close</button>{canEdit && <button className="primary">{isNew ? 'Add employee' : 'Save'}</button>}</div>
      </form>}
    </Modal>
  )
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'None']
function HrRules({ S, onClose, onSaved }) {
  const [f, setF] = useState({ working_days: 26, weekly_off: 'Sunday', late_grace_minutes: 15, lates_per_absent: 3, ot_multiplier: 1, work_hours_per_day: 8, salary_day: 7,
    deduct_absent: true, deduct_late: true, pay_overtime: true, half_day_factor: 0.5, ...S })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const save = async (e) => {
    e.preventDefault(); setErr('')
    const num = ['working_days', 'late_grace_minutes', 'lates_per_absent', 'ot_multiplier', 'work_hours_per_day', 'salary_day', 'half_day_factor']
    try { await api.saveHrSettings({ ...f, ...Object.fromEntries(num.map((k) => [k, Number(f[k])])) }); onSaved() } catch (x) { setErr(x.message) }
  }
  return (
    <Modal title="HR rules" onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <p className="muted small" style={{ margin: 0 }}>Set your own rules. Payroll uses whatever is saved here the next time it is calculated. Approved payrolls do not change.</p>
        <fieldset><legend>Working time</legend>
          <div className="grid4">
            <label>Working days per month<input type="number" min="1" max="31" value={f.working_days} onChange={set('working_days')} /></label>
            <label>Work hours per day<input type="number" min="1" max="24" step="0.5" value={f.work_hours_per_day} onChange={set('work_hours_per_day')} /></label>
            <label>Weekly off<select value={f.weekly_off} onChange={set('weekly_off')}>{DAYS.map((d) => <option key={d}>{d}</option>)}</select></label>
            <label>Salary paid on (day of month)<input type="number" min="1" max="31" value={f.salary_day} onChange={set('salary_day')} /></label>
          </div>
        </fieldset>
        <fieldset><legend>Absent and half day</legend>
          <div className="grid4">
            <label className="chk"><input type="checkbox" checked={f.deduct_absent} onChange={set('deduct_absent')} /> Deduct salary for absent days</label>
            <label>Half day counts as (part of a day deducted)<input type="number" min="0" max="1" step="0.25" value={f.half_day_factor} onChange={set('half_day_factor')} /></label>
          </div>
          <p className="muted small" style={{ margin: 0 }}>One day of salary = monthly salary / {f.working_days || '?'} working days.</p>
        </fieldset>
        <fieldset><legend>Late arrival</legend>
          <div className="grid4">
            <label className="chk"><input type="checkbox" checked={f.deduct_late} onChange={set('deduct_late')} /> Deduct for late arrivals</label>
            <label>Grace minutes (not counted late)<input type="number" min="0" value={f.late_grace_minutes} onChange={set('late_grace_minutes')} /></label>
            <label>Late arrivals = 1 day deducted<input type="number" min="0" value={f.lates_per_absent} onChange={set('lates_per_absent')} /></label>
          </div>
        </fieldset>
        <fieldset><legend>Overtime</legend>
          <div className="grid4">
            <label className="chk"><input type="checkbox" checked={f.pay_overtime} onChange={set('pay_overtime')} /> Pay overtime</label>
            <label>Overtime rate multiplier<input type="number" min="0" step="0.25" value={f.ot_multiplier} onChange={set('ot_multiplier')} /></label>
          </div>
          <p className="muted small" style={{ margin: 0 }}>Overtime per hour = one day salary / {f.work_hours_per_day || '?'} hours x {f.ot_multiplier || 0}, unless the employee has a fixed overtime rate.</p>
        </fieldset>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save rules</button></div>
      </form>
    </Modal>
  )
}

function OrgForm({ H, add, onClose, onChanged }) {
  const [err, setErr] = useState('')
  const run = async (fn) => { setErr(''); try { await fn(); onChanged() } catch (e) { setErr(e.message) } }
  const rename = async (kind, x) => { const n = await ask('New name', { placeholder: x.name }); if (n?.trim()) run(() => (kind === 'dept' ? api.updateDept(x.id, { name: n.trim() }) : api.updateSite(x.id, { name: n.trim() }))) }
  const toggle = (kind, x) => run(() => (kind === 'dept' ? api.updateDept(x.id, { active: !x.active }) : api.updateSite(x.id, { active: !x.active })))
  const block = (kind, title, rows) => (
    <section>
      <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>{title}</h2><button className="secondary small" onClick={() => add(kind)}>Add</button></div>
      <ul className="list">{rows.map((x) => (
        <li key={x.id}><span className={x.active ? '' : 'muted'}>{x.name}{!x.active && ' (inactive)'}</span>
          <span className="row"><button className="link small" onClick={() => rename(kind, x)}>Rename</button><button className="link small" onClick={() => toggle(kind, x)}>{x.active ? 'Deactivate' : 'Activate'}</button></span></li>
      ))}{rows.length === 0 && <li className="muted small">None yet</li>}</ul>
    </section>
  )
  return (
    <Modal title="Departments and sites" onClose={onClose} wide>
      <div className="cols2">{block('dept', 'Departments', H.departments)}{block('site', 'Sites / work locations', H.sites)}</div>
      <div className="err" hidden={!err}>{err}</div>
      <div className="actions"><button className="primary" onClick={onClose}>Done</button></div>
    </Modal>
  )
}
