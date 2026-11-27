import { useState } from 'react'
import { ProjectCodes } from '../components/kit'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import { rs, money, fmtDate, fmtDT, today } from '../lib/util'

export const EXP_CATS = ['Fuel', 'Transport', 'Travel', 'Food', 'Client meeting', 'Site expense', 'Repair / maintenance', 'Office supplies', 'Utility bill', 'Mobile / internet', 'Tender fee', 'Other']
const ST = { submitted: ['Waiting approval', 'amber'], approved: ['Approved — cashier to pay', 'blue'], rejected: ['Rejected', 'gray'], paid: ['Paid', 'green'] }

export default function Expenses() {
  const { me, lvl, refresh } = useApp()
  const { data, err } = useLoad(() => api.listExpenses())
  const { data: accs } = useLoad(() => (lvl('accounts') >= 2 ? api.cashAccounts() : Promise.resolve([])))
  const [st, setSt] = useState('')
  const [mine, setMine] = useState(lvl('accounts') < 1)
  const [form, setForm] = useState(false)
  const [pay, setPay] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!data) return <Loading />

  const mgr = lvl('accounts') >= 3
  const sum = (s) => data.filter((e) => e.status === s).reduce((a, e) => a + Number(e.amount), 0)
  const cnt = (s) => data.filter((e) => e.status === s).length
  const month = today().slice(0, 7)
  const paidM = data.filter((e) => e.status === 'paid' && (e.paid_at || '').slice(0, 7) === month).reduce((a, e) => a + Number(e.amount), 0)
  const rows = data.filter((e) => (!st || e.status === st) && (!mine || e.claimant === me.id))
  const run = async (fn, ok) => { setMsg(''); try { await fn(); setMsg(ok); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  const byCat = {}
  data.filter((e) => e.status === 'paid' && (e.paid_at || '').slice(0, 7) === month).forEach((e) => (byCat[e.category] = (byCat[e.category] || 0) + Number(e.amount)))
  const catMax = Math.max(1, ...Object.values(byCat))

  return (
    <>
      <div className="phead">
        <div><h1>Expense Claims</h1><p className="sub">Spend from your pocket, claim it here. Paid claims post to the cash book automatically.</p></div>
        <button className="primary" onClick={() => setForm(true)}>New expense claim</button>
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <div className="kpis">
        <button className={'kpi' + (cnt('submitted') ? ' warn' : '')} onClick={() => setSt('submitted')}><span className="kl">Waiting approval</span><span className="kv">{cnt('submitted')}</span><span className="ks">{rs(sum('submitted'))}</span></button>
        <button className="kpi" onClick={() => setSt('approved')}><span className="kl">Approved, to pay</span><span className="kv">{cnt('approved')}</span><span className="ks">{rs(sum('approved'))}</span></button>
        <button className="kpi good" onClick={() => setSt('paid')}><span className="kl">Paid this month</span><span className="kv">{money(paidM)}</span><span className="ks">{cnt('paid')} claims in total</span></button>
      </div>
      {mgr && cnt('submitted') > 0 && <div className="alert">{cnt('submitted')} claim{cnt('submitted') > 1 ? 's are' : ' is'} waiting for your approval.</div>}
      {lvl('accounts') >= 1 && Object.keys(byCat).length > 0 && (
        <div className="card">
          <h2>Paid this month by category</h2>
          {Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => (
            <div key={c} className="bar"><span>{c}</span><div className="bt"><i style={{ width: (100 * v) / catMax + '%' }} /></div><span className="bv">{rs(v)}</span></div>
          ))}
        </div>
      )}
      <div className="filters">
        <select value={st} onChange={(e) => setSt(e.target.value)}><option value="">All statuses</option>{Object.entries(ST).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        {lvl('accounts') >= 1 && <label className="chk"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only my claims</label>}
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Claim</th><th>Date</th><th>Claimed by / pay to</th><th>Category</th><th>Description</th><th className="num">Amount</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} style={{ cursor: 'default' }}>
                <td className="mono"><b>{e.claim_no}</b></td>
                <td className="nowrap">{fmtDate(e.claim_date)}</td>
                <td>{e.who?.full_name}{e.pay_to && e.pay_to !== e.who?.full_name && <div className="small">Pay to: <b>{e.pay_to}</b></div>}</td>
                <td>{e.category}</td>
                <td>{e.description}{e.project && <div className="muted small">Project: {e.project}</div>}{e.bill_ref && <div className="muted small">Bill: {e.bill_ref}</div>}
                  {e.decision_note && <div className="muted small">Note: {e.decision_note}</div>}</td>
                <td className="num mono">{rs(e.amount)}</td>
                <td><span className={'chip ' + ST[e.status][1]}>{ST[e.status][0]}</span>{e.decider && <div className="muted small">{e.decider.full_name}{e.paid_at ? ' · paid ' + fmtDT(e.paid_at) : ''}</div>}</td>
                <td className="nowrap">
                  {mgr && e.status === 'submitted' && (e.claimant !== me.id || me.is_master) && <>
                    <button className="primary small" onClick={() => run(() => api.decideExpense(e.id, true), e.claim_no + ' approved.')}>Approve</button>{' '}
                    <button className="ghost small" onClick={async () => { const n = await ask('Reason for rejecting'); if (n?.trim()) run(() => api.decideExpense(e.id, false, n), e.claim_no + ' rejected.') }}>Reject</button>
                  </>}
                  {lvl('accounts') >= 2 && e.status === 'approved' && <button className="secondary small" onClick={() => setPay(e)}>Pay</button>}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan="8" className="muted pad">No claims</td></tr>}
          </tbody>
        </table>
      </div>
      {form && <ClaimForm onClose={() => setForm(false)} onSaved={() => { setForm(false); setMsg('Claim submitted. The accounts manager has been notified.'); refresh() }} />}
      {pay && (
        <PayForm claim={pay} accs={(accs || []).filter((a) => a.active)} onClose={() => setPay(null)}
          onPay={(acc) => { const c = pay; setPay(null); run(() => api.payExpense(c.id, acc), `${c.claim_no} paid. ${rs(c.amount)} posted to the cash book.`) }} />
      )}
    </>
  )
}

function ClaimForm({ onClose, onSaved }) {
  const [f, setF] = useState({ claim_date: today(), category: 'Fuel', amount: '', description: '', project: '', bill_ref: '', pay_to: '' })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.submitExpense(f); onSaved() } catch (x) { setErr(x.message) } }
  return (
    <Modal title="New expense claim" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <div className="cols2">
          <label>Date<input type="date" value={f.claim_date} max={today()} onChange={set('claim_date')} /></label>
          <label>Category<select value={f.category} onChange={set('category')}>{EXP_CATS.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Amount (Rs)<input type="number" step="any" min="0" value={f.amount} onChange={set('amount')} required /></label>
          <label>Bill / receipt no.<input value={f.bill_ref} onChange={set('bill_ref')} placeholder="optional" /></label>
        </div>
        <label>What was it for?<input value={f.description} onChange={set('description')} required placeholder="e.g. Fuel — site survey at DHA Phase 6" /></label>
        <div className="cols2">
          <label>Pay to (who receives the money)<input value={f.pay_to} onChange={set('pay_to')} placeholder="Leave empty if it is you" /></label>
          <label>Project / site<input list="prj-codes" value={f.project} onChange={set('project')} placeholder="optional, e.g. AIIAP BHS" /><ProjectCodes /></label>
        </div>
        <p className="muted small" style={{ margin: 0 }}>Keep the paper bill. Step 1: the accounts manager approves. Step 2: the cashier pays it from Office Cash and Bank (they are notified as soon as it is approved).</p>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Submit claim</button></div>
      </form>
    </Modal>
  )
}

function PayForm({ claim, accs, onClose, onPay }) {
  const [acc, setAcc] = useState(accs.find((a) => a.kind === 'cash')?.id || accs[0]?.id)
  return (
    <Modal title={'Pay ' + claim.claim_no} onClose={onClose}>
      <p><b>{claim.who?.full_name}</b> · {claim.category} · {claim.description}</p>
      <p className="big">{rs(claim.amount)}</p>
      <label>Pay from<select value={acc} onChange={(e) => setAcc(Number(e.target.value))}>{accs.map((a) => <option key={a.id} value={a.id}>{a.name} (balance {rs(a.balance)})</option>)}</select></label>
      <div className="actions"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" onClick={() => onPay(acc)}>Pay and post</button></div>
    </Modal>
  )
}
