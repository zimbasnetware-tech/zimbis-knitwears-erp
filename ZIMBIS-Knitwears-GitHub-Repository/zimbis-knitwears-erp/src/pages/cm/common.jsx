// Client Management — shared pieces (forms, chart, helpers)
import { useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../api'
import { useLoad, Modal } from '../../components/ui'
import { rs, today, waLink, fmtDate } from '../../lib/util'

export const CST = { new: ['Pending', 'amber'], in_progress: ['In progress', 'blue'], done: ['Done', 'green'], cancelled: ['Cancelled', 'gray'] }
export const CLST = { active: ['In service', 'green'], paused: ['No service', 'amber'], closed: ['Closed', 'gray'] }
export const KIND = { in: ['Cash in', 'green'], out: ['Expense', 'red'], handover: ['Given to staff', 'blue'], staff_expense: ['Staff spent', 'amber'], staff_return: ['Handed in by staff', 'green'], collection: ['Collected by staff', 'blue'] }
export const PRI = { urgent: ['Urgent', 'red'], high: ['High', 'amber'], normal: ['Normal', 'gray'], low: ['Low', 'gray'] }

export const monthStart = (d = today()) => d.slice(0, 7) + '-01'
export const monthLabel = (d, long) => new Date(d.slice(0, 10) + 'T00:00:00').toLocaleDateString('en-GB', { month: long ? 'long' : 'short', year: 'numeric' })
export const shiftMonth = (m, n) => { const d = new Date(m + 'T00:00:00'); d.setMonth(d.getMonth() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01' }
export const monthEnd = (m) => { const d = new Date(shiftMonth(m, 1) + 'T00:00:00'); d.setDate(0); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }
// warranty of one system: end date and a label
export const wEnd = (s) => { if (!s?.install_date) return null; const d = new Date(s.install_date + 'T00:00:00'); d.setMonth(d.getMonth() + Number(s.warranty_months ?? 12)); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }
export function warranty(s, on = today()) {
  const e = wEnd(s); if (!e) return { ok: false, label: 'No install date', cls: 'gray', end: null }
  const t = new Date(on + 'T00:00:00'); t.setDate(t.getDate() + 30); const soon = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0')
  if (e >= on) return { ok: true, label: 'Warranty till ' + fmtDate(e), cls: e <= soon ? 'amber' : 'green', end: e, soon: e <= soon }
  return { ok: false, label: 'Warranty ended ' + fmtDate(e), cls: 'gray', end: e }
}
export const sysLabel = (s) => s ? s.system_type + (s.install_date ? ' · installed ' + fmtDate(s.install_date) : '') : ''
export const n0 = (v) => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })

export function useCmBase() {
  const { data: settings } = useLoad(() => api.cmSettings())
  const { data: staff } = useLoad(() => api.cmStaff())
  return { settings: settings || {}, staff: staff || [], ready: !!settings && !!staff }
}

// WhatsApp reminder with the template from settings
export function reminderLink(c, settings) {
  const w = waLink(c.mobile); if (!w) return null
  const t = (settings.wa_template || 'Dear {name}, your balance is Rs {amount}.')
    .replace(/\{name\}/g, c.contact_person || 'Sir/Madam').replace(/\{site\}/g, c.name).replace(/\{company\}/g, settings.company_name || 'ASG Systems')
    .replace(/\{amount\}/g, n0(c.dues?.balance)).replace(/\{months\}/g, c.dues?.months_due || 0).replace(/\{ref\}/g, c.pay_ref || c.client_no)
  return w + '?text=' + encodeURIComponent(t)
}

export function downloadCSV(name, rows, cols) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }
  const csv = [cols.map((c) => esc(c[0])).join(','), ...rows.map((r) => cols.map((c) => esc(typeof c[1] === 'function' ? c[1](r) : r[c[1]])).join(','))].join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
  a.download = name + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

// Printable receipt in its own window (works on phone and laptop)
export function printReceipt(p, client, settings) {
  const w = window.open('', '_blank', 'width=480,height=640'); if (!w) return
  const e = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  w.document.write(`<!doctype html><html><head><title>${e(p.receipt_no)}</title><style>
    body{font-family:Inter,Arial,sans-serif;margin:24px;color:#16191f} .b{border-top:4px solid #990000;padding-top:10px}
    h1{font-size:20px;margin:0;color:#990000} .s{color:#6b7280;font-size:12px} table{width:100%;border-collapse:collapse;margin:16px 0;font-size:14px}
    td{padding:7px 0;border-bottom:1px solid #eee} td:last-child{text-align:right;font-weight:600} .amt{font-size:24px;font-weight:700;margin:8px 0}
    .f{margin-top:40px;display:flex;justify-content:space-between;font-size:12px;color:#6b7280} .f span{border-top:1px solid #999;padding-top:4px;min-width:140px;text-align:center}
  </style></head><body><div class="b"><h1>${e(settings.company_name || 'ASG Systems')}</h1><div class="s">Payment receipt</div>
  <div class="amt">Rs ${e(n0(p.amount))}</div>
  <table><tr><td>Receipt no.</td><td>${e(p.receipt_no)}</td></tr><tr><td>Date</td><td>${e(fmtDate(p.pay_date))}</td></tr>
  <tr><td>Client</td><td>${e(client?.client_no)} · ${e(client?.name)}</td></tr><tr><td>Paid by</td><td>${p.mode === 'cash' ? 'Cash' : e(p.channel) + (p.reference ? ' · ' + e(p.reference) : '')}</td></tr>
  ${p.staff?.name ? `<tr><td>Collected by</td><td>${e(p.staff.name)}</td></tr>` : ''}${p.status === 'cancelled' ? '<tr><td>Status</td><td style="color:#b42318">CANCELLED</td></tr>' : ''}</table>
  <div class="f"><span>Received by</span><span>Client</span></div></div><script>window.onload=()=>window.print()</script></body></html>`)
  w.document.close()
}

// Searchable client chooser
export function ClientPick({ clients, value, onChange, autoFocus }) {
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const ql = q.toLowerCase().trim(), qd = ql.replace(/\D/g, '')
    return (clients || []).filter((c) => c.status !== 'closed' || c.id === value).filter((c) => !ql || c.name.toLowerCase().includes(ql) || c.client_no.toLowerCase().includes(ql) || (c.app_id || '').toLowerCase().includes(ql) || (c.contact_person || '').toLowerCase().includes(ql) || (qd.length >= 4 && (c.mobile_norm || '').includes(qd)) || (c.area || '').toLowerCase().includes(ql)).slice(0, 200)
  }, [clients, q, value])
  return (
    <div className="cmpick">
      <input placeholder="Search site address, contact person, App ID or number" value={q} onChange={(e) => setQ(e.target.value)} autoFocus={autoFocus} />
      <select value={value || ''} onChange={(e) => onChange(e.target.value)} size={Math.min(6, Math.max(3, list.length + 1))} required>
        <option value="" disabled>{list.length ? 'Select the client' : 'No client matches'}</option>
        {list.map((c) => <option key={c.id} value={c.id}>{c.app_id || c.client_no} · {c.name}{c.contact_person ? ' · ' + c.contact_person : ''}{Number(c.dues?.balance) > 0 ? ' · due Rs ' + n0(c.dues.balance) : ''}</option>)}
      </select>
    </div>
  )
}

export function ClientForm({ c, settings, onClose, onSaved }) {
  const KEYS = ['name', 'contact_person', 'mobile', 'whatsapp', 'email', 'area', 'city', 'file_no', 'app_id', 'ref_by', 'status', 'notes']
  const [f, setF] = useState({ name: '', contact_person: '', mobile: '', whatsapp: '', email: '', area: '', city: 'Lahore', file_no: '', app_id: '', ref_by: '', status: 'active', notes: '', allow_duplicate: false,
    ...Object.fromEntries(Object.entries(c || {}).filter(([k]) => KEYS.includes(k)).map(([k, v]) => [k, v ?? ''])) })
  const [sys, setSys] = useState(() => (c?.systems || []).filter((x) => x.active !== false).map((x) => ({ ...x, install_date: x.install_date || '', warranty_months: x.warranty_months ?? 12 }))
    .concat(c?.id ? [] : [{ system_type: '', install_date: today(), warranty_months: '' }]))
  const [sameWa, setSameWa] = useState(!c?.id || !c.whatsapp || c.whatsapp === c.mobile)
  const [err, setErr] = useState('')
  const types = (settings.system_types || []).map((t) => (typeof t === 'string' ? { name: t, warranty_months: 12 } : t))
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const setS = (i, k, v) => setSys(sys.map((x, j) => {
    if (j !== i) return x
    const n = { ...x, [k]: v }
    if (k === 'system_type' && !x.id) { const t = types.find((t) => t.name.toLowerCase() === v.trim().toLowerCase()); if (t) n.warranty_months = t.warranty_months }
    return n
  }))
  const removed = (c?.systems || []).filter((x) => x.active !== false && !sys.some((y) => y.id === x.id)).map((x) => ({ id: x.id, remove: true }))
  const save = async (e) => {
    e.preventDefault(); setErr('')
    try {
      const id = await api.saveCmClient({ ...f, whatsapp: sameWa ? f.mobile : f.whatsapp, address: f.name, id: c?.id,
        systems: [...sys.filter((x) => x.id || x.system_type.trim()).map((x) => ({ ...x, warranty_months: x.warranty_months === '' ? null : x.warranty_months })), ...removed] })
      onSaved(id)
    } catch (x) { setErr(x.message) }
  }
  const areas = settings.areas || []
  return (
    <Modal title={c?.id ? 'Edit client · ' + c.name : 'New client'} onClose={onClose} wide>
      <form className="form" onSubmit={save} autoComplete="off">
        <div className="grid3">
          <label style={{ gridColumn: 'span 2' }}>Site address<input value={f.name} onChange={set('name')} required autoFocus placeholder="e.g. 403/1 H DHA Phase V" /></label>
          <label>Area<input value={f.area} onChange={set('area')} list="cm-areas" placeholder="e.g. DHA Phase V" /><datalist id="cm-areas">{areas.map((a) => <option key={a} value={a} />)}</datalist></label>
          <label>Contact person<input value={f.contact_person} onChange={set('contact_person')} placeholder="e.g. Mr. Awais" /></label>
          <label>Contact no<input value={f.mobile} onChange={set('mobile')} placeholder="03xx-xxxxxxx" /></label>
          <label>WhatsApp number{sameWa ? <input value={f.mobile} readOnly className="muted" aria-label="WhatsApp same as contact no" /> : <input value={f.whatsapp} onChange={set('whatsapp')} placeholder="03xx-xxxxxxx" />}</label>
          <label>Email<input type="email" value={f.email} onChange={set('email')} /></label>
          <label>City<input value={f.city} onChange={set('city')} /></label>
          <label>Status<select value={f.status} onChange={set('status')}>{Object.entries(CLST).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>File no.<input value={f.file_no} onChange={set('file_no')} /></label>
          <label>App ID<input value={f.app_id} onChange={set('app_id')} placeholder="e.g. asg2034" /></label>
          <label>Reference by<input value={f.ref_by} onChange={set('ref_by')} /></label>
        </div>
        <label className="chk"><input type="checkbox" checked={sameWa} onChange={(e) => setSameWa(e.target.checked)} /> WhatsApp is on the contact number</label>
        <div className="sysbox">
          <div className="row" style={{ justifyContent: 'space-between' }}><b>Systems at this site</b><button type="button" className="ghost small" onClick={() => setSys([...sys, { system_type: '', install_date: today(), warranty_months: '' }])}>Add system</button></div>
          <datalist id="cm-systypes">{types.map((t) => <option key={t.name} value={t.name} />)}</datalist>
          {sys.length === 0 && <div className="muted small">No system yet. Add each system installed here (Fence, D5 Evo, D10 ...).</div>}
          {sys.map((x, i) => {
            const w = warranty(x)
            return (
              <div className="sysrow" key={x.id || 'n' + i}>
                <label>System {i + 1}<input list="cm-systypes" value={x.system_type} onChange={(e) => setS(i, 'system_type', e.target.value)} placeholder="Choose or type" /></label>
                <label>Installed on<input type="date" value={x.install_date || ''} max={today()} onChange={(e) => setS(i, 'install_date', e.target.value)} /></label>
                <label>Warranty (months)<input type="number" min="0" max="120" value={x.warranty_months ?? ''} onChange={(e) => setS(i, 'warranty_months', e.target.value)} placeholder="auto" /></label>
                <div className="sysw">{x.system_type && <span className={'chip ' + w.cls}>{w.label}</span>}</div>
                <button type="button" className="ghost small" onClick={() => setSys(sys.filter((_, j) => j !== i))}>Remove</button>
              </div>
            )
          })}
        </div>
        <label>Remarks<input value={f.notes} onChange={set('notes')} /></label>
        <label className="chk"><input type="checkbox" checked={!!f.allow_duplicate} onChange={set('allow_duplicate')} /> Same contact number allowed (one owner, two sites)</label>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save client</button></div>
      </form>
    </Modal>
  )
}

export function PaymentForm({ client, clients, settings, staff, onClose, onSaved }) {
  const [f, setF] = useState({ client_id: client?.id || '', amount: client?.dues?.balance > 0 ? client.dues.balance : '', mode: 'cash', channel: '', reference: '', staff_id: '', pay_date: today(), notes: '' })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const cl = client || (clients || []).find((x) => x.id === f.client_id)
  const save = async (e) => {
    e.preventDefault(); setErr('')
    try { const id = await api.recordCmPayment(f); onSaved(id, `Payment of Rs ${n0(f.amount)} recorded for ${cl?.name}.`) } catch (x) { setErr(x.message) }
  }
  return (
    <Modal title="Record payment" onClose={onClose}>
      <form className="form" onSubmit={save}>
        {client ? <p style={{ margin: 0 }}><b>{client.client_no} · {client.name}</b><br /><span className="muted small">Balance Rs {n0(client.dues?.balance)} · {client.dues?.months_due || 0} unpaid invoice(s)</span></p>
          : <label>Client<ClientPick clients={clients} value={f.client_id} onChange={(v) => { const c = clients.find((x) => x.id === v); setF({ ...f, client_id: v, amount: c?.dues?.balance > 0 ? c.dues.balance : '' }) }} autoFocus /></label>}
        {!client && cl && <p className="muted small" style={{ margin: 0 }}>Balance Rs {n0(cl.dues?.balance)} · {cl.dues?.months_due || 0} unpaid invoice(s)</p>}
        <div className="seg">{[['cash', 'Cash'], ['online', 'Online']].map(([k, l]) => <button type="button" key={k} className={f.mode === k ? 'on' : ''} onClick={() => setF({ ...f, mode: k })}>{l}</button>)}</div>
        <div className="cols2">
          <label>Amount (Rs)<input type="number" min="1" step="any" value={f.amount} onChange={set('amount')} required /></label>
          <label>Date<input type="date" value={f.pay_date} max={today()} onChange={set('pay_date')} /></label>
          {f.mode === 'online' ? <>
            <label>Received through<select value={f.channel} onChange={set('channel')} required><option value="">Select</option>{onlineChannels(settings).map((c) => <option key={c}>{c}</option>)}</select></label>
            <label>Transaction / reference no.<input value={f.reference} onChange={set('reference')} /></label>
          </> : <label>Collected by<select value={f.staff_id} onChange={set('staff_id')}><option value="">Office</option>{staff.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        </div>
        <label>Note<input value={f.notes} onChange={set('notes')} /></label>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save payment</button></div>
      </form>
    </Modal>
  )
}

export function BillForm({ client, onClose, onSaved }) {
  const [f, setF] = useState({ client_id: client.id, kind: 'extra', period: monthStart(), amount: '', description: '' })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.addCmBill(f); onSaved() } catch (x) { setErr(x.message) } }
  return (
    <Modal title={'New invoice · ' + client.name} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <div className="cols2">
          <label>Month<input type="month" value={f.period.slice(0, 7)} onChange={(e) => setF({ ...f, period: e.target.value + '-01' })} /></label>
          <label>Amount (Rs)<input type="number" min="1" step="any" value={f.amount} onChange={set('amount')} required /></label>
        </div>
        {f.kind === 'extra' && <label>What is it for<input value={f.description} onChange={set('description')} required placeholder="e.g. New remote x2, extra visit, shifting" /></label>}
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Make invoice</button></div>
      </form>
    </Modal>
  )
}

// New complaint: complaint ID shown up front, type the site address or contact person and pick from the list
export function ComplaintForm({ client, clients, settings, staff, onClose, onSaved }) {
  const { data: nextNo } = useLoad(() => api.cmNextComplaintNo())
  const [f, setF] = useState({ client_id: client?.id || '', site: client?.name || '', person: client?.contact_person || '', contact_no: client?.mobile || '', area: '', system_id: '', new_type: '', new_install: '',
    category: '', priority: 'normal', description: '', staff_id: '', opened_at: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) })
  const [focus, setFocus] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const all = clients || (client ? [client] : [])
  const cl = all.find((c) => c.id === f.client_id) || (client?.id === f.client_id ? client : null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const q = (focus === 'person' ? f.person : focus === 'no' ? f.contact_no : f.site).toLowerCase().trim(), qd = q.replace(/\D/g, '')
  const matches = !focus || q.length < 2 ? [] : all.filter((c) => c.status !== 'closed' && ((c.name || '').toLowerCase().includes(q) || (c.contact_person || '').toLowerCase().includes(q) || (c.app_id || '').toLowerCase().includes(q) || (qd.length >= 4 && (c.mobile_norm || '').includes(qd)))).slice(0, 8)
  const choose = (c) => { const sys = (c.systems || []).filter((x) => x.active !== false); setF({ ...f, client_id: c.id, site: c.name, person: c.contact_person || '', contact_no: c.mobile || '', system_id: sys.length === 1 ? String(sys[0].id) : '' }); setFocus('') }
  const typed = (k) => (e) => { const v = e.target.value; setF({ ...f, [k]: v, ...(k === 'site' && cl && v !== cl.name ? { client_id: '', system_id: '' } : {}) }) }
  const systems = (cl?.systems || []).filter((x) => x.active !== false)
  const types = (settings.system_types || []).map((t) => (typeof t === 'string' ? t : t.name))
  const isNew = !f.client_id && f.site.trim().length > 2
  const save = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      await api.createCmComplaint({ client_id: f.client_id || null, system_id: f.system_id || null, contact_person: f.person, contact_no: f.contact_no, category: f.category, priority: f.priority, description: f.description, staff_id: f.staff_id,
        opened_at: f.opened_at ? new Date(f.opened_at).toISOString() : null,
        new_client: isNew ? { name: f.site.trim(), contact_person: f.person, mobile: f.contact_no, area: f.area, systems: f.new_type.trim() ? [{ system_type: f.new_type.trim(), install_date: f.new_install || null }] : [] } : null })
      onSaved()
    } catch (x) { setErr(x.message) }
    setBusy(false)
  }
  const list = (
    matches.length > 0 && <div className="suggest" onMouseDown={(e) => e.preventDefault()}>
      {matches.map((c) => (
        <button type="button" key={c.id} onClick={() => choose(c)}>
          <b>{c.name}</b><span>{[c.contact_person, c.mobile, c.app_id].filter(Boolean).join(' · ')}</span>
          <span className="muted">{(c.systems || []).filter((x) => x.active !== false).map((x) => x.system_type).join(', ') || 'No system saved'}</span>
        </button>
      ))}
    </div>
  )
  return (
    <Modal title="New complaint" onClose={onClose} wide>
      <form className="form" onSubmit={save} autoComplete="off">
        <div className="grid3">
          <label>Complaint ID<input value={nextNo ? nextNo + ' (auto)' : 'auto'} readOnly className="mono" /></label>
          <label>Date and time<input type="datetime-local" value={f.opened_at} onChange={set('opened_at')} /></label>
          <label>Priority<select value={f.priority} onChange={set('priority')}>{Object.entries(PRI).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <div className="grid3">
          <div className="sugwrap" style={{ gridColumn: 'span 2' }}>
            <label>Site address<input value={f.site} onChange={typed('site')} onFocus={() => setFocus('site')} onBlur={() => setTimeout(() => setFocus((x) => (x === 'site' ? '' : x)), 150)} required autoFocus={!client} placeholder="Type to search, e.g. 403/1 H DHA" /></label>
            {focus === 'site' && list}
          </div>
          <div className="sugwrap">
            <label>Contact person<input value={f.person} onChange={typed('person')} onFocus={() => setFocus('person')} onBlur={() => setTimeout(() => setFocus((x) => (x === 'person' ? '' : x)), 150)} placeholder="Type to search" /></label>
            {focus === 'person' && list}
          </div>
          <div className="sugwrap">
            <label>Contact no<input value={f.contact_no} onChange={typed('contact_no')} onFocus={() => setFocus('no')} onBlur={() => setTimeout(() => setFocus((x) => (x === 'no' ? '' : x)), 150)} placeholder="03xx-xxxxxxx" /></label>
            {focus === 'no' && list}
          </div>
          {isNew && <label>Area (new client)<input value={f.area} onChange={set('area')} list="cm-areas2" /><datalist id="cm-areas2">{(settings.areas || []).map((a) => <option key={a} value={a} />)}</datalist></label>}
        </div>
        {cl && <div className="clientline"><span className={'chip ' + CLST[cl.status][1]}>{CLST[cl.status][0]}</span> {cl.app_id && <span className="mono small">{cl.app_id}</span>} {cl.area && <span className="muted small">{cl.area}</span>}
          {Number(cl.dues?.balance) > 0 && <span className="chip red">Due Rs {n0(cl.dues.balance)}</span>}</div>}
        {isNew && <div className="alert">Not in the client list. It will be saved as a new client: <b>{f.site.trim()}</b>{f.person ? ' · ' + f.person : ''}.</div>}
        {cl && (
          <div>
            <div className="lbl">System</div>
            {systems.length === 0 && <div className="muted small">No system saved for this client. Add it from the client page; the complaint can still be saved.</div>}
            <div className="syspick">
              {systems.map((x) => { const w = warranty(x); return (
                <label key={x.id} className={'sysopt' + (String(x.id) === f.system_id ? ' on' : '')}>
                  <input type="radio" name="sys" checked={String(x.id) === f.system_id} onChange={() => setF({ ...f, system_id: String(x.id) })} />
                  <span><b>{x.system_type}</b><br /><span className="small muted">{x.install_date ? 'Installed ' + fmtDate(x.install_date) : 'Install date not saved'}</span><br /><span className={'chip ' + w.cls}>{w.label}</span></span>
                </label>) })}
            </div>
          </div>
        )}
        {isNew && <div className="cols2">
          <label>System type<input list="cm-systypes2" value={f.new_type} onChange={set('new_type')} placeholder="Choose or type" /><datalist id="cm-systypes2">{types.map((t) => <option key={t} value={t} />)}</datalist></label>
          <label>Installed on (if known)<input type="date" value={f.new_install} max={today()} onChange={set('new_install')} /></label>
        </div>}
        <div className="cols2">
          <label>Category<select value={f.category} onChange={set('category')}><option value="">Select</option>{(settings.categories || []).map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Assign to technician<select value={f.staff_id} onChange={set('staff_id')}><option value="">Assign later</option>{staff.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}{s.role ? ' · ' + s.role : ''}</option>)}</select></label>
        </div>
        <label>Complaint<textarea rows="3" value={f.description} onChange={set('description')} required placeholder="What the client said" /></label>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={busy}>{busy ? 'Saving' : 'Register complaint'}</button></div>
      </form>
    </Modal>
  )
}

// Simple grouped bar chart drawn in SVG (no library). series: [{key,label,cls}]
export function BarChart({ data, series, height = 220, fmt = n0, width = 760 }) {
  const W = width, H = height, L = 56, B = 26, T = 10
  const max = Math.max(1, ...data.flatMap((d) => series.map((s) => Number(d[s.key] || 0))))
  const step = Math.pow(10, Math.floor(Math.log10(max))); const top = Math.ceil(max / step) * step
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * top)
  const gw = (W - L - 8) / data.length, bw = Math.min(26, (gw - 10) / series.length)
  const y = (v) => T + (H - T - B) * (1 - v / top)
  const short = (v) => (v >= 1e6 ? (v / 1e6).toFixed(v % 1e6 ? 1 : 0) + 'M' : v >= 1e3 ? Math.round(v / 1e3) + 'k' : String(v))
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={series.map((s) => s.label).join(' and ') + ' by month'}>
        {ticks.map((t) => <g key={t}><line x1={L} x2={W - 4} y1={y(t)} y2={y(t)} className="grid" /><text x={L - 8} y={y(t) + 4} textAnchor="end" className="ax">{short(t)}</text></g>)}
        {data.map((d, i) => (
          <g key={d.label}>
            {series.map((s, k) => { const v = Number(d[s.key] || 0), x = L + i * gw + (gw - bw * series.length) / 2 + k * bw; return <rect key={s.key} x={x} y={y(v)} width={bw - 3} height={Math.max(0, H - B - y(v))} rx="2" className={s.cls}><title>{d.label} · {s.label}: {fmt(v)}</title></rect> })}
            <text x={L + i * gw + gw / 2} y={H - 8} textAnchor="middle" className="ax">{d.label}</text>
          </g>
        ))}
      </svg>
      <div className="legend">{series.map((s) => <span key={s.key}><i className={'sw ' + s.cls} />{s.label}</span>)}</div>
    </div>
  )
}

// Horizontal bars: rows [{label, value, sub}]
export function HBars({ rows, cls = 's1', fmt = (v) => 'Rs ' + n0(v) }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <div className="hbars">
      {rows.map((r) => (
        <div key={r.label} className="hb"><span className="ell" title={r.label}>{r.label}</span><span className="track"><span className={'fill ' + (r.cls || cls)} style={{ width: (100 * r.value) / max + '%' }} /></span><span className="num mono">{fmt(r.value)}</span></div>
      ))}
      {rows.length === 0 && <div className="muted small">Nothing yet</div>}
    </div>
  )
}

export const rsn = rs

// ---------- Account heads (where client money is received: cash box, wallets, bank accounts) ----------
export const ACCT_TYPES = { bank: 'Bank account', jazzcash: 'JazzCash', easypaisa: 'Easypaisa', other: 'Other' }
export const acctLabel = (a) => (a.name || '').trim() + (a.last4 ? ' ••••' + a.last4 : '')
// accounts from settings; older settings only had a list of channel names
export function accountsOf(settings) {
  const list = Array.isArray(settings?.accounts) ? settings.accounts.map((a) => ({ ...a, label: a.label || acctLabel(a) })) : []
  const have = new Set(list.map((a) => a.label.toLowerCase()))
  ;(settings?.channels || []).forEach((c) => {
    if (!have.has(String(c).toLowerCase())) list.push({ label: c, name: c, type: /jazz/i.test(c) ? 'jazzcash' : /easy/i.test(c) ? 'easypaisa' : /bank/i.test(c) ? 'bank' : 'other', active: true, legacy: true })
  })
  return list
}
export const onlineChannels = (settings) => accountsOf(settings).filter((a) => a.active !== false).map((a) => a.label)

export function AccountForm({ onClose, onSaved }) {
  const [f, setF] = useState({ type: 'bank', name: '', title: '', last4: '' })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault(); setErr('')
    try { const l = await api.cmAddAccount(f); onSaved(`Account head "${l}" added. Choose it when recording an online payment.`) } catch (x) { setErr(x.message) }
  }
  return (
    <Modal title="Add account head" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <div className="seg wrap">{Object.entries(ACCT_TYPES).map(([k, l]) => <button type="button" key={k} className={f.type === k ? 'on' : ''} onClick={() => setF({ ...f, type: k, name: k === 'jazzcash' ? 'JazzCash' : k === 'easypaisa' ? 'Easypaisa' : '' })}>{l}</button>)}</div>
        <div className="cols2">
          <label>{f.type === 'bank' ? 'Bank name' : 'Name'}<input value={f.name} onChange={set('name')} required placeholder={f.type === 'bank' ? 'e.g. Meezan Bank' : ''} autoFocus /></label>
          <label>Account title (optional)<input value={f.title} onChange={set('title')} placeholder="e.g. ASG Systems" /></label>
          <label>Last 4 digits of the account / wallet number{f.type === 'bank' ? '' : ' (optional)'}<input value={f.last4} onChange={(e) => setF({ ...f, last4: e.target.value.replace(/\D/g, '').slice(0, 4) })} inputMode="numeric" pattern="[0-9]{4}" required={f.type === 'bank'} placeholder="1234" /></label>
          <label>Shown as<input value={acctLabel(f) || ''} readOnly /></label>
        </div>
        <p className="muted small" style={{ margin: 0 }}>Only the last 4 digits are kept, never the full account number.</p>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Add account</button></div>
      </form>
    </Modal>
  )
}

// ---------- One payment and the client's full history (invoices and payments, with running balance) ----------
export function PaymentHistory({ paymentId, clientId, settings, onClose }) {
  const { data: c, err } = useLoad(() => api.getCmClient(clientId), [clientId])
  const p = c?.payments.find((x) => x.id === paymentId)
  const hist = useMemo(() => {
    if (!c) return []
    const ev = [
      ...c.bills.filter((b) => b.status !== 'cancelled').map((b) => ({ k: 'b' + b.id, d: (b.created_at || b.period).slice(0, 10), doc: b.bill_no, what: b.description || 'Invoice ' + monthLabel(b.period), inv: Number(b.amount), paid: 0 })),
      ...c.payments.filter((x) => x.status === 'posted').map((x) => ({ k: 'p' + x.id, d: x.pay_date, doc: x.receipt_no, pay: x, what: x.mode === 'cash' ? 'Paid in cash' + (x.staff?.name ? ' · collected by ' + x.staff.name : '') : 'Paid online · ' + (x.channel || '') + (x.reference ? ' · ' + x.reference : ''), inv: 0, paid: Number(x.amount) })),
    ].sort((a, b) => a.d.localeCompare(b.d) || b.inv - a.inv)
    let bal = 0
    return ev.map((x) => { bal += x.inv - x.paid; return { ...x, bal } }).reverse()
  }, [c])
  return (
    <Modal title={p ? 'Payment ' + p.receipt_no : 'Payment history'} onClose={onClose} wide>
      {err && <div className="err">{err}</div>}
      {!c ? <p className="muted">Loading</p> : <>
        {p && <div className="kpis">
          <div className="kpi good"><span className="kl">Amount</span><span className="kv">Rs {n0(p.amount)}</span><span className="ks">{fmtDate(p.pay_date)}{p.status !== 'posted' ? ' · ' + p.status : ''}</span></div>
          <div className="kpi"><span className="kl">Received in</span><span className="kv" style={{ fontSize: 18 }}>{p.mode === 'cash' ? 'Cash' : p.channel}</span><span className="ks">{p.mode === 'cash' ? (p.staff?.name ? 'Collected by ' + p.staff.name : 'At the office') : p.reference ? 'Ref ' + p.reference : 'No reference'}</span></div>
          <div className="kpi"><span className="kl">Client</span><span className="kv" style={{ fontSize: 18 }}>{c.name}</span><span className="ks">{[c.app_id || c.client_no, c.contact_person].filter(Boolean).join(' · ')}</span></div>
          <div className={'kpi' + (Number(c.dues?.balance) > 0 ? ' bad' : ' good')}><span className="kl">Balance now</span><span className="kv">Rs {n0(c.dues?.balance)}</span><span className="ks">{c.dues?.months_due || 0} unpaid invoice(s)</span></div>
        </div>}
        <div className="btnrow" style={{ marginBottom: 10 }}>
          {p && <button className="primary small" onClick={() => printReceipt(p, c, settings)}>Open receipt {p.receipt_no}</button>}
          <Link className="btn ghost small" to={'/cm-clients/' + c.id} onClick={onClose}>Open client</Link>
          {reminderLink(c, settings) && Number(c.dues?.balance) > 0 && <a className="btn ghost small" href={reminderLink(c, settings)} target="_blank" rel="noreferrer">WhatsApp reminder</a>}
        </div>
        <h2 style={{ marginTop: 6 }}>History · invoices and payments</h2>
        <div className="tablewrap">
          <table className="tbl compact">
            <thead><tr><th>Date</th><th>Document</th><th>Details</th><th className="num">Invoiced</th><th className="num">Paid</th><th className="num">Balance</th></tr></thead>
            <tbody>
              {hist.map((x) => (
                <tr key={x.k} className={x.pay?.id === paymentId ? 'hl' : ''} style={{ cursor: 'default' }}>
                  <td className="nowrap">{fmtDate(x.d)}</td>
                  <td className="mono small">{x.pay ? <button type="button" className="linkbtn" onClick={() => printReceipt(x.pay, c, settings)}>{x.doc}</button> : x.doc}</td>
                  <td>{x.what}</td>
                  <td className="num mono">{x.inv ? n0(x.inv) : ''}</td>
                  <td className="num mono good">{x.paid ? n0(x.paid) : ''}</td>
                  <td className={'num mono' + (x.bal > 0 ? ' bad' : '')}>{n0(x.bal)}</td>
                </tr>
              ))}
              {hist.length === 0 && <tr><td colSpan="6" className="muted pad">No invoices or payments yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </>}
    </Modal>
  )
}
