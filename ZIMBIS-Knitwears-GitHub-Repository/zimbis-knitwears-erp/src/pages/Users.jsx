import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, ask, Modal } from '../components/ui'
import { fmtDT } from '../lib/util'

const MODS = [
  ['crm', 'CRM', 'Leads, pipeline, clients, tenders'],
  ['store', 'Store', 'Items, stock, gate pass'],
  ['purchase', 'Purchase', 'PR, PO, suppliers'],
  ['import', 'Import', 'PI, LC/TT, clearing, landed cost'],
  ['sales', 'Sales', 'Orders, challans, invoices'],
  ['hr', 'HR', 'Employees, attendance'],
  ['payroll', 'Payroll', 'Salary'],
  ['service', 'Service', 'Warranty, complaints'],
  ['accounts', 'Accounts', 'Ledger, payments'],
  ['projects', 'Projects', 'Budget vs actual'],
  ['reports', 'Reports', 'CEO dashboard, reports'],
  ['assets', 'Assets', 'Tools, vehicles, expiry'],
  ['cms', 'Client Management', 'Clients, complaints, invoices, recovery, client cash book'],
]
const LEVELS = [['', '—'], ['view', 'View'], ['user', 'User'], ['manager', 'Manager'], ['admin', 'Admin']]
const LN = { view: 1, user: 2, manager: 3, admin: 4 }
const READY = ['crm', 'store', 'purchase', 'import', 'sales', 'hr', 'payroll', 'service', 'accounts', 'projects', 'reports', 'cms', 'assets']

export default function Users() {
  const { me, refresh } = useApp()
  const { data, err, setData } = useLoad(() => api.listUsersAccess())
  const [msg, setMsg] = useState('')
  const [q, setQ] = useState('')
  const [invite, setInvite] = useState(false)
  const [ns, setNs] = useState(false)
  const [ok, setOk] = useState('')
  if (err) return <Err msg={err} />
  if (!data) return <Loading />

  const pending = data.filter((u) => u.status === 'pending')
  const approve = async (u, picks) => {
    setMsg(''); setOk('')
    try {
      for (const [m, lv] of Object.entries(picks)) if (lv) await api.setAccess(u.id, m, lv)
      await api.decideUser(u.id, true)
      setOk(`${u.full_name} approved.`)
      refresh()
    } catch (e) { setMsg(e.message) }
  }
  const reject = async (u) => {
    if (!(await ask(`Reject ${u.full_name}'s account request? They will not see anything.`, { yesNo: true }))) return
    try { await api.decideUser(u.id, false); setOk(`${u.full_name} rejected.`); refresh() } catch (e) { setMsg(e.message) }
  }
  const sendReset = async (u) => {
    if (!(await ask(`Send a password reset link to ${u.email}?`, { yesNo: true }))) return
    try { await api.sendPasswordReset(u.email); setOk(`Reset link sent to ${u.email}.`) } catch (e) { setMsg(e.message) }
  }

  const levelOf = (u, m) => u.rows.find((r) => r.module === m)?.level || ''
  const change = async (u, m, level) => {
    setMsg('')
    try {
      await api.setAccess(u.id, m, level || null)
      setData(data.map((x) => x.id !== u.id ? x : { ...x, rows: [...x.rows.filter((r) => r.module !== m), ...(level ? [{ module: m, level }] : [])] }))
      if (u.id === me.id) refresh()
    } catch (e) { setMsg(e.message) }
  }
  const patch = async (u, p, confirmText) => {
    setMsg('')
    if (confirmText && !(await ask(confirmText, { yesNo: true }))) return
    try {
      await api.updateProfile(u.id, p)
      setData(data.map((x) => (x.id === u.id ? { ...x, ...p } : x)))
    } catch (e) { setMsg(/Master|aik active/.test(e.message) ? 'At least one active Master Admin is required' : e.message) }
  }
  const quick = async (u, m) => { for (const x of MODS) if (x[0] === m) await change(u, m, 'manager') }
  const ql = q.toLowerCase()
  const rows = data.filter((u) => u.status !== 'pending' && (!ql || [u.full_name, u.email].some((x) => (x || '').toLowerCase().includes(ql))))

  return (
    <>
      <div className="phead">
        <h1>Users &amp; Access <span className="pill">Master Admin</span></h1>
        <div className="row"><button className="secondary" onClick={() => setNs(true)}>Notification settings</button><button className="primary" onClick={() => setInvite(true)}>Invite user</button></div>
      </div>
      {ns && <NotifySettings onClose={() => setNs(false)} onSaved={() => { setNs(false); setOk('Notification settings saved.') }} />}
      {ok && <div className="alert good">{ok}</div>}
      {pending.length > 0 && (
        <>
          <h2>New account requests ({pending.length})</h2>
          <div className="reqs">{pending.map((u) => <Request key={u.id} u={u} users={data} onApprove={approve} onReject={reject} />)}</div>
        </>
      )}
      <p className="muted" style={{ marginTop: 0 }}>
        Give each person exactly the access you want on each module. A module can have any number of Managers / Admins. Every change is recorded in the audit log.
      </p>
      <div className="legend">
        <span><b>View</b> — read only</span>
        <span><b>User</b> — own work (in CRM: own leads)</span>
        <span><b>Manager</b> — all data in the module + assign</span>
        <span><b>Admin</b> — manager + module settings</span>
        <span><span className="pill">Master</span> — everything + grants access</span>
      </div>
      <div className="filters">
        <input className="search" placeholder="Search name…" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="muted small">New people can sign up from the login page (you approve them here), or use “+ Invite user”.</span>
      </div>
      {msg && <Err msg={msg} />}
      <div className="tablewrap">
        <table className="tbl acc">
          <thead>
            <tr>
              <th>User</th><th>Status</th><th>Master</th><th>Active</th>
              {MODS.map(([m, label, hint]) => <th key={m} title={hint}>{label}{!READY.includes(m) && <span className="muted"> ·soon</span>}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id} className={u.active ? '' : 'off'}>
                <td><b>{u.full_name || '—'}</b>{u.id === me.id && <span className="muted small"> (you)</span>}<div className="muted small">{u.email || ''}</div>
                  {u.email && <button className="link small" onClick={() => sendReset(u)}>Send password reset</button>}</td>
                <td><span className={'st ' + (u.status || 'approved')}>{u.status || 'approved'}</span>
                  {u.status === 'rejected' && <button className="link small" onClick={() => approve(u, {})}>Approve</button>}</td>
                <td><input type="checkbox" checked={!!u.is_master}
                  onChange={(e) => patch(u, { is_master: e.target.checked }, e.target.checked ? `Make ${u.full_name} a Master Admin? They will have access to everything.` : null)} /></td>
                <td><input type="checkbox" checked={!!u.active}
                  onChange={(e) => patch(u, { active: e.target.checked }, e.target.checked ? null : `Deactivate ${u.full_name}? They can still log in but will not see anything.`)} /></td>
                {MODS.map(([m]) => {
                  const v = u.is_master ? 'admin' : levelOf(u, m)
                  return (
                    <td key={m}>
                      <select className={'l' + (LN[v] || 0)} value={v} disabled={u.is_master} onChange={(e) => change(u, m, e.target.value)}
                        onDoubleClick={() => quick(u, m)}>
                        {LEVELS.map(([lv, label]) => <option key={lv} value={lv}>{label}</option>)}
                      </select>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {invite && <InviteForm onClose={() => setInvite(false)} onDone={(e) => { setInvite(false); setOk(`Invitation sent to ${e}. They will get an email to set their password.`); refresh() }} />}
      <p className="muted small">Modules marked "·soon" are still being built — you can grant access now and it will apply as soon as the module goes live.</p>
    </>
  )
}

function Request({ u, users, onApprove, onReject }) {
  const [picks, setPicks] = useState({})
  const [busy, setBusy] = useState(false)
  const copyFrom = (id) => {
    const src = users.find((x) => x.id === id)
    if (src) setPicks(Object.fromEntries(src.rows.map((r) => [r.module, r.level])))
  }
  const others = users.filter((x) => x.status === 'approved' && !x.is_master && x.rows.length)
  return (
    <div className="req">
      <div><b>{u.full_name}</b> <span className="muted small">{u.email} · requested {fmtDT(u.requested_at || u.created_at)}</span></div>
      <div className="acc-row">
        {MODS.filter(([m]) => READY.includes(m)).map(([m, label]) => (
          <label key={m}>{label}
            <select value={picks[m] || ''} onChange={(e) => setPicks({ ...picks, [m]: e.target.value })}>
              {LEVELS.map(([lv, l]) => <option key={lv} value={lv}>{l}</option>)}
            </select>
          </label>
        ))}
        {others.length > 0 && (
          <label>Copy access from
            <select value="" onChange={(e) => copyFrom(e.target.value)}>
              <option value="">—</option>
              {others.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="row">
        <button className="primary small" disabled={busy} onClick={async () => { setBusy(true); await onApprove(u, picks); setBusy(false) }}>Approve{Object.values(picks).some(Boolean) ? ' with this access' : ''}</button>
        <button className="ghost small" onClick={() => onReject(u)}>Reject</button>
        <span className="muted small">You can change access any time in the table below.</span>
      </div>
    </div>
  )
}

function InviteForm({ onClose, onDone }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [picks, setPicks] = useState({})
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async (e) => {
    e.preventDefault()
    setBusy(true); setErr('')
    try {
      await api.inviteUser({ full_name: name.trim(), email: email.trim(), access: Object.entries(picks).filter(([, v]) => v).map(([module, level]) => ({ module, level })) })
      onDone(email.trim())
    } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <Modal title="Invite a user" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>Full name<input value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></label>
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <fieldset>
          <legend>Access (optional — can be changed later)</legend>
          <div className="grid3">
            {MODS.map(([m, label]) => (
              <label key={m}>{label}{!READY.includes(m) && <span className="muted"> ·soon</span>}
                <select value={picks[m] || ''} onChange={(e) => setPicks({ ...picks, [m]: e.target.value })}>
                  {LEVELS.map(([lv, l]) => <option key={lv} value={lv}>{l}</option>)}
                </select>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="muted small" style={{ margin: 0 }}>They will get an email with a link to set their own password. Invited users are approved automatically.</p>
        {err && <Err msg={err} />}
        <div className="actions">
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>{busy ? 'Sending…' : 'Send invitation'}</button>
        </div>
      </form>
    </Modal>
  )
}

// Who gets a bell notification when something is done in the ERP
const NMODS = [['crm', 'CRM, quotations, tenders'], ['sales', 'Sales orders, challans, invoices'], ['store', 'Store, stock, gate passes'], ['purchase', 'Purchase, suppliers, bills'], ['import', 'Import'],
  ['accounts', 'Cash, receipts, claims, ledger'], ['hr', 'Employees, advances, documents'], ['payroll', 'Payroll'], ['projects', 'Projects, guarantees'], ['cms', 'Client Management'],
  ['service', 'Service (old)'], ['assets', 'Assets'], ['documents', 'Documents'], ['admin', 'Users and access']]
function NotifySettings({ onClose, onSaved }) {
  const { data } = useLoad(() => api.notifySettings())
  const [v, setV] = useState(null)
  const [err, setErr] = useState('')
  const S = v || data
  if (!S) return <Modal title="Notification settings" onClose={onClose}><Loading /></Modal>
  const mods = S.modules || {}
  const save = async () => { setErr(''); try { await api.saveNotifySettings(S); onSaved() } catch (e) { setErr(e.message) } }
  return (
    <Modal title="Notification settings" onClose={onClose}>
      <div className="form">
        <label className="chk"><input type="checkbox" checked={S.masters !== false} onChange={(e) => setV({ ...S, masters: e.target.checked })} /> Master Admins get a notification for every action (add, change, approve, cancel)</label>
        <label className="chk"><input type="checkbox" checked={S.people !== false} onChange={(e) => setV({ ...S, people: e.target.checked })} /> The relevant person also gets it (lead owner, project manager, technician, claimant, the employee, the maker of the record)</label>
        <label className="chk"><input type="checkbox" checked={S.team !== false} onChange={(e) => setV({ ...S, team: e.target.checked })} /> The module team gets every NEW record (e.g. a client or complaint added by the Master Admin reaches the Client Management team)</label>
        <h2 style={{ marginTop: 10 }}>Modules</h2>
        <div className="checklist">{NMODS.map(([k, l]) => <label key={k} className="chk"><input type="checkbox" checked={mods[k] !== false} onChange={(e) => setV({ ...S, modules: { ...mods, [k]: e.target.checked } })} /> {l}</label>)}</div>
        <p className="small muted">Approvals, payments due, expiry and deadline alerts are always sent. Several changes to the same record within 10 minutes come as one notification.</p>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" onClick={save}>Save</button></div>
      </div>
    </Modal>
  )
}
