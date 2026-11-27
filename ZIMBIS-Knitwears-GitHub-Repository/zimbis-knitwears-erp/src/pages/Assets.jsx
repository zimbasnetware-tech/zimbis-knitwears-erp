import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import { Chip, Kpi, Facts, useForm, downloadCsv } from '../components/kit'
import { money, fmtDate, fmtDT, today } from '../lib/util'

const AST = { in_use: ['In use', 'blue'], in_store: ['In store', 'green'], repair: ['In repair', 'amber'], disposed: ['Disposed', 'gray'], lost: ['Lost', 'red'] }
const CAT = { tool: 'Tool', machine: 'Machine', laptop: 'Laptop / computer', mobile: 'Mobile phone', vehicle: 'Vehicle', furniture: 'Furniture', equipment: 'Equipment', other: 'Other' }
const dleft = (d) => (d ? Math.round((new Date(d) - new Date(today())) / 86400000) : null)
const Exp = ({ d, warn = 15 }) => { const n = dleft(d); return d ? <span className={n < 0 ? 'bad' : n <= warn ? 'warnc' : ''}>{fmtDate(d)}{n !== null && n <= warn && <span className="small"> ({n < 0 ? 'expired' : n + ' days'})</span>}</span> : '—' }

export default function Assets() {
  const { lvl, refresh } = useApp()
  const { data, err } = useLoad(() => api.listAssets())
  const [cat, setCat] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(null)
  const [form, setForm] = useState(null)
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const live = data.filter((a) => a.status !== 'disposed')
  const exp = live.filter((a) => [a.insurance_expiry, a.token_tax_expiry, a.fitness_expiry].some((d) => d && dleft(d) <= 15))
  const ql = q.toLowerCase()
  const rows = data.filter((a) => (!cat || a.category === cat) && (!ql || [a.asset_code, a.name, a.serial_no, a.reg_no, a.holder?.full_name, a.location].some((x) => x && x.toLowerCase().includes(ql))))
  const cur = open && data.find((a) => a.id === open)
  return (
    <>
      <div className="phead">
        <div><h1>Assets and vehicles</h1><p className="sub">Tools, machines, laptops and vehicles: who has it, maintenance, papers expiry</p></div>
        {lvl('assets') >= 2 && <button className="primary" onClick={() => setForm({})}>Add asset</button>}
      </div>
      <div className="kpis">
        <Kpi label="Assets" value={live.length} sub={money(live.reduce((a, x) => a + Number(x.cost || 0), 0)) + ' at cost'} />
        <Kpi label="With staff / sites" value={live.filter((a) => a.status === 'in_use').length} sub={live.filter((a) => a.status === 'in_store').length + ' in store'} />
        <Kpi label="In repair" value={live.filter((a) => a.status === 'repair').length} tone={live.some((a) => a.status === 'repair') ? 'warn' : ''} />
        <Kpi label="Papers due (15 days)" value={exp.length} sub="insurance, token tax, fitness" tone={exp.length ? 'bad' : ''} />
      </div>
      <div className="filters">
        <input className="search" placeholder="Search code, name, serial, registration, holder" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All types</option>{Object.entries(CAT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button className="ghost small" onClick={() => downloadCsv('assets', rows.map((a) => ({ code: a.asset_code, name: a.name, type: CAT[a.category], serial: a.serial_no, reg_no: a.reg_no, holder: a.holder?.full_name || a.site?.name || '', location: a.location, status: a.status, cost: a.cost, insurance: a.insurance_expiry, token_tax: a.token_tax_expiry })))}>Download CSV</button>
      </div>
      <div className="tablewrap"><table className="tbl">
        <thead><tr><th>Code</th><th>Asset</th><th>With</th><th>Insurance</th><th>Token tax</th><th className="num">Cost</th><th>Status</th></tr></thead>
        <tbody>{rows.map((a) => <tr key={a.id} onClick={() => setOpen(a.id)} className={a.status === 'disposed' ? 'off' : ''}>
          <td className="mono">{a.asset_code}</td><td><b>{a.name}</b><div className="small muted">{CAT[a.category]}{a.reg_no ? ' · ' + a.reg_no : a.serial_no ? ' · ' + a.serial_no : ''}</div></td>
          <td>{a.holder?.full_name || a.site?.name || <span className="muted">{a.location || '—'}</span>}</td>
          <td className="nowrap small"><Exp d={a.insurance_expiry} /></td><td className="nowrap small"><Exp d={a.token_tax_expiry} /></td>
          <td className="num mono">{a.cost ? money(a.cost) : '—'}</td><td><Chip map={AST} s={a.status} /></td></tr>)}
          {rows.length === 0 && <tr><td colSpan="7" className="muted pad">No assets</td></tr>}</tbody>
      </table></div>
      {cur && <AssetView a={cur} onClose={() => setOpen(null)} onEdit={() => { setForm(cur); setOpen(null) }} />}
      {form && <AssetForm a={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); refresh() }} />}
    </>
  )
}

function AssetView({ a, onClose, onEdit }) {
  const { lvl, refresh } = useApp()
  const { data: log } = useLoad(() => api.assetLog(a.id), [a.id])
  const { data: emps } = useLoad(() => api.employeeNames())
  const { data: sites } = useLoad(() => api.siteNames())
  const { data: DS } = useLoad(() => api.employeeDocStatus())
  const [mode, setMode] = useState(null)
  const [f, set, setF] = useForm({})
  const [msg, setMsg] = useState('')
  const can = lvl('assets') >= 2 && a.status !== 'disposed'
  const run = async (action, p, ok) => { setMsg(''); try { await api.assetAction(a.id, action, p); setMsg(ok); setMode(null); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  return (
    <Modal title={a.asset_code + ' · ' + a.name} onClose={onClose} wide>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <p><Chip map={AST} s={a.status} /></p>
      <Facts rows={[['Type', CAT[a.category]], ['Make / model', a.make_model], ['Serial', a.serial_no], ['Registration', a.reg_no], ['With', a.holder?.full_name || a.site?.name], ['Location', a.location],
        ['Purchased', fmtDate(a.purchase_date)], ['Cost', a.cost ? money(a.cost) : null], ['Supplier', a.supplier], ['Condition', a.condition],
        a.insurance_expiry && ['Insurance', <Exp d={a.insurance_expiry} key="i" />], a.token_tax_expiry && ['Token tax', <Exp d={a.token_tax_expiry} key="t" />], a.fitness_expiry && ['Fitness', <Exp d={a.fitness_expiry} key="f" />], a.warranty_expiry && ['Warranty', <Exp d={a.warranty_expiry} warn={30} key="w" />]]} />
      {a.notes && <p className="small muted">{a.notes}</p>}
      {can && <div className="actions" style={{ flexWrap: 'wrap' }}>
        <button className="secondary" onClick={onEdit}>Edit</button>
        <button className="primary" onClick={() => { setF({ employee_id: '', site_id: '', location: '', note: '' }); setMode('assign') }}>{a.status === 'in_use' ? 'Hand to someone else' : 'Hand over'}</button>
        {a.status === 'in_use' && <button className="secondary" onClick={() => { setF({ condition: a.condition || '', note: '' }); setMode('return') }}>Returned</button>}
        <button className="secondary" onClick={() => { setF({ note: '', cost: '', in_repair: false }); setMode('maintenance') }}>Maintenance</button>
        {a.status === 'repair' && <button className="ghost" onClick={() => run('status', { status: 'in_store', note: 'Back from repair' }, 'Back in store.')}>Back from repair</button>}
        {lvl('assets') >= 3 && <button className="ghost danger" onClick={async () => { const n = await ask('Reason for disposal (sold, scrapped, lost …)'); if (n?.trim()) run('dispose', { note: n }, 'Asset disposed.') }}>Dispose</button>}
      </div>}
      {mode && <form className="form card" onSubmit={(e) => { e.preventDefault(); run(mode, f, { assign: 'Handed over.', return: 'Returned to store.', maintenance: 'Maintenance recorded.' }[mode]) }}>
        {mode === 'assign' && <div className="grid3">
          <label>Employee<select value={f.employee_id} onChange={set('employee_id')}><option value="">—</option>{(emps || []).map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.emp_code})</option>)}</select></label>
          <label>or site<select value={f.site_id} onChange={set('site_id')}><option value="">—</option>{(sites || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Location<input value={f.location} onChange={set('location')} /></label><label className="wide2">Note<input value={f.note} onChange={set('note')} /></label>
          {f.employee_id && (() => { const d = (DS || []).find((x) => x.employee_id === f.employee_id); if (!d) return null
            return <p className={'wide ' + (d.missing.length || d.expired.length ? 'bad small' : 'good small')}>{d.missing.length || d.expired.length ? `Before handing over: ${[...d.missing, ...d.expired.map((x) => x + ' (expired)')].join(', ')} not on file for this employee. Add them in HR > Employees > Documents.` : 'Employee documents (CNIC, police verification …) are complete.'}</p> })()}</div>}
        {mode === 'return' && <div className="grid3"><label>Condition<input value={f.condition} onChange={set('condition')} /></label><label className="wide2">Note<input value={f.note} onChange={set('note')} /></label></div>}
        {mode === 'maintenance' && <div className="grid3"><label className="wide2">Work done<input value={f.note} onChange={set('note')} required /></label><label>Cost (Rs)<input type="number" value={f.cost} onChange={set('cost')} /></label>
          <label className="chk"><input type="checkbox" checked={!!f.in_repair} onChange={(e) => setF({ ...f, in_repair: e.target.checked })} /> Still in repair</label></div>}
        <div className="actions"><button type="button" className="ghost" onClick={() => setMode(null)}>Cancel</button><button className="primary">Save</button></div>
      </form>}
      <h2 style={{ marginTop: 16 }}>History</h2>
      <table className="tbl"><tbody>{(log || []).map((l) => <tr key={l.id}><td className="nowrap small">{fmtDT(l.at)}</td><td><b>{l.action}</b> {l.note}{l.cost ? ' · ' + money(l.cost) : ''}</td><td className="small muted">{l.who?.full_name}</td></tr>)}
        {!log?.length && <tr><td className="muted">No history</td></tr>}</tbody></table>
    </Modal>
  )
}

function AssetForm({ a, onClose, onSaved }) {
  const [f, set] = useForm({ name: '', category: 'tool', make_model: '', serial_no: '', purchase_date: '', cost: '', supplier: '', location: '', condition: '', reg_no: '', insurance_expiry: '', token_tax_expiry: '', fitness_expiry: '', warranty_expiry: '', notes: '',
    ...Object.fromEntries(Object.entries(a).filter(([k]) => !['holder', 'site'].includes(k)).map(([k, v]) => [k, v ?? ''])) })
  const [err, setErr] = useState('')
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.saveAsset({ ...f, id: a.id }); onSaved() } catch (x) { setErr(x.message) } }
  return (
    <Modal title={a.id ? 'Edit ' + a.asset_code : 'Add asset'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          <label className="wide2">Name<input value={f.name} onChange={set('name')} required /></label>
          <label>Type<select value={f.category} onChange={set('category')}>{Object.entries(CAT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Make / model<input value={f.make_model} onChange={set('make_model')} /></label><label>Serial no.<input value={f.serial_no} onChange={set('serial_no')} /></label>
          <label>Purchase date<input type="date" value={f.purchase_date} onChange={set('purchase_date')} /></label><label>Cost (Rs)<input type="number" value={f.cost} onChange={set('cost')} /></label>
          <label>Supplier<input value={f.supplier} onChange={set('supplier')} /></label><label>Location<input value={f.location} onChange={set('location')} /></label><label>Condition<input value={f.condition} onChange={set('condition')} /></label>
          {f.category === 'vehicle' && <><label>Registration no.<input value={f.reg_no} onChange={set('reg_no')} /></label><label>Insurance expiry<input type="date" value={f.insurance_expiry} onChange={set('insurance_expiry')} /></label>
            <label>Token tax paid till<input type="date" value={f.token_tax_expiry} onChange={set('token_tax_expiry')} /></label><label>Fitness expiry<input type="date" value={f.fitness_expiry} onChange={set('fitness_expiry')} /></label></>}
          <label>Warranty till<input type="date" value={f.warranty_expiry} onChange={set('warranty_expiry')} /></label>
          <label className="wide2">Notes<input value={f.notes} onChange={set('notes')} /></label>
        </div>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save asset</button></div>
      </form>
    </Modal>
  )
}
