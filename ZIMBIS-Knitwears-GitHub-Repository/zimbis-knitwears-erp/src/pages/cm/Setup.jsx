import { useState } from 'react'
import { api } from '../../api'
import { useApp } from '../../App'
import { useLoad, Loading, Err, Modal } from '../../components/ui'
import { useCmBase, downloadCSV, n0 } from './common'

// Import types: fields with synonyms used to match the Excel headings automatically
const TYPES = {
  clients: { label: 'Clients', hint: 'Your client list: one row per site (File No, App ID, Status, Site Address, Contact, Sys Type, Install Date ...)', fields: [['file_no', 'File No.', 'file no.|file no|file'], ['app_id', 'App ID', 'app id|appid|app'], ['status', 'Status (Service / No Service)', 'status'], ['name', 'Site address', 'site address|site|address|client|name'], ['contact_person', 'Contact person', 'contact person|person|owner'], ['mobile', 'Contact no', 'contact no|contact number|mobile|cell|phone'], ['whatsapp', 'WhatsApp number', 'whatsapp number|whatsapp'], ['email', 'Email', 'e mail|email'], ['sys_type', 'System 1 type', 'sys type|system type|system'], ['sys_type2', 'System 2 type', 'sys type 2|2nd sys type|system 2'], ['install_date', 'System 1 install date', 'install date|installation date|installed'], ['install_date2', 'System 2 install date', 'install date (2nd sys)|2nd sys|install date 2'], ['area', 'Area', 'area|sector|block'], ['ref_by', 'Reference by', 'ref. by|ref by|reference'], ['notes', 'Remarks', 'remarks|remark|notes']], need: ['name'] },
  bills: { label: 'Old invoices', hint: 'One row per invoice: client, month, amount', fields: [['client', 'Client (App ID, file no, site address or number)', 'client|name|customer|code|mobile'], ['period', 'Month', 'month|period|date'], ['amount', 'Amount', 'amount|bill|receivable|fee|charges'], ['description', 'Description', 'description|detail|remark']], need: ['client', 'period', 'amount'] },
  payments: { label: 'Payments received', hint: 'One row per payment (cash or online)', fields: [['client', 'Client (App ID, file no, site address or number)', 'app id|client|site address|name|customer|code|mobile'], ['pay_date', 'Date', 'date|paid on|received on'], ['amount', 'Amount', 'amount|received|paid'], ['mode', 'Cash / Online', 'mode|type|cash/online|payment mode'], ['channel', 'Channel (bank, JazzCash...)', 'channel|bank|via|through'], ['reference', 'Reference / TID', 'reference|ref|tid|transaction'], ['staff', 'Collected by', 'collected|staff|received by|by']], need: ['client', 'amount'] },
  complaints: { label: 'Complaints', hint: 'One row per complaint', fields: [['client', 'Client (App ID, file no, site address or number)', 'app id|client|site address|name|customer|code|mobile'], ['opened_at', 'Date', 'date|opened|received'], ['category', 'Category', 'category|type'], ['description', 'Complaint', 'complaint|description|detail|issue|problem'], ['status', 'Status (Done, Pending, In progress, Canceled)', 'status'], ['staff', 'Attended by', 'staff|attended|technician|assigned']], need: ['client'] },
  cash: { label: 'Daily cash book', hint: 'Your Daily Expense Sheet: Cash In / Cash Out columns are read separately; O.B and Total rows are skipped', fields: [['entry_date', 'Date', 'date'], ['party', 'Paid to / received from', 'paid to|received from|party|name'], ['description', 'Description', 'description|detail|particular'], ['head', 'Expense head', 'exp head|head|category'], ['cash_in', 'Cash in', 'cash in|in|received|debit'], ['cash_out', 'Cash out', 'cash out|out|paid|credit'], ['bill_no', 'Bill no. (kept in description)', 'bill no|voucher|bill']], need: ['cash_in|cash_out'] },
  staff: { label: 'Staff', hint: 'Field staff names', fields: [['name', 'Name', 'name|staff']], need: ['name'] },
}

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 }
const pad = (n) => String(n).padStart(2, '0')
// Excel dates come as Date objects, numbers (serial) or text like 05/11/2026, 2026-11-05, Apr-26, April 2026
export function parseDate(v, monthOnly) {
  if (v == null || v === '') return ''
  if (v instanceof Date && !isNaN(v)) return v.getUTCFullYear() + '-' + pad(v.getUTCMonth() + 1) + '-' + (monthOnly ? '01' : pad(v.getUTCDate()))
  if (typeof v === 'number' && v > 20000 && v < 80000) return parseDate(new Date(Math.round((v - 25569) * 86400000)), monthOnly)
  const s = String(v).trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return m[1] + '-' + pad(m[2]) + '-' + (monthOnly ? '01' : pad(m[3]))
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + pad(m[2]) + '-' + (monthOnly ? '01' : pad(m[1])) }
  m = s.match(/^([A-Za-z]{3,9})[\s,-]+(\d{2,4})$/)
  if (m) { const mo = MON[m[1].toLowerCase()] || MON[m[1].slice(0, 4).toLowerCase()] || MON[m[1].slice(0, 3).toLowerCase()]; if (mo) return (m[2].length === 2 ? '20' + m[2] : m[2]) + '-' + pad(mo) + '-01' }
  return ''
}
const num = (v) => { if (v == null || v === '') return 0; if (typeof v === 'number') return v; const s = String(v).replace(/[,\s]|Rs\.?/gi, ''); const neg = /^-|^\(.*\)$/.test(s); const n = Number(s.replace(/[-()]/g, '')); return isNaN(n) ? 0 : neg ? -n : n }

export default function CmSetup() {
  const { lvl, me } = useApp()
  const admin = lvl('cms') >= 4 || me.is_master
  const [tab, setTab] = useState(admin ? 'Import from Excel' : 'Staff')
  return (
    <>
      <div className="phead"><div><h1>Setup and import</h1><p className="sub">Rules, lists, field staff and bringing your Excel sheets in</p></div></div>
      <div className="tabs">{[admin && 'Import from Excel', 'Staff', admin && 'Settings'].filter(Boolean).map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      {tab === 'Settings' && <Settings />}
      {tab === 'Staff' && <Staff />}
      {tab === 'Import from Excel' && <Importer />}
    </>
  )
}

function Settings() {
  const { refresh } = useApp()
  const { data, err } = useLoad(() => api.cmSettings())
  const [f, setF] = useState(null)
  const [msg, setMsg] = useState('')
  const [er, setEr] = useState('')
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const v = f || { ...data, heads: (data.heads || []).join('\n'), categories: (data.categories || []).join('\n'), areas: (data.areas || []).join('\n'), system_types: (data.system_types || []).map((t) => (typeof t === 'string' ? t + ' | 12' : t.name + ' | ' + (t.warranty_months ?? 12))).join('\n') }
  const set = (k) => (e) => setF({ ...v, [k]: e.target.value })
  const lines = (s) => [...new Set(String(s || '').split('\n').map((x) => x.trim()).filter(Boolean))]
  const save = async (e) => {
    e.preventDefault(); setEr(''); setMsg('')
    try { await api.saveCmSettings({ ...v, approval_limit: Number(v.approval_limit || 0), cash_hold_hours: Number(v.cash_hold_hours || 24), due_days: Number(v.due_days || 0), heads: lines(v.heads), channels: data.channels || [], categories: lines(v.categories), areas: lines(v.areas), system_types: lines(v.system_types).map((l) => { const [n, w] = l.split('|').map((x) => x.trim()); return { name: n, warranty_months: Number(w) >= 0 && w !== '' && w != null ? Number(w) : 12 } }) }); setF(null); setMsg('Settings saved.'); refresh() } catch (x) { setEr(x.message) }
  }
  return (
    <form className="card form" onSubmit={save}>
      {msg && <div className="alert good">{msg}</div>}
      <div className="grid3">
        <label>Company name (on receipts and reminders)<input value={v.company_name || ''} onChange={set('company_name')} /></label>
        <label>Bill due after (days from the 1st)<input type="number" min="0" max="60" value={v.due_days ?? 10} onChange={set('due_days')} /></label>
        <label>Expenses above this need approval (Rs, 0 = never)<input type="number" min="0" value={v.approval_limit ?? 0} onChange={set('approval_limit')} /></label>
        <label>Alert when staff keep cash longer than (hours)<input type="number" min="1" value={v.cash_hold_hours ?? 24} onChange={set('cash_hold_hours')} /></label>
      </div>
      <label>System types and warranty months (one per line, e.g. D5 Evo | 12)<textarea rows="6" value={v.system_types} onChange={set('system_types')} /></label>
      <div className="grid4">
        <label>Expense heads (one per line)<textarea rows="9" value={v.heads} onChange={set('heads')} /></label>
        <div className="muted small">Online accounts (bank accounts, JazzCash, Easypaisa) are added in Day Book, Account heads.</div>
        <label>Complaint categories<textarea rows="9" value={v.categories} onChange={set('categories')} /></label>
        <label>Areas (for quick picking)<textarea rows="9" value={v.areas} onChange={set('areas')} /></label>
      </div>
      <label>WhatsApp reminder message<textarea rows="3" value={v.wa_template || ''} onChange={set('wa_template')} /></label>
      <p className="muted small" style={{ margin: 0 }}>Words in braces are filled in for each client: {'{name}'} (contact person) {'{site}'} {'{company}'} {'{amount}'}</p>
      <div className="err" hidden={!er}>{er}</div>
      <div className="actions"><button className="primary">Save settings</button></div>
    </form>
  )
}

function Staff() {
  const { lvl, refresh } = useApp()
  const { data, err } = useLoad(() => api.cmStaff())
  const { data: bal } = useLoad(() => api.cmStaffBalances())
  const [edit, setEdit] = useState(null)
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <p className="muted small" style={{ margin: 0 }}>Field staff who attend complaints, collect cash and get a cash float. They do not need an ERP login.</p>
        {lvl('cms') >= 3 && <button className="primary" onClick={() => setEdit({})}>Add staff</button>}
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Name</th><th>Role</th><th>Phone</th><th className="num">Cash in hand</th><th>Status</th></tr></thead>
          <tbody>
            {data.map((s) => <tr key={s.id} className={s.active ? '' : 'off'} onClick={() => lvl('cms') >= 3 && setEdit(s)}><td><b>{s.name}</b></td><td>{s.role || '—'}</td><td>{s.phone || '—'}</td><td className="num mono">Rs {n0(bal?.[s.id] || 0)}</td><td>{s.active ? <span className="chip green">Active</span> : <span className="chip gray">Inactive</span>}</td></tr>)}
            {data.length === 0 && <tr><td colSpan="5" className="muted pad">No staff yet</td></tr>}
          </tbody>
        </table>
      </div>
      {edit && <StaffForm s={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); refresh() }} />}
    </>
  )
}

function StaffForm({ s, onClose, onSaved }) {
  const [f, setF] = useState({ name: s.name || '', role: s.role || 'Field Staff', phone: s.phone || '', active: s.active !== false })
  const [err, setErr] = useState('')
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.saveCmStaff({ ...f, id: s.id }); onSaved() } catch (x) { setErr(x.message) } }
  return (
    <Modal title={s.id ? s.name : 'Add staff'} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required autoFocus /></label>
        <div className="cols2">
          <label>Role<input value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} /></label>
          <label>Phone<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
        </div>
        {s.id && <label className="chk"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>}
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save</button></div>
      </form>
    </Modal>
  )
}

function Importer() {
  const { refresh } = useApp()
  const { settings } = useCmBase()
  const [kind, setKind] = useState('clients')
  const [book, setBook] = useState(null) // { file, sheets, sheet, rows }
  const [hdr, setHdr] = useState(0)
  const [map, setMap] = useState({})
  const [skipTotals, setSkipTotals] = useState(true)
  const [res, setRes] = useState(null)
  const [er, setEr] = useState('')
  const [busy, setBusy] = useState(false)
  const T = TYPES[kind]

  const autoMap = (rows, h, k = kind) => {
    const heads = (rows[h] || []).map((x) => String(x ?? '').toLowerCase().trim())
    const m = {}
    TYPES[k].fields.forEach(([key, , syn]) => { const idx = heads.findIndex((x, i) => x && !Object.values(m).includes(i) && syn.split('|').some((o) => x === o)); if (idx >= 0) m[key] = idx })
    TYPES[k].fields.forEach(([key, , syn]) => { if (m[key] != null) return; const idx = heads.findIndex((x, i) => x && !Object.values(m).includes(i) && syn.split('|').some((o) => x.includes(o))); if (idx >= 0) m[key] = idx })
    // an unnamed column right after "Sys Type" is the second system (as in the ASG client sheet)
    if (k === 'clients' && m.sys_type != null && m.sys_type2 == null && !heads[m.sys_type + 1] && !Object.values(m).includes(m.sys_type + 1)) m.sys_type2 = m.sys_type + 1
    return m
  }
  const pickHeader = (rows) => { let best = 0, n = -1; rows.slice(0, 20).forEach((r, i) => { const k = r.filter((c) => typeof c === 'string' && c.trim() && isNaN(Number(c))).length; if (k > n) { n = k; best = i } }); return best }
  const load = async (file, sheet) => {
    setEr(''); setRes(null); setBusy(true)
    try {
      const { default: readXlsxFile, readSheetNames } = await import('read-excel-file')
      const sheets = await readSheetNames(file)
      const sh = sheet || sheets[0]
      const rows = await readXlsxFile(file, { sheet: sh })
      const h = pickHeader(rows)
      setBook({ file, sheets, sheet: sh, rows }); setHdr(h); setMap(autoMap(rows, h))
    } catch (x) { setEr('Could not read this file: ' + x.message + '. Save it as .xlsx and try again.') }
    setBusy(false)
  }
  const data = book ? book.rows.slice(hdr + 1) : []
  const val = (r, key) => (map[key] == null || map[key] === '' ? '' : r[map[key]])
  const build = () => {
    const out = [], skipped = []
    data.forEach((r, i) => {
      const line = hdr + 2 + i
      if (!r.some((c) => c != null && String(c).trim() !== '')) return
      const o = {}
      T.fields.forEach(([key]) => { o[key] = val(r, key) })
      const words = [o.description, o.name, o.client, o.party].map((x) => String(x || '').trim().toLowerCase())
      if (skipTotals && words.some((w) => /^(total|sub-total|subtotal|grand total|o\.?b\.?|opening balance)$/.test(w))) { skipped.push(line); return }
      if (kind === 'cash') {
        const ci = num(o.cash_in), co = num(o.cash_out)
        if (!ci && !co) { skipped.push(line); return }
        const desc = [String(o.description || '').trim(), o.bill_no ? 'Bill ' + o.bill_no : ''].filter(Boolean).join(' · ')
        const base = { entry_date: parseDate(o.entry_date), party: String(o.party || '').trim(), description: desc, head: String(o.head || '').trim() }
        if (ci) out.push({ ...base, kind: 'in', amount: Math.abs(ci), _line: line })
        if (co) out.push({ ...base, kind: 'out', amount: Math.abs(co), head: base.head || 'Miscellaneous', _line: line })
        return
      }
      if (kind === 'clients') {
        o.name = String(o.name || '').trim(); if (!o.name) { skipped.push(line); return }
        ;['mobile', 'whatsapp', 'file_no', 'app_id'].forEach((k) => { if (o[k] != null && o[k] !== '') { o[k] = String(o[k]).trim(); if ((k === 'mobile' || k === 'whatsapp') && /^3\d{9}$/.test(o[k])) o[k] = '0' + o[k] } })
        o.install_date = parseDate(o.install_date); o.install_date2 = parseDate(o.install_date2)
        ;['sys_type', 'sys_type2', 'status', 'area', 'ref_by', 'notes', 'email', 'contact_person'].forEach((k) => { if (o[k] != null) o[k] = String(o[k]).trim() })
      }
      if (kind === 'bills') { o.period = parseDate(o.period, true); o.amount = num(o.amount); if (!o.amount) { skipped.push(line); return } }
      if (kind === 'payments') { o.pay_date = parseDate(o.pay_date); o.amount = num(o.amount); if (!o.amount) { skipped.push(line); return } }
      if (kind === 'complaints') o.opened_at = parseDate(o.opened_at)
      if (kind === 'staff') o.staff = o.name
      if (o.client != null) o.client = String(o.client).trim()
      out.push({ ...o, _line: line })
    })
    return { out, skipped }
  }
  const { out, skipped } = book ? build() : { out: [], skipped: [] }
  const missing = T.need.filter((n) => !n.split('|').some((k) => map[k] != null && map[k] !== ''))
  const run = async () => {
    setEr(''); setBusy(true)
    try {
      const r = await api.cmImport(kind, out.map(({ _line, ...x }) => x))
      setRes({ ...r, errors: r.errors.map((e) => ({ ...e, line: out[e.row - 1]?._line })) }); refresh()
    } catch (x) { setEr(x.message) }
    setBusy(false)
  }
  const template = () => downloadCSV('template-' + kind, [Object.fromEntries(T.fields.map(([k]) => [k, '']))], T.fields.map(([k, l]) => [l, k]))
  const heads = book ? (book.rows[hdr] || []).map((x, i) => [i, String(x ?? '').trim() || 'Column ' + (i + 1)]) : []
  return (
    <div className="card">
      <ol className="steps">
        <li><b>What are you importing?</b>
          <div className="seg wrap" style={{ marginTop: 8 }}>{Object.entries(TYPES).map(([k, t]) => <button type="button" key={k} className={kind === k ? 'on' : ''} onClick={() => { setKind(k); setRes(null); if (book) setMap(autoMap(book.rows, hdr, k)) }}>{t.label}</button>)}</div>
          <div className="muted small" style={{ marginTop: 6 }}>{T.hint}. Import clients first, then complaints, old invoices and payments (they find the client by App ID, file no, site address or number). <button type="button" className="link small" onClick={template}>Download a blank template</button></div>
        </li>
        <li><b>Choose the Excel file</b>
          <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <input type="file" accept=".xlsx" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} />
            {book && book.sheets.length > 1 && <label className="inl">Sheet<select value={book.sheet} onChange={(e) => load(book.file, e.target.value)}>{book.sheets.map((s) => <option key={s}>{s}</option>)}</select></label>}
            {book && <label className="inl">Headings are in row<select value={hdr} onChange={(e) => { const h = Number(e.target.value); setHdr(h); setMap(autoMap(book.rows, h)) }}>{book.rows.slice(0, 20).map((r, i) => <option key={i} value={i}>{i + 1}: {r.filter((c) => c != null && c !== '').slice(0, 3).join(' · ').slice(0, 40)}</option>)}</select></label>}
          </div>
          {busy && !book && <div className="muted small">Reading the file</div>}
        </li>
        {book && <li><b>Match the columns</b>
          <div className="grid3" style={{ marginTop: 8 }}>
            {T.fields.map(([k, l]) => <label key={k}>{l}{T.need.some((n) => n.split('|').includes(k)) && <span className="bad"> *</span>}<select value={map[k] ?? ''} onChange={(e) => setMap({ ...map, [k]: e.target.value === '' ? null : Number(e.target.value) })}><option value="">Not in this sheet</option>{heads.map(([i, h]) => <option key={i} value={i}>{h}</option>)}</select></label>)}
          </div>
          <label className="chk" style={{ marginTop: 8 }}><input type="checkbox" checked={skipTotals} onChange={(e) => setSkipTotals(e.target.checked)} /> Skip Total, Sub-total and O.B (opening balance) rows</label>
        </li>}
        {book && <li><b>Check and import</b>
          <p className="muted small">{out.length} row(s) ready{skipped.length ? `, ${skipped.length} empty or total row(s) skipped` : ''}. First rows as they will be saved:</p>
          <div className="tablewrap flat">
            <table className="tbl compact">
              <thead><tr><th>Row</th>{(kind === 'cash' ? [['entry_date', 'Date'], ['kind', 'Type'], ['party', 'Party'], ['description', 'Description'], ['head', 'Head'], ['amount', 'Amount']] : T.fields.filter(([k]) => map[k] != null).map(([k, l]) => [k, l])).map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead>
              <tbody>{out.slice(0, 8).map((r, i) => <tr key={i}><td className="muted">{r._line}</td>{(kind === 'cash' ? ['entry_date', 'kind', 'party', 'description', 'head', 'amount'] : T.fields.filter(([k]) => map[k] != null).map(([k]) => k)).map((k) => <td key={k} className="small">{String(r[k] ?? '')}</td>)}</tr>)}</tbody>
            </table>
          </div>
          {missing.length > 0 && <div className="alert">Match the required columns first (marked *).</div>}
          {kind === 'cash' && settings && <p className="muted small">Cash rows go into the cash book as cash in or expense. Expenses without a head are saved as Miscellaneous; set heads later with the head filter.</p>}
          <div className="err" hidden={!er}>{er}</div>
          <div className="actions"><button className="primary" disabled={busy || missing.length > 0 || !out.length} onClick={run}>{busy ? 'Importing' : `Import ${out.length} row(s)`}</button></div>
        </li>}
      </ol>
      {!book && <div className="err" hidden={!er}>{er}</div>}
      {res && (
        <div className={'alert' + (res.failed ? '' : ' good')} style={{ marginTop: 12 }}>
          <b>{res.imported} imported{res.failed ? `, ${res.failed} not imported` : ''}.</b>
          {res.failed > 0 && <>
            <div className="small" style={{ marginTop: 6 }}>{res.errors.slice(0, 10).map((e) => <div key={e.row}>Excel row {e.line}: {e.error}</div>)}</div>
            <button className="small ghost" style={{ marginTop: 6 }} onClick={() => downloadCSV('import-errors', res.errors, [['Excel row', 'line'], ['Problem', 'error']])}>Download the list of problems</button>
          </>}
        </div>
      )}
    </div>
  )
}
