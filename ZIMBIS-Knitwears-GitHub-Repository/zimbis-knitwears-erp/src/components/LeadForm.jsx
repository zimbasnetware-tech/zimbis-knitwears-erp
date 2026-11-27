import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { Modal, Err } from './ui'
import { PRIORITIES, toLocalInput, tomorrowAt11, normPhone } from '../lib/util'

const empty = { full_name: '', mobile: '', whatsapp: '', email: '', designation: '', house_no: '', street: '', area: '', city: 'Lahore' }

export default function LeadForm({ onClose, onSaved }) {
  const { lk, me, isMgr } = useApp()
  const [c, setC] = useState(empty)
  const [found, setFound] = useState(null)
  const [companyName, setCompanyName] = useState('')
  const [companyType, setCompanyType] = useState('')
  const [l, setL] = useState({
    title: '', category_id: '', source_id: '', source_detail: '', requirement: '', est_value: '',
    priority: 'normal', assigned_to: me.id, expected_close: '', tender_no: '', tender_deadline: '',
  })
  const [fu, setFu] = useState(toLocalInput(tomorrowAt11()))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const setCF = (k) => (e) => setC({ ...c, [k]: e.target.value })
  const setLF = (k) => (e) => setL({ ...l, [k]: e.target.value })
  const isTender = lk.sources.find((s) => String(s.id) === String(l.source_id))?.name === 'Tender'

  const checkPhone = async () => {
    setFound(null)
    if (normPhone(c.mobile).length !== 10) return
    const x = await api.findContactByPhone(c.mobile)
    if (x) setFound(x)
  }

  const save = async (e) => {
    e.preventDefault()
    setErr('')
    if (!found && !c.full_name.trim()) return setErr('Please enter the contact name')
    setBusy(true)
    try {
      const lead = {
        title: l.title.trim(),
        category_id: l.category_id ? Number(l.category_id) : null,
        source_id: l.source_id ? Number(l.source_id) : null,
        source_detail: l.source_detail || null,
        requirement: l.requirement || null,
        est_value: l.est_value ? Number(l.est_value) : null,
        priority: l.priority,
        assigned_to: l.assigned_to || me.id,
        expected_close: l.expected_close || null,
        city: found?.city || c.city || null,
        tender_no: isTender ? l.tender_no || null : null,
        tender_deadline: isTender && l.tender_deadline ? new Date(l.tender_deadline).toISOString() : null,
      }
      const id = await api.createLead({
        contact: found ? { id: found.id } : { ...c, whatsapp: c.whatsapp || c.mobile },
        company: found ? { id: found.company_id } : companyName.trim() ? { name: companyName.trim(), type: companyType } : null,
        lead,
        firstFollowup: fu ? new Date(fu).toISOString() : null,
      })
      onSaved(id)
    } catch (x) {
      setErr(x.message.includes('contacts_mobile_unique') ? 'This mobile number already exists' : x.message)
      setBusy(false)
    }
  }

  return (
    <Modal title="New Lead" onClose={onClose} wide>
      <form onSubmit={save} className="form">
        <fieldset>
          <legend>1 · Client / Contact</legend>
          <div className="grid3">
            <label>Mobile *<input value={c.mobile} onChange={setCF('mobile')} onBlur={checkPhone} placeholder="0300-1234567" required /></label>
            {!found && <label>Name *<input value={c.full_name} onChange={setCF('full_name')} /></label>}
            {!found && <label>WhatsApp<input value={c.whatsapp} onChange={setCF('whatsapp')} placeholder="same as mobile" /></label>}
          </div>
          {found ? (
            <div className="found">Already exists: <b>{found.full_name}</b>{found.company ? ` — ${found.company.name}` : ''}. The new lead will be linked to this contact (no duplicate).
              <button type="button" className="link" onClick={() => { setFound(null); setC({ ...c, mobile: '' }) }}>change</button></div>
          ) : (
            <>
              <div className="grid3">
                <label>Email<input type="email" value={c.email} onChange={setCF('email')} /></label>
                <label>Designation<input value={c.designation} onChange={setCF('designation')} /></label>
                <label>Company / Organisation<input value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="leave blank for individual" /></label>
              </div>
              <div className="grid4">
                <label>House / Plot no.<input value={c.house_no} onChange={setCF('house_no')} /></label>
                <label>Street<input value={c.street} onChange={setCF('street')} /></label>
                <label>Area / Block<input value={c.area} onChange={setCF('area')} /></label>
                <label>City<input value={c.city} onChange={setCF('city')} /></label>
              </div>
              {companyName && (
                <label className="half">Company type
                  <select value={companyType} onChange={(e) => setCompanyType(e.target.value)}>
                    <option value="">—</option>
                    {['Airport', 'Mall', 'Hospital', 'Housing Society', 'Hotel', 'Factory', 'Warehouse', 'Commercial', 'Govt', 'Residential', 'Other'].map((t) => <option key={t}>{t}</option>)}
                  </select>
                </label>
              )}
            </>
          )}
        </fieldset>

        <fieldset>
          <legend>2 · Requirement</legend>
          <label>Lead title *<input value={l.title} onChange={setLF('title')} placeholder="e.g. Boom barrier — DHA Phase 6 main gate" required /></label>
          <div className="grid3">
            <label>Product / Service<select value={l.category_id} onChange={setLF('category_id')}><option value="">—</option>{lk.categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
            <label>Source *<select value={l.source_id} onChange={setLF('source_id')} required><option value="">—</option>{lk.sources.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
            <label>Source detail<input value={l.source_detail} onChange={setLF('source_detail')} placeholder="campaign / referrer" /></label>
          </div>
          {isTender && (
            <div className="grid3">
              <label>Tender no.<input value={l.tender_no} onChange={setLF('tender_no')} /></label>
              <label>Tender deadline<input type="datetime-local" value={l.tender_deadline} onChange={setLF('tender_deadline')} /></label>
            </div>
          )}
          <label>Details<textarea rows="2" value={l.requirement} onChange={setLF('requirement')} /></label>
          <div className="grid4">
            <label>Estimated value (Rs)<input type="number" min="0" value={l.est_value} onChange={setLF('est_value')} /></label>
            <label>Priority<select value={l.priority} onChange={setLF('priority')}>{PRIORITIES.map((p) => <option key={p.v} value={p.v}>{p.label}</option>)}</select></label>
            <label>Expected close<input type="date" value={l.expected_close} onChange={setLF('expected_close')} /></label>
            <label>Assigned to
              <select value={l.assigned_to} onChange={setLF('assigned_to')} disabled={!isMgr}>
                {lk.users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
              </select>
            </label>
          </div>
        </fieldset>

        <fieldset>
          <legend>3 · First follow-up</legend>
          <label className="half">When<input type="datetime-local" value={fu} onChange={(e) => setFu(e.target.value)} /></label>
        </fieldset>

        <Err msg={err} />
        <div className="actions">
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>{busy ? 'Save…' : 'Save lead'}</button>
        </div>
      </form>
    </Modal>
  )
}
