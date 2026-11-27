import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../api'
import { useApp } from '../../App'
import { useLoad, Loading, Err, Modal } from '../../components/ui'
import { fmtDT, fmtDate, telLink, today } from '../../lib/util'
import { useCmBase, ComplaintForm, PaymentForm, CST, PRI, downloadCSV, monthStart, warranty, n0, onlineChannels } from './common'

const age = (c) => {
  const end = c.resolved_at ? new Date(c.resolved_at) : new Date()
  const h = Math.max(0, Math.round((end - new Date(c.opened_at)) / 3600000))
  return h < 24 ? h + ' h' : Math.floor(h / 24) + ' d ' + (h % 24) + ' h'
}
const invState = (c, due) => (!c.bill ? null : due[c.bill.id] > 0 ? ['Unpaid', 'red'] : ['Paid', 'green'])

export default function CmComplaints() {
  const { lvl, refresh } = useApp()
  const { settings, staff } = useCmBase()
  const { data, err } = useLoad(() => api.cmComplaints())
  const { data: clients } = useLoad(() => api.cmClients())
  const { data: due } = useLoad(() => api.cmBillStatus())
  const [st, setSt] = useState('open')
  const [sf, setSf] = useState('')
  const [sys, setSys] = useState('')
  const [q, setQ] = useState('')
  const [form, setForm] = useState(false)
  const [open, setOpen] = useState(null)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!data || !clients || !due) return <Loading />
  const m0 = monthStart().slice(0, 7), t0 = today()
  const isOpen = (c) => ['new', 'in_progress'].includes(c.status)
  const ql = q.toLowerCase().trim(), qd = ql.replace(/\D/g, '')
  const rows = data.filter((c) => (st === 'open' ? isOpen(c) : st === 'unpaid' ? c.bill && due[c.bill.id] > 0 : !st || c.status === st) && (!sf || String(c.staff_id) === sf) && (!sys || c.system?.system_type === sys) &&
    (!ql || [c.complaint_no, c.description, c.client?.name, c.client?.app_id, c.contact_person, c.client?.area, c.category, c.parts].some((x) => x && String(x).toLowerCase().includes(ql)) || (qd.length >= 4 && (c.contact_no || '').replace(/\D/g, '').includes(qd))))
  const month = data.filter((c) => c.opened_at.slice(0, 7) === m0)
  const doneM = month.filter((c) => c.status === 'done')
  const avg = doneM.length ? Math.round(doneM.reduce((a, c) => a + (new Date(c.resolved_at) - new Date(c.opened_at)) / 3600000, 0) / doneM.length) : null
  const late = data.filter((c) => isOpen(c) && (Date.now() - new Date(c.opened_at)) / 3600000 > 24)
  const invM = data.filter((c) => c.bill && (c.resolved_at || '').slice(0, 7) === m0)
  const unpaid = data.filter((c) => c.bill && due[c.bill.id] > 0)
  const load = staff.filter((s) => s.active).map((s) => [s, data.filter((c) => isOpen(c) && c.staff_id === s.id).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1])
  const sysTypes = [...new Set(data.map((c) => c.system?.system_type).filter(Boolean))].sort()
  return (
    <>
      <div className="phead">
        <div><h1>Complaints</h1><p className="sub">Site, system and warranty, technician, parts changed, invoice and payment in one place</p></div>
        <div className="btnrow">
          <button className="ghost" onClick={() => downloadCSV('complaints', rows, [['ID', 'complaint_no'], ['Date', (c) => fmtDT(c.opened_at)], ['App ID', (c) => c.client?.app_id], ['Site address', (c) => c.client?.name], ['Contact person', 'contact_person'], ['Contact no', 'contact_no'], ['System', (c) => c.system?.system_type], ['Installed', (c) => c.system?.install_date], ['Category', 'category'], ['Complaint', 'description'], ['Technician', (c) => c.staff?.name], ['Status', (c) => CST[c.status][0]], ['Work done', 'resolution'], ['Equipment changed', (c) => (c.equipment_changed ? 'Yes' : 'No')], ['Parts', 'parts'], ['Invoice', (c) => c.bill?.bill_no], ['Amount', 'charge'], ['Paid', (c) => (c.bill ? (due[c.bill.id] > 0 ? 'No' : 'Yes') : '')]])}>Export to Excel</button>
          {lvl('cms') >= 2 && <button className="primary" onClick={() => setForm(true)}>New complaint</button>}
        </div>
      </div>
      {msg && <div className="alert good">{msg}</div>}
      <div className="kpis">
        <button className={'kpi' + (data.some((c) => c.status === 'new') ? ' bad' : '')} onClick={() => setSt('new')}><span className="kl">Not assigned</span><span className="kv">{data.filter((c) => c.status === 'new').length}</span><span className="ks">Waiting for a technician</span></button>
        <button className="kpi warn" onClick={() => setSt('in_progress')}><span className="kl">In progress</span><span className="kv">{data.filter((c) => c.status === 'in_progress').length}</span><span className="ks">{late.length} open for more than 24 h</span></button>
        <button className="kpi good" onClick={() => setSt('done')}><span className="kl">Done today</span><span className="kv">{data.filter((c) => c.status === 'done' && (c.resolved_at || '').slice(0, 10) === t0).length}</span><span className="ks">{doneM.length} this month · avg {avg == null ? '—' : avg + ' h'}</span></button>
        <div className="kpi"><span className="kl">Invoiced this month</span><span className="kv">Rs {n0(invM.reduce((a, c) => a + Number(c.charge || 0), 0))}</span><span className="ks">{invM.length} invoices · {data.filter((c) => c.equipment_changed && (c.resolved_at || '').slice(0, 7) === m0).length} with parts changed</span></div>
        <button className={'kpi' + (unpaid.length ? ' bad' : '')} onClick={() => setSt('unpaid')}><span className="kl">Invoices unpaid</span><span className="kv">{unpaid.length}</span><span className="ks">Rs {n0(unpaid.reduce((a, c) => a + due[c.bill.id], 0))}</span></button>
      </div>
      {load.length > 0 && <div className="legend">Open with: {load.map(([s, n]) => <button key={s.id} className={'tagbtn' + (sf === String(s.id) ? ' on' : '')} onClick={() => setSf(sf === String(s.id) ? '' : String(s.id))}>{s.name} {n}</button>)}</div>}
      <div className="filters">
        <input className="search" placeholder="Search ID, site address, contact, App ID, number" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={st} onChange={(e) => setSt(e.target.value)}><option value="open">Open (pending + in progress)</option>{Object.entries(CST).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}<option value="unpaid">Invoice unpaid</option><option value="">All</option></select>
        <select value={sf} onChange={(e) => setSf(e.target.value)}><option value="">All technicians</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <select value={sys} onChange={(e) => setSys(e.target.value)}><option value="">All systems</option>{sysTypes.map((s) => <option key={s}>{s}</option>)}</select>
        <span className="muted small">{rows.length} shown</span>
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>ID</th><th>Site address</th><th>System</th><th>Complaint</th><th>Technician</th><th>Invoice</th><th>Status</th></tr></thead>
          <tbody>
            {rows.slice(0, 400).map((c) => { const w = c.system && warranty(c.system, c.opened_at.slice(0, 10)), inv = invState(c, due); return (
              <tr key={c.id} onClick={() => setOpen(c)}>
                <td className="mono"><b>{c.complaint_no}</b><div className="muted small">{fmtDT(c.opened_at)}</div></td>
                <td><b>{c.client?.name}</b><div className="muted small">{[c.contact_person, c.contact_no].filter(Boolean).join(' · ')}</div></td>
                <td>{c.system ? <>{c.system.system_type}<div><span className={'chip ' + (w.ok ? 'green' : 'gray')}>{w.ok ? 'In warranty' : 'Out of warranty'}</span></div></> : <span className="muted">—</span>}</td>
                <td>{c.priority !== 'normal' && <span className={'chip ' + PRI[c.priority][1]} style={{ marginRight: 6 }}>{PRI[c.priority][0]}</span>}{c.description}{c.parts && <div className="muted small">Changed: {c.parts}</div>}</td>
                <td>{c.staff?.name || <span className="muted">—</span>}<div className={'small' + (isOpen(c) && (Date.now() - new Date(c.opened_at)) / 3600000 > 24 ? ' bad' : ' muted')}>{age(c)}</div></td>
                <td className="nowrap">{inv ? <><span className="mono">Rs {n0(c.charge)}</span><div><span className={'chip ' + inv[1]}>{inv[0]}</span></div></> : c.status === 'done' ? <span className="muted small">No charge</span> : ''}</td>
                <td><span className={'chip ' + CST[c.status][1]}>{CST[c.status][0]}</span></td>
              </tr>) })}
            {rows.length === 0 && <tr><td colSpan="7" className="muted pad">No complaints here.</td></tr>}
          </tbody>
        </table>
      </div>
      {form && <ComplaintForm clients={clients} settings={settings} staff={staff} onClose={() => setForm(false)} onSaved={() => { setForm(false); setMsg('Complaint registered.'); setSt('open'); refresh() }} />}
      {open && <ComplaintView c={open} due={due} clients={clients} settings={settings} staff={staff} onClose={() => setOpen(null)} onDone={(m) => { setOpen(null); setMsg(m); refresh() }} />}
    </>
  )
}

export function ComplaintView({ c, due, clients, settings, staff, onClose, onDone }) {
  const { lvl } = useApp()
  const { data: log } = useLoad(() => api.cmComplaintLog(c.id), [c.id])
  const client = (clients || []).find((x) => x.id === c.client_id)
  const systems = (client?.systems || []).filter((x) => x.active !== false || x.id === c.system_id)
  const w = c.system ? warranty(c.system, c.opened_at.slice(0, 10)) : null
  const [mode, setMode] = useState('')
  const [e, setE] = useState({ contact_person: c.contact_person || '', contact_no: c.contact_no || '', system_id: c.system_id ? String(c.system_id) : '' })
  const [sid, setSid] = useState(c.staff_id ? String(c.staff_id) : '')
  const [cl, setCl] = useState({ note: '', staff_id: c.staff_id ? String(c.staff_id) : '', equipment_changed: false, parts: '', charge: w?.ok ? '0' : '', pay: 'none', channel: '', reference: '' })
  const [note, setNote] = useState('')
  const [paying, setPaying] = useState(false)
  const [err, setErr] = useState('')
  const open = ['new', 'in_progress'].includes(c.status)
  const [photo, setPhoto] = useState(null)
  const addPhoto = async (file) => { const path = await api.uploadCmPhoto(file); await api.cmComplaintPhoto(c.id, path) }
  const act = async (a, p, m) => { setErr(''); try { await api.cmComplaintAction(c.id, a, p); if (a === 'done' && photo) { try { await addPhoto(photo) } catch (x) { m += ' Photo not saved: ' + x.message } } onDone(m) } catch (x) { setErr(x.message) } }
  const openPhoto = async (path) => { try { window.open(await api.cmPhotoUrl(path), '_blank', 'noopener') } catch (x) { setErr(x.message) } }
  const payObj = () => (cl.pay === 'none' ? null : { mode: cl.pay, channel: cl.channel, reference: cl.reference })
  const unpaid = c.bill && due?.[c.bill.id] > 0
  return (
    <Modal title={'Complaint ' + c.complaint_no} onClose={onClose} wide>
      <div className="cols2">
        <div>
          <p style={{ marginTop: 0 }}><span className={'chip ' + CST[c.status][1]}>{CST[c.status][0]}</span> <span className={'chip ' + PRI[c.priority][1]}>{PRI[c.priority][0]}</span> <span className="muted small">{fmtDT(c.opened_at)} · {open ? 'open for' : 'took'} {age(c)}</span></p>
          <p><b>{c.description}</b>{c.category && <><br /><span className="muted small">{c.category}</span></>}</p>
          <dl className="dl">
            <dt>Site address</dt><dd><Link to={'/cm-clients/' + c.client_id}>{c.client?.name}</Link>{c.client?.app_id && <span className="muted small"> · {c.client.app_id}</span>}</dd>
            <dt>Contact person</dt><dd>{c.contact_person || '—'}</dd>
            <dt>Contact no</dt><dd>{c.contact_no ? <a href={telLink(c.contact_no)}>{c.contact_no}</a> : '—'}</dd>
            <dt>System</dt><dd>{c.system ? <>{c.system.system_type}{c.system.install_date && <span className="muted small"> · installed {fmtDate(c.system.install_date)}</span>}<br /><span className={'chip ' + w.cls}>{w.label}</span></> : '—'}</dd>
            <dt>Technician</dt><dd>{c.staff?.name || '—'}</dd>
            {c.resolution && <><dt>{c.status === 'done' ? 'Work done' : 'Reason'}</dt><dd>{c.resolution}</dd></>}
            {c.status === 'done' && <><dt>Equipment changed</dt><dd>{c.equipment_changed ? <><b>Yes</b> · {c.parts}</> : 'No'}</dd></>}
            {(c.photos || []).length > 0 && <><dt>Photos</dt><dd>{c.photos.map((ph, i) => <button key={i} type="button" className="link small" onClick={() => openPhoto(ph)}>Photo {i + 1} </button>)}</dd></>}
            {c.status === 'done' && <><dt>Invoice</dt><dd>{c.bill ? <><span className="mono">{c.bill.bill_no}</span> · Rs {n0(c.bill.amount)} <span className={'chip ' + (unpaid ? 'red' : 'green')}>{unpaid ? 'Unpaid Rs ' + n0(due[c.bill.id]) : 'Paid'}</span></> : 'No charge'}</dd></>}
          </dl>
        </div>
        <div>
          <h2>History</h2>
          <ul className="timeline">
            {(log || []).map((l) => <li key={l.id}><span className="ti">{l.action}</span><div>{l.note}<div className="muted small">{fmtDT(l.at)} · {l.who?.full_name || ''}</div></div></li>)}
          </ul>
        </div>
      </div>
      {lvl('cms') >= 2 && (
        <div className="form" style={{ marginTop: 14 }}>
          {!mode && <label className="btn ghost small" style={{ width: 'fit-content' }}>Add photo<input type="file" accept="image/*" capture="environment" hidden onChange={async (x) => { const f = x.target.files[0]; if (!f) return; try { await addPhoto(f); onDone('Photo added to complaint ' + c.complaint_no + '.') } catch (e2) { setErr(e2.message) } }} /></label>}
          {open && !mode && <div className="actions" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
            <button className="primary" onClick={() => setMode('close')}>Close complaint</button>
            <button className="ghost" onClick={() => setMode('assign')}>{c.staff_id ? 'Change technician' : 'Assign technician'}</button>
            <button className="ghost" onClick={() => setMode('edit')}>Edit contact or system</button>
            <button className="ghost" onClick={() => setMode('note')}>Add note</button>
            <button className="ghost" onClick={() => setMode('cancel')}>Cancel complaint</button>
          </div>}
          {!open && !mode && <div className="actions" style={{ justifyContent: 'flex-start' }}>
            {c.status === 'done' && !c.bill && <button className="primary" onClick={() => setMode('invoice')}>Make invoice</button>}
            {unpaid && <button className="primary" onClick={() => setPaying(true)}>Record payment</button>}
            <button className="ghost" onClick={() => setMode('note')}>Add note</button>
            {lvl('cms') >= 3 && <button className="ghost" onClick={() => setMode('reopen')}>Reopen</button>}
          </div>}
          {mode === 'assign' && <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
            <label style={{ flex: 1 }}>Technician<select value={sid} onChange={(x) => setSid(x.target.value)}><option value="">Select</option>{staff.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}{s.role ? ' · ' + s.role : ''}</option>)}</select></label>
            <button className="primary" onClick={() => act('assign', { staff_id: sid }, 'Technician assigned.')}>Assign</button><button className="ghost" onClick={() => setMode('')}>Back</button>
          </div>}
          {mode === 'edit' && <>
            <div className="grid3">
              <label>Contact person<input value={e.contact_person} onChange={(x) => setE({ ...e, contact_person: x.target.value })} /></label>
              <label>Contact no<input value={e.contact_no} onChange={(x) => setE({ ...e, contact_no: x.target.value })} /></label>
              <label>System<select value={e.system_id} onChange={(x) => setE({ ...e, system_id: x.target.value })}><option value="">Not chosen</option>{systems.map((s) => <option key={s.id} value={s.id}>{s.system_type}{s.install_date ? ' · ' + fmtDate(s.install_date) : ''}</option>)}</select></label>
            </div>
            <div className="actions"><button className="ghost" onClick={() => setMode('')}>Back</button><button className="primary" onClick={() => act('update', e, 'Complaint updated.')}>Save</button></div>
          </>}
          {mode === 'close' && <>
            <h2 style={{ margin: 0 }}>Close complaint</h2>
            <div className="cols2">
              <label>Attended by<select value={cl.staff_id} onChange={(x) => setCl({ ...cl, staff_id: x.target.value })}><option value="">Select technician</option>{staff.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              <label>Work done<input value={cl.note} onChange={(x) => setCl({ ...cl, note: x.target.value })} placeholder="e.g. Board replaced and tested" autoFocus /></label>
            </div>
            <div className="lbl">Equipment changed?</div>
            <div className="seg">{[[false, 'No'], [true, 'Yes']].map(([v, l]) => <button type="button" key={l} className={cl.equipment_changed === v ? 'on' : ''} onClick={() => setCl({ ...cl, equipment_changed: v })}>{l}</button>)}</div>
            {cl.equipment_changed && <label>What was changed<input value={cl.parts} onChange={(x) => setCl({ ...cl, parts: x.target.value })} placeholder="e.g. D5 control card x1, Remote x2" /></label>}
            <div className="cols2">
              <label>Invoice amount (Rs){w?.ok && <span className="muted small"> · system is in warranty</span>}<input type="number" min="0" step="any" value={cl.charge} onChange={(x) => setCl({ ...cl, charge: x.target.value })} placeholder="0 = no charge" /></label>
              {Number(cl.charge) > 0 && <label>Payment<select value={cl.pay} onChange={(x) => setCl({ ...cl, pay: x.target.value })}><option value="none">Not paid yet (stays in Recovery)</option><option value="cash">Paid in cash now</option><option value="online">Paid online now</option></select></label>}
            </div>
            <label>Photo of the work (optional)<input type="file" accept="image/*" capture="environment" onChange={(x) => setPhoto(x.target.files[0] || null)} /></label>
            {Number(cl.charge) > 0 && cl.pay === 'online' && <div className="cols2">
              <label>Received through<select value={cl.channel} onChange={(x) => setCl({ ...cl, channel: x.target.value })}><option value="">Select</option>{onlineChannels(settings).map((ch) => <option key={ch}>{ch}</option>)}</select></label>
              <label>Transaction / reference no.<input value={cl.reference} onChange={(x) => setCl({ ...cl, reference: x.target.value })} /></label>
            </div>}
            <div className="actions"><button className="ghost" onClick={() => setMode('')}>Back</button>
              <button className="primary" onClick={() => act('done', { note: cl.note, staff_id: cl.staff_id, equipment_changed: cl.equipment_changed, parts: cl.parts, charge: Number(cl.charge || 0), pay: payObj() }, `Complaint ${c.complaint_no} closed${Number(cl.charge) > 0 ? ' with invoice of Rs ' + n0(cl.charge) : ''}.`)}>Close complaint</button></div>
          </>}
          {mode === 'invoice' && <>
            <div className="cols2">
              <label>Invoice amount (Rs)<input type="number" min="1" step="any" value={cl.charge} onChange={(x) => setCl({ ...cl, charge: x.target.value })} autoFocus /></label>
              <label>Payment<select value={cl.pay} onChange={(x) => setCl({ ...cl, pay: x.target.value })}><option value="none">Not paid yet</option><option value="cash">Paid in cash now</option><option value="online">Paid online now</option></select></label>
            </div>
            {cl.pay === 'online' && <div className="cols2">
              <label>Received through<select value={cl.channel} onChange={(x) => setCl({ ...cl, channel: x.target.value })}><option value="">Select</option>{onlineChannels(settings).map((ch) => <option key={ch}>{ch}</option>)}</select></label>
              <label>Transaction / reference no.<input value={cl.reference} onChange={(x) => setCl({ ...cl, reference: x.target.value })} /></label>
            </div>}
            <div className="actions"><button className="ghost" onClick={() => setMode('')}>Back</button><button className="primary" onClick={() => act('invoice', { charge: Number(cl.charge || 0), pay: payObj() }, 'Invoice made.')}>Make invoice</button></div>
          </>}
          {['note', 'cancel', 'reopen'].includes(mode) && <>
            <label>{mode === 'note' ? 'Note' : mode === 'cancel' ? 'Reason for cancelling' : 'Why reopen'}<input value={note} onChange={(x) => setNote(x.target.value)} autoFocus /></label>
            <div className="actions"><button className="ghost" onClick={() => setMode('')}>Back</button>
              <button className="primary" onClick={() => act(mode, { note }, { note: 'Note added.', cancel: 'Complaint cancelled.', reopen: 'Complaint reopened.' }[mode])}>{{ note: 'Add note', cancel: 'Cancel complaint', reopen: 'Reopen' }[mode]}</button></div>
          </>}
          <div className="err" hidden={!err}>{err}</div>
        </div>
      )}
      {paying && client && <PaymentForm client={client} settings={settings} staff={staff} onClose={() => setPaying(false)} onSaved={(id, m) => { setPaying(false); onDone(m) }} />}
    </Modal>
  )
}
