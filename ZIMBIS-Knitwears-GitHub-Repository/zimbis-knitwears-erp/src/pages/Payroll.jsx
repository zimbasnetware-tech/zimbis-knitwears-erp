import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import { rs, money, fmtDate, fmtDT, today, amountInWords } from '../lib/util'

const RUN_ST = { draft: ['Draft', 'amber'], approved: ['Approved — to pay', 'blue'], paid: ['Paid', 'green'] }
export const monthLabel = (m) => new Date(m + 'T00:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

export default function Payroll() {
  const { me, lvl, refresh } = useApp()
  const [month, setMonth] = useState(() => { const t = new Date(); const d = new Date(t.getFullYear(), t.getMonth() - (t.getDate() < 20 ? 1 : 0), 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` })
  const mon = month + '-01'
  const { data: run, err } = useLoad(() => api.payrollRun(mon), [mon])
  const { data: runs } = useLoad(() => api.payrollRuns())
  const { data: H } = useLoad(() => api.hrLookups())
  const [slip, setSlip] = useState(null)
  const [adj, setAdj] = useState(null)
  const [pay, setPay] = useState(false)
  const [sel, setSel] = useState([])
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (run === null && !runs) return <Loading />

  const run1 = async (fn, ok) => { setMsg(''); try { await fn(); setMsg(ok); setSel([]); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  const slips = run?.slips || []
  const unpaid = slips.filter((s) => !s.paid)
  const tot = (k) => slips.reduce((a, s) => a + Number(s[k] || 0), 0)
  const unmarked = slips.filter((s) => s.unmarked > 0).length
  const dname = (id) => H?.departments.find((d) => d.id === id)?.name || ''

  return (
    <>
      <div className="phead">
        <div><h1>Payroll</h1><p className="sub">Salaries worked out from attendance, advances and overtime</p></div>
        <div className="row">
          <label className="chk">Month <input type="month" value={month} max={today().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} /></label>
          {lvl('payroll') >= 3 && (!run || run.status === 'draft') && (
            <button className="primary" onClick={async () => { if (!run || (await ask(`Recalculate ${monthLabel(mon)} from the latest attendance? Manual adjustments will be cleared.`, { yesNo: true }))) run1(() => api.generatePayroll(mon), 'Payroll calculated.') }}>
              {run ? 'Recalculate' : 'Generate payroll'}</button>
          )}
          {run?.status === 'draft' && lvl('payroll') >= 4 && <button className="primary" onClick={async () => { if (await ask(`Approve payroll for ${monthLabel(mon)}? Attendance and payslips for this month will be locked.`, { yesNo: true })) run1(() => api.approvePayroll(run.id), 'Payroll approved. Employees with an ERP login can now see their payslips.') }}>Approve payroll</button>}
          {run && run.status !== 'draft' && unpaid.length > 0 && lvl('accounts') >= 2 && <button className="primary" onClick={() => setPay(true)}>Pay salaries{sel.length ? ` (${sel.length})` : ''}</button>}
        </div>
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}

      {!run ? (
        <div className="card soonbox"><p style={{ margin: 0 }}>No payroll for {monthLabel(mon)} yet. {lvl('payroll') >= 3 ? 'Mark attendance, then click Generate payroll.' : 'The payroll manager has not generated it yet.'}</p></div>
      ) : (<>
        <div className="kpis">
          <div className="kpi"><span className="kl">Status</span><span className="kv" style={{ fontSize: 18 }}><span className={'chip ' + RUN_ST[run.status][1]}>{RUN_ST[run.status][0]}</span></span><span className="ks">{slips.length} employees</span></div>
          <div className="kpi"><span className="kl">Gross + overtime</span><span className="kv">{money(run.total_gross)}</span></div>
          <div className="kpi bad"><span className="kl">Deductions</span><span className="kv">{money(tot('absent_deduction') + tot('late_deduction') + tot('advance_deduction') + tot('other_deduction'))}</span><span className="ks">Advances {rs(tot('advance_deduction'))}</span></div>
          <div className="kpi good"><span className="kl">Net payable</span><span className="kv">{money(run.total_net)}</span><span className="ks">{unpaid.length ? `${unpaid.length} unpaid · ${rs(unpaid.reduce((a, s) => a + s.net, 0))}` : 'All paid'}</span></div>
        </div>
        {run.status === 'draft' && unmarked > 0 && <div className="alert">{unmarked} employee{unmarked > 1 ? 's have' : ' has'} days with no attendance marked. Unmarked days are not deducted — check before approving.</div>}
        {run.status === 'draft' && <p className="muted small">Calculated {fmtDT(run.generated_at)}. The person who generates payroll cannot approve it. Approval opens on the last day of the month.</p>}
        <div className="tablewrap">
          <table className="tbl pay">
            <thead><tr>
              {run.status !== 'draft' && <th />}
              <th>Employee</th><th className="num">P</th><th className="num">A</th><th className="num">L</th><th className="num">H</th><th className="num">Late</th><th className="num">OT h</th>
              <th className="num">Gross</th><th className="num">Absent / late</th><th className="num">Overtime</th><th className="num">Advance</th><th className="num">Other</th><th className="num">Net</th><th />
            </tr></thead>
            <tbody>
              {slips.map((s) => (
                <tr key={s.id} onClick={() => setSlip(s)}>
                  {run.status !== 'draft' && <td onClick={(e) => e.stopPropagation()}>{!s.paid && <input type="checkbox" checked={sel.includes(s.id)} onChange={(e) => setSel(e.target.checked ? [...sel, s.id] : sel.filter((x) => x !== s.id))} />}</td>}
                  <td className="nowrap"><b>{s.emp.full_name}</b><div className="muted small">{s.emp.emp_code}{s.salary_type === 'daily' ? ' · daily wage' : ''}{s.unmarked ? <span className="bad"> · {s.unmarked} unmarked</span> : ''}</div></td>
                  <td className="num">{s.present}</td><td className="num">{s.absent || ''}</td><td className="num">{s.leave || ''}</td><td className="num">{s.half_day || ''}</td><td className="num">{s.late_count || ''}</td><td className="num">{Number(s.ot_hours) || ''}</td>
                  <td className="num mono">{rs(s.gross)}</td>
                  <td className="num mono bad">{s.absent_deduction + s.late_deduction ? '- ' + rs(s.absent_deduction + s.late_deduction) : ''}</td>
                  <td className="num mono good">{s.ot_amount ? rs(s.ot_amount) : ''}</td>
                  <td className="num mono bad">{s.advance_deduction ? '- ' + rs(s.advance_deduction) : ''}</td>
                  <td className="num mono">{s.other_addition - s.other_deduction ? rs(s.other_addition - s.other_deduction) : ''}</td>
                  <td className="num mono"><b>{rs(s.net)}</b></td>
                  <td onClick={(e) => e.stopPropagation()} className="nowrap">
                    {run.status === 'draft' && lvl('payroll') >= 3 && <button className="link small" onClick={() => setAdj(s)}>Adjust</button>}
                    {s.paid && <span className="chip green">Paid</span>}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr>{run.status !== 'draft' && <td />}<td colSpan="7">Total</td><td className="num mono">{rs(tot('gross'))}</td><td className="num mono">{rs(tot('absent_deduction') + tot('late_deduction'))}</td>
              <td className="num mono">{rs(tot('ot_amount'))}</td><td className="num mono">{rs(tot('advance_deduction'))}</td><td className="num mono">{rs(tot('other_addition') - tot('other_deduction'))}</td><td className="num mono">{rs(run.total_net)}</td><td /></tr></tfoot>
          </table>
        </div>
      </>)}

      {runs?.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>Payroll history</h2>
          <ul className="list">{runs.map((r) => (
            <li key={r.id} style={{ cursor: 'pointer' }} onClick={() => setMonth(r.month.slice(0, 7))}>
              <b>{monthLabel(r.month)}</b><span className="row"><span className="mono">{rs(r.total_net)}</span><span className={'chip ' + RUN_ST[r.status][1]}>{RUN_ST[r.status][0]}</span></span>
            </li>))}</ul>
        </div>
      )}

      {slip && <Modal title={'Payslip · ' + slip.emp.full_name} onClose={() => setSlip(null)} wide><Payslip s={slip} month={mon} dept={dname(slip.emp.department_id)} />
        <div className="actions noprint"><button className="secondary" onClick={() => window.print()}>Print</button><button className="primary" onClick={() => setSlip(null)}>Close</button></div></Modal>}
      {adj && <AdjustForm s={adj} onClose={() => setAdj(null)} onSave={(a, d, n) => { const x = adj; setAdj(null); run1(() => api.adjustPayslip(x.id, a, d, n), 'Adjustment saved for ' + x.emp.full_name + '.') }} />}
      {pay && <PayForm count={sel.length || unpaid.length} total={(sel.length ? unpaid.filter((s) => sel.includes(s.id)) : unpaid).reduce((a, s) => a + s.net, 0)} onClose={() => setPay(false)}
        onPay={(acc) => { setPay(false); run1(() => api.paySalaries(run.id, acc, sel.length ? sel : null), 'Salaries paid and posted to the cash book, one line per employee.') }} />}
      <span hidden>{me.id}</span>
    </>
  )
}

export function Payslip({ s, month, dept }) {
  const ded = s.absent_deduction + s.late_deduction + s.advance_deduction + s.other_deduction
  return (
    <div className="doc slip printarea">
      <div className="doc-head qhead">
        <div><div className="doc-brand">ASG <span>Systems</span></div><div className="muted small">Security &amp; Automation Solutions · asg.com.pk</div></div>
        <div className="doc-title"><div>PAYSLIP</div><b style={{ fontSize: 17 }}>{monthLabel(month)}</b>{s.paid && <span className="chip green">Paid {fmtDate(s.paid_at)}</span>}</div>
      </div>
      <div className="doc-grid">
        <div><span>Employee</span><b>{s.emp.full_name}</b></div>
        <div><span>Code</span><b>{s.emp.emp_code}</b></div>
        <div><span>Designation</span><b>{s.emp.designation || '—'}</b></div>
        <div><span>Department</span><b>{dept || '—'}</b></div>
        <div><span>CNIC</span><b>{s.emp.cnic || '—'}</b></div>
        <div><span>Bank</span><b>{[s.emp.bank_name, s.emp.bank_account].filter(Boolean).join(' · ') || '—'}</b></div>
        <div><span>Attendance</span><b>P {s.present} · A {s.absent} · L {s.leave} · H {s.half_day}</b></div>
        <div><span>Late / overtime</span><b>{s.late_count} late · {Number(s.ot_hours)} h OT</b></div>
      </div>
      <div className="slipcols">
        <table className="qtot"><tbody>
          <tr><td colSpan="2"><b>Earnings</b></td></tr>
          {s.salary_type === 'daily' ? <tr><td>Wages ({s.present + s.half_day * 0.5} days x {rs(s.basic)})</td><td>{rs(s.gross)}</td></tr> : <>
            <tr><td>Basic salary</td><td>{rs(s.basic)}</td></tr><tr><td>Allowances</td><td>{rs(s.allowances)}</td></tr>
            {s.gross !== s.basic + s.allowances && <tr><td>Pro-rated for days in service</td><td>{rs(s.gross)}</td></tr>}
          </>}
          {s.ot_amount > 0 && <tr><td>Overtime</td><td>{rs(s.ot_amount)}</td></tr>}
          {s.other_addition > 0 && <tr><td>Other addition</td><td>{rs(s.other_addition)}</td></tr>}
        </tbody></table>
        <table className="qtot"><tbody>
          <tr><td colSpan="2"><b>Deductions</b></td></tr>
          <tr><td>Absent / half day</td><td>{rs(s.absent_deduction)}</td></tr>
          <tr><td>Late arrivals</td><td>{rs(s.late_deduction)}</td></tr>
          <tr><td>Advance installment</td><td>{rs(s.advance_deduction)}</td></tr>
          {s.other_deduction > 0 && <tr><td>Other deduction</td><td>{rs(s.other_deduction)}</td></tr>}
          <tr><td>Total deductions</td><td>{rs(ded)}</td></tr>
        </tbody></table>
      </div>
      {s.adjust_note && <p className="small">Note: {s.adjust_note}</p>}
      <div className="qsum"><div className="words"><span>Net pay in words</span><b>{amountInWords(s.net)}</b></div>
        <table className="qtot"><tbody><tr className="grand"><td>Net pay</td><td>{rs(s.net)}</td></tr></tbody></table></div>
      <div className="doc-sign qsign"><div><span>Prepared by (HR)</span><b /></div><div><span>Approved by</span><b /></div><div><span>Received by employee</span><b /></div></div>
    </div>
  )
}

function AdjustForm({ s, onClose, onSave }) {
  const [a, setA] = useState(s.other_addition || '')
  const [d, setD] = useState(s.other_deduction || '')
  const [n, setN] = useState(s.adjust_note || '')
  return (
    <Modal title={'Adjust · ' + s.emp.full_name} onClose={onClose}>
      <div className="form">
        <div className="cols2">
          <label>Addition (bonus, arrears) Rs<input type="number" min="0" value={a} onChange={(e) => setA(e.target.value)} /></label>
          <label>Deduction (loss, fine) Rs<input type="number" min="0" value={d} onChange={(e) => setD(e.target.value)} /></label>
        </div>
        <label>Reason (required)<input value={n} onChange={(e) => setN(e.target.value)} placeholder="e.g. Eid bonus / tool lost at site" /></label>
        <div className="actions"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" onClick={() => onSave(a, d, n)}>Save</button></div>
      </div>
    </Modal>
  )
}

function PayForm({ count, total, onClose, onPay }) {
  const { data: accs } = useLoad(() => api.cashAccounts())
  const [acc, setAcc] = useState('')
  if (!accs) return null
  const list = accs.filter((a) => a.active)
  const pick = acc || list.find((a) => a.kind === 'bank')?.id || list[0]?.id
  return (
    <Modal title="Pay salaries" onClose={onClose}>
      <p>{count} employee{count > 1 ? 's' : ''} · <b>{rs(total)}</b></p>
      <label>Pay from<select value={pick} onChange={(e) => setAcc(Number(e.target.value))}>{list.map((a) => <option key={a.id} value={a.id}>{a.name} (balance {rs(a.balance)})</option>)}</select></label>
      <p className="muted small">Each salary posts to the cash book as its own line. Advance installments are recovered automatically.</p>
      <div className="actions"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" onClick={() => onPay(pick)}>Pay and post</button></div>
    </Modal>
  )
}
