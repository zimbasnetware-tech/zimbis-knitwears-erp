import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import { rs, fmtDate } from '../lib/util'

const ST = { requested: ['Waiting approval', 'amber'], approved: ['Approved — to pay', 'blue'], rejected: ['Rejected', 'gray'], paid: ['Recovering', 'red'], recovered: ['Recovered', 'green'] }

export default function Advances() {
  const { me, lvl, refresh } = useApp()
  const { data, err } = useLoad(() => api.listAdvances())
  const { data: emps } = useLoad(() => api.listEmployees())
  const { data: accs } = useLoad(() => (lvl('accounts') >= 2 ? api.cashAccounts() : Promise.resolve([])))
  const [form, setForm] = useState(false)
  const [pay, setPay] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const run = async (fn, ok) => { setMsg(''); try { await fn(); setMsg(ok); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  const out = data.filter((a) => a.status === 'paid').reduce((s, a) => s + a.amount - a.recovered, 0)
  const canAsk = lvl('hr') >= 2 || me.employee_id
  return (
    <>
      <div className="phead">
        <div><h1>Salary Advances</h1><p className="sub">Requested, approved by HR, paid by the cashier, recovered from salary in installments</p></div>
        {canAsk && <button className="primary" onClick={() => setForm(true)}>Request advance</button>}
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <div className="kpis">
        <div className="kpi warn"><span className="kl">Waiting approval</span><span className="kv">{data.filter((a) => a.status === 'requested').length}</span></div>
        <div className="kpi"><span className="kl">Approved, to pay</span><span className="kv">{data.filter((a) => a.status === 'approved').length}</span></div>
        <div className="kpi bad"><span className="kl">Outstanding with employees</span><span className="kv">{rs(out)}</span></div>
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Advance</th><th>Employee</th><th>Date</th><th>Reason</th><th className="num">Amount</th><th className="num">Per month</th><th className="num">Recovered</th><th>Status</th><th /></tr></thead>
          <tbody>
            {data.map((a) => (
              <tr key={a.id} style={{ cursor: 'default' }}>
                <td className="mono"><b>{a.adv_no}</b></td><td>{a.emp?.full_name}<div className="muted small">{a.emp?.emp_code}</div></td>
                <td className="nowrap">{fmtDate(a.req_date)}</td><td>{a.reason}{a.decision_note && <div className="muted small">Note: {a.decision_note}</div>}</td>
                <td className="num mono">{rs(a.amount)}</td><td className="num mono">{rs(a.installment)}</td><td className="num mono">{rs(a.recovered)}</td>
                <td><span className={'chip ' + ST[a.status][1]}>{ST[a.status][0]}</span></td>
                <td className="nowrap">
                  {a.status === 'requested' && lvl('hr') >= 3 && <>
                    <button className="primary small" onClick={() => run(() => api.decideAdvance(a.id, true), a.adv_no + ' approved.')}>Approve</button>{' '}
                    <button className="ghost small" onClick={async () => { const n = await ask('Reason for rejecting'); if (n?.trim()) run(() => api.decideAdvance(a.id, false, n), a.adv_no + ' rejected.') }}>Reject</button>
                  </>}
                  {a.status === 'approved' && lvl('accounts') >= 2 && <button className="secondary small" onClick={() => setPay(a)}>Pay</button>}
                </td>
              </tr>
            ))}
            {data.length === 0 && <tr><td colSpan="9" className="muted pad">No advances</td></tr>}
          </tbody>
        </table>
      </div>
      {form && <RequestForm emps={(emps || []).filter((e) => e.status === 'active')} onClose={() => setForm(false)} onSaved={() => { setForm(false); setMsg('Advance requested. HR has been notified.'); refresh() }} />}
      {pay && (
        <Modal title={'Pay ' + pay.adv_no} onClose={() => setPay(null)}>
          <PayPick accs={(accs || []).filter((x) => x.active)} amount={pay.amount} who={pay.emp?.full_name} onClose={() => setPay(null)}
            onPay={(acc) => { const a = pay; setPay(null); run(() => api.payAdvance(a.id, acc), `${a.adv_no} paid. ${rs(a.amount)} posted to the cash book.`) }} />
        </Modal>
      )}
    </>
  )
}

function PayPick({ accs, amount, who, onClose, onPay }) {
  const [acc, setAcc] = useState(accs.find((a) => a.kind === 'cash')?.id || accs[0]?.id)
  return (<>
    <p><b>{who}</b> · <span className="big">{rs(amount)}</span></p>
    <label>Pay from<select value={acc} onChange={(e) => setAcc(Number(e.target.value))}>{accs.map((a) => <option key={a.id} value={a.id}>{a.name} (balance {rs(a.balance)})</option>)}</select></label>
    <div className="actions"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" onClick={() => onPay(acc)}>Pay and post</button></div>
  </>)
}

function RequestForm({ emps, onClose, onSaved }) {
  const { me, lvl } = useApp()
  const [f, setF] = useState({ employee_id: lvl('hr') >= 2 ? '' : me.employee_id, amount: '', installment: '', reason: '' })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const months = f.amount && f.installment ? Math.ceil(Number(f.amount) / Number(f.installment)) : null
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.requestAdvance(f); onSaved() } catch (x) { setErr(x.message) } }
  return (
    <Modal title="Request salary advance" onClose={onClose}>
      <form className="form" onSubmit={save}>
        {lvl('hr') >= 2 && <label>Employee<select value={f.employee_id} onChange={set('employee_id')} required><option value="">Select</option>{emps.map((e) => <option key={e.id} value={e.id}>{e.emp_code} · {e.full_name}</option>)}</select></label>}
        <div className="cols2">
          <label>Amount (Rs)<input type="number" min="0" value={f.amount} onChange={set('amount')} required /></label>
          <label>Deduct per month (Rs)<input type="number" min="0" value={f.installment} onChange={set('installment')} placeholder="all in one month" /></label>
        </div>
        {months && <p className="muted small" style={{ margin: 0 }}>Recovered in about {months} month{months > 1 ? 's' : ''}.</p>}
        <label>Reason<input value={f.reason} onChange={set('reason')} /></label>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Submit request</button></div>
      </form>
    </Modal>
  )
}
