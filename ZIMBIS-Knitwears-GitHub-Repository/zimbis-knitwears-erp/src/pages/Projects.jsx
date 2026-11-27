import { useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import { Chip, Tabs, Kpi, Facts, ItemLines, useForm } from '../components/kit'
import { rs, money, fmtDate, today } from '../lib/util'
import { INVST } from './Sales'

export const PRJST = { planning: ['Planning', 'gray'], active: ['Active', 'blue'], on_hold: ['On hold', 'amber'], completed: ['Handed over', 'green'], closed: ['Closed', 'gray'], cancelled: ['Cancelled', 'gray'] }
export const GKIND = { bid_security: 'Bid security', performance: 'Performance guarantee', advance_payment: 'Advance payment guarantee', retention: 'Retention guarantee', other: 'Other' }
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0)
const Bar = ({ v, tone }) => <div className="pbar"><span className={tone || ''} style={{ width: Math.min(100, Math.max(0, v)) + '%' }} /></div>

export default function Projects() {
  const { lvl, refresh } = useApp()
  const nav = useNavigate()
  const { data, err } = useLoad(() => api.listProjects())
  const { data: G } = useLoad(() => api.listGuarantees())
  const [st, setSt] = useState('live')
  const [form, setForm] = useState(false)
  const [tab, setTab] = useState('Projects')
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const live = data.filter((p) => ['planning', 'active', 'on_hold'].includes(p.status))
  const S = (k) => live.reduce((a, p) => a + Number(p.summary?.[k] || 0), 0)
  const rows = data.filter((p) => (st === 'live' ? ['planning', 'active', 'on_hold'].includes(p.status) : !st || p.status === st))
  const gExp = (G || []).filter((g) => g.status === 'active' && g.expiry_date && g.expiry_date <= new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10))
  return (
    <>
      <div className="phead">
        <div><h1>Projects</h1><p className="sub">Budget vs actual, material, labour, milestones, billing and real profit per project</p></div>
        {lvl('projects') >= 3 && <button className="primary" onClick={() => setForm(true)}>New project</button>}
      </div>
      <div className="kpis">
        <Kpi label="Live projects" value={live.length} sub={money(live.reduce((a, p) => a + Number(p.value), 0)) + ' contract value'} />
        <Kpi label="Cost so far" value={money(S('cost'))} sub="material + labour + expenses" />
        <Kpi label="Billed / received" value={money(S('invoiced'))} sub={money(S('received')) + ' received'} />
        <Kpi label="Guarantees expiring" value={gExp.length} sub="within 30 days" tone={gExp.length ? 'warn' : ''} onClick={() => setTab('Bank guarantees')} />
      </div>
      <Tabs list={['Projects', 'Bank guarantees']} on={tab} set={setTab} />
      {tab === 'Projects' ? <>
        <div className="filters"><select value={st} onChange={(e) => setSt(e.target.value)}><option value="live">Live (planning, active, on hold)</option>{Object.entries(PRJST).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}<option value="">All</option></select></div>
        <div className="tablewrap"><table className="tbl">
          <thead><tr><th>Project</th><th>Client</th><th>PM</th><th className="num">Value</th><th>Progress</th><th className="num">Cost</th><th className="num">Profit (expected)</th><th>Status</th></tr></thead>
          <tbody>{rows.map((p) => { const s = p.summary || {}; return (
            <tr key={p.id} onClick={() => nav('/projects/' + p.id)}>
              <td><b className="mono">{p.code}</b><div className="small">{p.name}</div></td><td>{p.company?.name || '—'}</td><td className="small">{p.pm?.full_name || '—'}</td>
              <td className="num mono">{money(p.value)}</td><td style={{ minWidth: 120 }}><Bar v={s.progress || 0} /><span className="small muted">{s.progress || 0}% · end {fmtDate(p.end_date)}</span></td>
              <td className="num mono">{money(s.cost)}{s.budget > 0 && <div className={'small ' + (s.cost > s.budget ? 'bad' : 'muted')}>{pct(s.cost, s.budget)}% of budget</div>}</td>
              <td className={'num mono' + (s.profit_expected < 0 ? ' bad' : '')}>{money(s.profit_expected)}<div className="small muted">{pct(s.profit_expected, p.value)}%</div></td>
              <td><Chip map={PRJST} s={p.status} /></td>
            </tr>) })}
            {rows.length === 0 && <tr><td colSpan="8" className="muted pad">No projects</td></tr>}</tbody>
        </table></div>
      </> : <Guarantees rows={G || []} projects={data} />}
      {form && <ProjectForm p={{}} onClose={() => setForm(false)} onSaved={(id) => { setForm(false); refresh(); nav('/projects/' + id) }} />}
    </>
  )
}

function Guarantees({ rows, projects }) {
  const { lvl, refresh } = useApp()
  const [edit, setEdit] = useState(null)
  const [msg, setMsg] = useState('')
  const can = lvl('accounts') >= 2 || lvl('projects') >= 3 || lvl('crm') >= 3
  const t = today()
  return (
    <>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      {can && <div className="filters"><span className="grow" /><button className="secondary" onClick={() => setEdit({})}>Add guarantee</button></div>}
      <div className="tablewrap"><table className="tbl">
        <thead><tr><th>Type</th><th>For</th><th>Bank / no.</th><th className="num">Amount</th><th>Expiry</th><th>Status</th></tr></thead>
        <tbody>{rows.map((g) => { const days = g.expiry_date ? Math.round((new Date(g.expiry_date) - new Date(t)) / 86400000) : null; return (
          <tr key={g.id} onClick={() => can && setEdit(g)} style={{ cursor: can ? 'pointer' : 'default' }} className={g.status !== 'active' ? 'off' : ''}>
            <td>{GKIND[g.kind]}</td><td>{g.project ? <><b className="mono">{g.project.code}</b> <span className="small">{g.project.name}</span></> : g.tender_ref}<div className="small muted">{g.party}</div></td>
            <td>{g.bank}<div className="small muted mono">{g.instrument_no}</div></td><td className="num mono">{money(g.amount)}</td>
            <td className={'nowrap' + (g.status === 'active' && days !== null && days <= 15 ? ' bad' : '')}>{fmtDate(g.expiry_date)}{g.status === 'active' && days !== null && <div className="small">{days < 0 ? `${-days} days ago` : `${days} days left`}</div>}</td>
            <td>{{ active: <span className="chip blue">Active</span>, returned: <span className="chip green">Returned</span>, encashed: <span className="chip red">Encashed</span>, cancelled: <span className="chip gray">Cancelled</span> }[g.status]}</td>
          </tr>) })}{rows.length === 0 && <tr><td colSpan="6" className="muted pad">No guarantees</td></tr>}</tbody>
      </table></div>
      {edit && <GForm g={edit} projects={projects} onClose={() => setEdit(null)} onSave={async (p) => { try { await api.saveGuarantee(p); setEdit(null); setMsg('Guarantee saved.'); refresh() } catch (e) { setMsg('Error: ' + e.message) } }} />}
    </>
  )
}

function GForm({ g, projects, onClose, onSave }) {
  const [f, set] = useForm({ kind: 'performance', project_id: '', tender_ref: '', party: '', bank: '', instrument_no: '', amount: '', issue_date: today(), expiry_date: '', status: 'active', notes: '', ...Object.fromEntries(Object.entries(g).filter(([k]) => k !== 'project').map(([k, v]) => [k, v ?? ''])) })
  return (
    <Modal title={g.id ? 'Guarantee ' + (g.instrument_no || '') : 'Add bank guarantee / bid security'} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onSave({ ...f, id: g.id }) }}>
        <div className="grid3">
          <label>Type<select value={f.kind} onChange={set('kind')}>{Object.entries(GKIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Project<select value={f.project_id} onChange={set('project_id')}><option value="">None (tender)</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}</select></label>
          {!f.project_id && <label>Tender reference<input value={f.tender_ref} onChange={set('tender_ref')} /></label>}
          <label>In favour of<input value={f.party} onChange={set('party')} /></label><label>Bank<input value={f.bank} onChange={set('bank')} /></label>
          <label>Instrument no. (PG / CDR / PO)<input value={f.instrument_no} onChange={set('instrument_no')} /></label><label>Amount<input type="number" step="any" value={f.amount} onChange={set('amount')} required /></label>
          <label>Issue date<input type="date" value={f.issue_date} onChange={set('issue_date')} /></label><label>Expiry date<input type="date" value={f.expiry_date} onChange={set('expiry_date')} /></label>
          {g.id && <label>Status<select value={f.status} onChange={set('status')}><option value="active">Active</option><option value="returned">Returned to us</option><option value="encashed">Encashed by client</option><option value="cancelled">Cancelled</option></select></label>}
          <label>Notes<input value={f.notes} onChange={set('notes')} /></label>
        </div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save</button></div>
      </form>
    </Modal>
  )
}

function ProjectForm({ p, onClose, onSaved }) {
  const { lk, lvl } = useApp()
  const { data: comps } = useLoad(() => api.listCompanies())
  const [f, set] = useForm({ code: '', name: '', company_id: '', value: '', start_date: today(), end_date: '', pm_id: '', site_address: '', store_id: '', retention_percent: 0, warranty_months: 12, budget_material: 0, budget_labour: 0, budget_expense: 0, notes: '',
    ...Object.fromEntries(Object.entries(p).filter(([k]) => !['bom', 'milestones', 'costs', 'diary', 'guarantees', 'summary', 'material', 'invoices', 'claims', 'company', 'pm'].includes(k)).map(([k, v]) => [k, v ?? ''])) })
  const [err, setErr] = useState('')
  const save = async (e) => { e.preventDefault(); setErr(''); try { onSaved(await api.saveProject({ ...f, id: p.id })) } catch (x) { setErr(x.message) } }
  return (
    <Modal title={p.id ? 'Edit ' + p.code : 'New project'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          <label>Project code<input value={f.code} onChange={set('code')} required placeholder="e.g. AIIAP BHS" /></label>
          <label className="wide2">Project name<input value={f.name} onChange={set('name')} required /></label>
          <label>Client<select value={f.company_id || ''} onChange={set('company_id')}><option value="">Choose</option>{(comps || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Contract value (excl. tax)<input type="number" step="any" value={f.value} onChange={set('value')} /></label>
          <label>Project manager<select value={f.pm_id || ''} onChange={set('pm_id')} disabled={lvl('projects') < 3}><option value="">Choose</option>{lk.users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></label>
          <label>Start<input type="date" value={f.start_date} onChange={set('start_date')} /></label><label>Finish (planned)<input type="date" value={f.end_date} onChange={set('end_date')} /></label>
          <label>Site store<select value={f.store_id || ''} onChange={set('store_id')}><option value="">None</option>{lk.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="wide2">Site address<input value={f.site_address} onChange={set('site_address')} /></label>
          <label>Retention %<input type="number" step="any" value={f.retention_percent} onChange={set('retention_percent')} /></label>
          <label>Warranty (months)<input type="number" value={f.warranty_months} onChange={set('warranty_months')} /></label>
          <label>Budget: material<input type="number" step="any" value={f.budget_material} onChange={set('budget_material')} /></label>
          <label>Budget: labour<input type="number" step="any" value={f.budget_labour} onChange={set('budget_labour')} /></label>
          <label>Budget: expenses<input type="number" step="any" value={f.budget_expense} onChange={set('budget_expense')} /></label>
          <label className="wide2">Notes<input value={f.notes} onChange={set('notes')} /></label>
        </div>
        <p className="small muted">Store issues and expense claims typed with this project code are counted as project cost automatically.</p>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save project</button></div>
      </form>
    </Modal>
  )
}

export function ProjectDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const { lvl, refresh } = useApp()
  const { data: p, err } = useLoad(() => api.getProject(id), [id])
  const [tab, setTab] = useState('Budget vs actual')
  const [modal, setModal] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!p) return <Loading />
  const s = p.summary || {}, ed = p.can_edit
  const run = async (fn, ok) => { setMsg(''); try { const r = await fn(); setMsg(ok); setModal(null); refresh(); return r } catch (e) { setMsg('Error: ' + e.message) } }
  const act = (a, ok, extra) => run(() => api.projectAction(p.id, a, extra), ok)
  const bomIssued = (b) => (p.material || []).filter((m) => m.item_id && m.item_id === b.item_id).reduce((a, m) => a + (m.type === 'out' ? Number(m.qty) : -Number(m.qty)), 0)
  const canBill = lvl('accounts') >= 2 || lvl('sales') >= 2
  return (
    <>
      <div className="crumb"><Link to="/projects">Projects</Link> / {p.code}</div>
      <div className="phead">
        <div><h1>{p.code} <Chip map={PRJST} s={p.status} /></h1><p className="sub">{p.name} · {p.company?.name || 'no client'} · PM {p.pm?.full_name || '—'}</p></div>
        <div className="row">
          {ed && p.status === 'planning' && <button className="primary" onClick={() => act('start', 'Project started.')}>Start project</button>}
          {ed && p.status === 'active' && <button className="primary" onClick={async () => { const d = await ask('Handover date (YYYY-MM-DD). Warranty starts from this date.', { placeholder: today() }); if (d !== null) act('complete', 'Project handed over. Warranty started.', { handover_date: d || today() }) }}>Hand over (complete)</button>}
          {ed && p.status === 'active' && <button className="secondary" onClick={() => act('hold', 'Project on hold.')}>Hold</button>}
          {ed && p.status === 'on_hold' && <button className="primary" onClick={() => act('resume', 'Project resumed.')}>Resume</button>}
          {ed && !['closed', 'cancelled'].includes(p.status) && <button className="secondary" onClick={() => setModal('edit')}>Edit</button>}
          {lvl('projects') >= 3 && p.status === 'completed' && <button className="secondary" onClick={() => act('close', 'Project closed.')}>Close project</button>}
          {lvl('projects') >= 3 && ['planning', 'on_hold'].includes(p.status) && <button className="ghost danger" onClick={async () => { const n = await ask('Reason for cancelling the project'); if (n?.trim()) act('cancel', 'Project cancelled.', { note: n }) }}>Cancel</button>}
        </div>
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <div className="kpis">
        <Kpi label="Progress" value={(s.progress || 0) + '%'} sub={'planned finish ' + fmtDate(p.end_date)} />
        <Kpi label="Cost so far" value={money(s.cost)} sub={s.budget ? pct(s.cost, s.budget) + '% of budget ' + money(s.budget) : 'no budget set'} tone={s.budget && s.cost > s.budget ? 'bad' : ''} />
        <Kpi label="Billed / received" value={money(s.invoiced)} sub={money(s.received) + ' received · retention ' + money(s.retention)} />
        <Kpi label="Expected profit" value={money(s.profit_expected)} sub={pct(s.profit_expected, p.value) + '% of ' + money(p.value)} tone={s.profit_expected < 0 ? 'bad' : 'good'} />
      </div>
      <div className="card"><Bar v={s.progress || 0} /><Facts rows={[['Start', fmtDate(p.start_date)], ['Finish (planned)', fmtDate(p.end_date)], ['Site', p.site_address], ['Retention', Number(p.retention_percent) + '%'],
        ['Handover', fmtDate(p.handover_date)], ['Warranty', p.handover_date ? `${p.warranty_months} months, till ${fmtDate(s.warranty_end)}` : `${p.warranty_months} months after handover`]]} />
        {p.notes && <p className="small muted" style={{ whiteSpace: 'pre-line', marginBottom: 0 }}>{p.notes}</p>}</div>
      <Tabs list={['Budget vs actual', 'Milestones', 'BOM / material', 'Labour & costs', 'Site diary', 'Invoices & guarantees']} on={tab} set={setTab} />
      {tab === 'Budget vs actual' && <div className="card scrollx" style={{ maxWidth: 820 }}><table className="tbl stmt">
        <thead><tr><th>Head</th><th className="num">Budget</th><th className="num">Actual</th><th className="num">Used</th></tr></thead>
        <tbody>
          {[['Material (store issues less returns)', p.budget_material, s.material], ['Labour (costing)', p.budget_labour, s.labour], ['Expenses (claims, bills, subcontract, transport)', p.budget_expense, Number(s.expenses) + Number(s.other)]].map(([l, b, a]) =>
            <tr key={l}><td>{l}</td><td className="num mono">{money(b)}</td><td className="num mono">{money(a)}</td><td style={{ width: 160 }}><Bar v={pct(a, b)} tone={a > b && b > 0 ? 'bad' : ''} /><span className={'small ' + (a > b && b > 0 ? 'bad' : 'muted')}>{b ? pct(a, b) + '%' : '—'}</span></td></tr>)}
          <tr className="tot"><td>Total cost</td><td className="num mono">{money(s.budget)}</td><td className="num mono">{money(s.cost)}</td><td /></tr>
          <tr><td>Contract value</td><td /><td className="num mono">{money(p.value)}</td><td /></tr>
          <tr><td>Billed so far (excl. tax)</td><td /><td className="num mono">{money(s.invoiced)}</td><td /></tr>
          <tr className="grand"><td>Profit now (billed − cost)</td><td /><td className="num mono">{money(s.profit_now)}</td><td /></tr>
          <tr><td>Expected profit (value − cost)</td><td /><td className="num mono">{money(s.profit_expected)}</td><td /></tr>
        </tbody></table></div>}
      {tab === 'Milestones' && <div className="card scrollx">
        <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Milestones and billing</h2>{ed && <button className="secondary small" onClick={() => setModal('ms')}>Edit milestones</button>}</div>
        <table className="tbl"><thead><tr><th>#</th><th>Milestone</th><th className="num">Weight</th><th>Due</th><th className="num">Bill amount</th><th>Done</th><th>Invoice</th></tr></thead>
          <tbody>{p.milestones.map((m, k) => <tr key={m.id}><td>{k + 1}</td><td>{m.name}</td><td className="num">{Number(m.weight)}%</td><td className={'nowrap' + (!m.done_at && m.due_date && m.due_date < today() ? ' bad' : '')}>{fmtDate(m.due_date)}</td><td className="num mono">{money(m.amount)}</td>
            <td>{m.done_at ? <span className="chip green">Done {fmtDate(m.done_at)}</span> : ed && p.status === 'active' ? <button className="secondary small" onClick={() => run(() => api.milestoneDone(m.id, true), 'Milestone marked done.')}>Mark done</button> : '—'}
              {m.done_at && !m.invoice && ed && <button className="ghost small" onClick={() => run(() => api.milestoneDone(m.id, false), 'Milestone reopened.')}>Undo</button>}</td>
            <td>{m.invoice ? <Link to={'/invoices/' + m.invoice.id} className="mono">{m.invoice.inv_no}</Link> : m.done_at && m.amount > 0 && canBill ? <button className="primary small" onClick={async () => { const iid = await run(() => api.billMilestone(m.id), 'Invoice made for the milestone.'); if (iid) nav('/invoices/' + iid) }}>Make invoice</button> : '—'}</td></tr>)}
            {p.milestones.length === 0 && <tr><td colSpan="7" className="muted pad">No milestones yet. Milestones give the progress % and the billing plan.</td></tr>}</tbody>
          <tfoot><tr><td colSpan="2">Total</td><td className="num">{p.milestones.reduce((a, m) => a + Number(m.weight), 0)}%</td><td /><td className="num mono">{money(p.milestones.reduce((a, m) => a + Number(m.amount), 0))}</td><td colSpan="2" /></tr></tfoot></table></div>}
      {tab === 'BOM / material' && <>
        <div className="card scrollx">
          <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Planned material (BOM)</h2>{ed && <button className="secondary small" onClick={() => setModal('bom')}>Edit BOM</button>}</div>
          <table className="tbl"><thead><tr><th>Item</th><th className="num">Planned</th><th className="num">Budget rate</th><th className="num">Budget</th><th className="num">Issued</th><th>Balance</th></tr></thead>
            <tbody>{p.bom.map((b) => { const iss = b.item_id ? bomIssued(b) : null; return <tr key={b.id}><td>{b.description}{b.item && <span className="muted small"> · {b.item.item_code}</span>}</td><td className="num mono">{Number(b.qty)} {b.unit}</td>
              <td className="num mono">{money(b.rate)}</td><td className="num mono">{money(b.qty * b.rate)}</td><td className="num mono">{iss === null ? '—' : iss}</td>
              <td className={iss !== null && iss > b.qty ? 'bad' : ''}>{iss === null ? 'not a stock item' : iss > b.qty ? `${iss - b.qty} over plan` : `${b.qty - iss} to issue`}</td></tr> })}
              {p.bom.length === 0 && <tr><td colSpan="6" className="muted pad">No BOM yet</td></tr>}</tbody></table>
        </div>
        <div className="card scrollx"><h2>Material issued from store (code "{p.code}")</h2><table className="tbl"><thead><tr><th>Date</th><th>Movement</th><th>Item</th><th className="num">Qty</th><th className="num">Value</th></tr></thead>
          <tbody>{(p.material || []).map((m, k) => <tr key={k}><td>{fmtDate(m.move_date)}</td><td className="mono small">{m.move_no}{m.type === 'in' && <span className="chip green" style={{ marginLeft: 6 }}>Returned</span>}</td><td>{m.item}</td>
            <td className="num mono">{m.type === 'in' ? '-' : ''}{Number(m.qty)} {m.unit}</td><td className="num mono">{money(m.value)}</td></tr>)}
            {!p.material?.length && <tr><td colSpan="5" className="muted pad">Nothing issued yet. In Store, issue with project "{p.code}".</td></tr>}</tbody></table></div>
      </>}
      {tab === 'Labour & costs' && <>
        <div className="card scrollx">
          <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Labour and other costing</h2>{ed && !['closed', 'cancelled'].includes(p.status) && <button className="secondary small" onClick={() => setModal('cost')}>Add cost</button>}</div>
          <table className="tbl"><thead><tr><th>Date</th><th>Type</th><th>Details</th><th className="num">Hours × rate</th><th className="num">Amount</th><th /></tr></thead>
            <tbody>{p.costs.map((c) => <tr key={c.id} className={c.status === 'cancelled' ? 'off' : ''}><td className="nowrap">{fmtDate(c.cost_date)}</td><td>{c.kind}</td><td>{c.description}<div className="small muted">{c.author?.full_name}</div></td>
              <td className="num mono small">{c.hours ? `${Number(c.hours)} × ${Number(c.rate)}` : ''}</td><td className="num mono">{money(c.amount)}</td>
              <td>{c.status === 'posted' && ed && <button className="ghost small" onClick={async () => { const n = await ask('Reason for cancelling'); if (n?.trim()) run(() => api.cancelProjectCost(c.id, n), 'Cost cancelled.') }}>Cancel</button>}</td></tr>)}
              {p.costs.length === 0 && <tr><td colSpan="6" className="muted pad">No costing entries</td></tr>}</tbody></table>
          <p className="small muted">Labour entries are costing only (salaries are paid by payroll). Real money spent comes from expense claims and supplier bills below.</p>
        </div>
        <div className="card scrollx"><h2>Expense claims with this project</h2><table className="tbl"><tbody>{(p.claims || []).map((c) => <tr key={c.id}><td className="mono small">{c.claim_no}</td><td>{fmtDate(c.claim_date)}</td><td>{c.category} · {c.description}<div className="small muted">{c.who?.full_name}</div></td><td className="num mono">{money(c.amount)}</td><td>{c.status === 'paid' ? <span className="chip green">Paid</span> : <span className="chip amber">{c.status}</span>}</td></tr>)}
          {!p.claims?.length && <tr><td className="muted">None</td></tr>}</tbody></table></div>
      </>}
      {tab === 'Site diary' && <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Site diary</h2>{(ed || lvl('projects') >= 2) && <button className="secondary small" onClick={() => setModal('diary')}>Write today</button>}</div>
        {p.diary.map((d) => <div key={d.id} className="diary"><div className="row"><b>{fmtDate(d.entry_date)}</b><span className="small muted">{[d.weather, d.manpower && d.manpower + ' people', d.author?.full_name].filter(Boolean).join(' · ')}</span></div>
          <p>{d.work_done}</p>{d.issues && <p className="bad small">Issue: {d.issues}</p>}</div>)}
        {p.diary.length === 0 && <p className="muted">No entries yet</p>}
      </div>}
      {tab === 'Invoices & guarantees' && <div className="cols2">
        <div className="card scrollx"><h2>Invoices</h2><table className="tbl"><tbody>{p.invoices.map((i) => <tr key={i.id} onClick={() => nav('/invoices/' + i.id)} style={{ cursor: 'pointer' }}><td className="mono">{i.inv_no}</td><td>{fmtDate(i.inv_date)}</td><td className="num mono">{money(i.total)}</td><td><Chip map={INVST} s={i.status} /></td></tr>)}
          {p.invoices.length === 0 && <tr><td className="muted">No invoices yet</td></tr>}</tbody></table></div>
        <div className="card scrollx"><h2>Bank guarantees</h2><table className="tbl"><tbody>{p.guarantees.map((g) => <tr key={g.id}><td>{GKIND[g.kind]}<div className="small muted">{g.bank} {g.instrument_no}</div></td><td className="num mono">{money(g.amount)}</td><td className="nowrap">exp. {fmtDate(g.expiry_date)}</td><td>{g.status}</td></tr>)}
          {p.guarantees.length === 0 && <tr><td className="muted">None (add in Projects › Bank guarantees)</td></tr>}</tbody></table></div>
      </div>}

      {modal === 'edit' && <ProjectForm p={p} onClose={() => setModal(null)} onSaved={() => { setModal(null); setMsg('Saved.'); refresh() }} />}
      {modal === 'ms' && <MsForm p={p} onClose={() => setModal(null)} onSave={(lines) => run(() => api.saveMilestones(p.id, lines), 'Milestones saved.')} />}
      {modal === 'bom' && <BomForm p={p} onClose={() => setModal(null)} onSave={(lines) => run(() => api.saveProjectBom(p.id, lines), 'BOM saved. Material budget updated.')} />}
      {modal === 'cost' && <CostForm onClose={() => setModal(null)} onSave={(c) => run(() => api.addProjectCost({ ...c, project_id: p.id }), 'Cost added.')} />}
      {modal === 'diary' && <DiaryForm onClose={() => setModal(null)} onSave={(d) => run(() => api.addDiary({ ...d, project_id: p.id }), 'Diary saved.')} />}
    </>
  )
}

function MsForm({ p, onClose, onSave }) {
  const [rows, setRows] = useState(p.milestones.length ? p.milestones.map((m) => ({ id: m.id, name: m.name, weight: m.weight, amount: m.amount, due_date: m.due_date || '', locked: !!m.invoice })) : [{ name: '', weight: '', amount: '', due_date: '' }])
  const ch = (i, k, v) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const w = rows.reduce((a, r) => a + (Number(r.weight) || 0), 0), amt = rows.reduce((a, r) => a + (Number(r.amount) || 0), 0)
  return (
    <Modal title={'Milestones · ' + p.code} onClose={onClose} wide>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onSave(rows) }}>
        <div className="lines-ed"><table className="tbl"><thead><tr><th>Milestone</th><th className="num">Weight %</th><th className="num">Bill amount</th><th>Due</th><th /></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}><td><input value={r.name} onChange={(e) => ch(i, 'name', e.target.value)} /></td><td><input type="number" step="any" value={r.weight} onChange={(e) => ch(i, 'weight', e.target.value)} style={{ width: 80 }} /></td>
            <td><input type="number" step="any" value={r.amount} disabled={r.locked} onChange={(e) => ch(i, 'amount', e.target.value)} style={{ width: 130 }} /></td><td><input type="date" value={r.due_date} onChange={(e) => ch(i, 'due_date', e.target.value)} /></td>
            <td><button type="button" className="ghost small" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button></td></tr>)}</tbody></table>
          <button type="button" className="secondary small" onClick={() => setRows([...rows, { name: '', weight: '', amount: '', due_date: '' }])}>Add milestone</button></div>
        <p className={'small ' + (w > 100 ? 'bad' : 'muted')}>Weights {w}% (should be 100%) · billing {rs(amt)} of contract {rs(p.value)}</p>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save milestones</button></div>
      </form>
    </Modal>
  )
}

function BomForm({ p, onClose, onSave }) {
  const { data: stock } = useLoad(() => api.listStock())
  const [lines, setLines] = useState(p.bom.length ? p.bom.map((b) => ({ item_id: b.item_id || '', description: b.description, unit: b.unit, qty: b.qty, rate: b.rate })) : [{ item_id: '', qty: 1, rate: '' }])
  if (!stock) return <Modal title="BOM" onClose={onClose}><Loading /></Modal>
  return (
    <Modal title={'BOM (planned material) · ' + p.code} onClose={onClose} wide>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onSave(lines) }}>
        <ItemLines items={stock.items.map((i) => ({ ...i, sale_rate: i.purchase_rate || '' }))} lines={lines} setLines={setLines} allowText rateLabel="Budget rate" />
        <p className="small">Material budget {rs(lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0))}. Empty rate = average cost of the item.</p>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save BOM</button></div>
      </form>
    </Modal>
  )
}

function CostForm({ onClose, onSave }) {
  const [f, set] = useForm({ kind: 'labour', description: '', hours: '', rate: '', amount: '', cost_date: today() })
  return (
    <Modal title="Add project cost" onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onSave(f) }}>
        <div className="grid3">
          <label>Type<select value={f.kind} onChange={set('kind')}><option value="labour">Labour</option><option value="subcontract">Subcontract</option><option value="transport">Transport</option><option value="other">Other</option></select></label>
          <label className="wide2">Details<input value={f.description} onChange={set('description')} required placeholder="e.g. 4 fitters x 8 hours" /></label>
          {f.kind === 'labour' && <><label>Hours<input type="number" step="any" value={f.hours} onChange={set('hours')} /></label><label>Rate per hour<input type="number" step="any" value={f.rate} onChange={set('rate')} /></label></>}
          <label>Amount{f.kind === 'labour' && ' (or hours × rate)'}<input type="number" step="any" value={f.amount} onChange={set('amount')} /></label>
          <label>Date<input type="date" value={f.cost_date} onChange={set('cost_date')} max={today()} /></label>
        </div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Add</button></div>
      </form>
    </Modal>
  )
}

function DiaryForm({ onClose, onSave }) {
  const [f, set] = useForm({ entry_date: today(), weather: '', manpower: '', work_done: '', issues: '' })
  return (
    <Modal title="Site diary" onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onSave(f) }}>
        <div className="grid3"><label>Date<input type="date" value={f.entry_date} onChange={set('entry_date')} max={today()} /></label><label>Weather<input value={f.weather} onChange={set('weather')} /></label><label>People on site<input type="number" value={f.manpower} onChange={set('manpower')} /></label></div>
        <label>Work done<textarea rows="3" value={f.work_done} onChange={set('work_done')} required /></label>
        <label>Issues / material needed<input value={f.issues} onChange={set('issues')} /></label>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save</button></div>
      </form>
    </Modal>
  )
}
