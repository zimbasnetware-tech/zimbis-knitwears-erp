import { useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import QuoteForm from '../components/QuoteForm'
import { QSTATUS, quoteState, quoteLabel, rs, money, fmtDate, fmtDT, amountInWords, today } from '../lib/util'

export function QChip({ q }) {
  const [label, color] = QSTATUS[quoteState(q)] || [q.status, 'gray']
  return <span className={'chip ' + color}>{label}</span>
}

export default function Quotations() {
  const { me, lvl } = useApp()
  const nav = useNavigate()
  const { data, err } = useLoad(() => api.listQuotes())
  const [st, setSt] = useState('')
  const [q, setQ] = useState('')
  const [mine, setMine] = useState(false)
  const [form, setForm] = useState(false)
  const [settings, setSettings] = useState(false)
  if (err) return <Err msg={err} />
  if (!data) return <Loading />

  const latest = data.filter((x) => x.status !== 'revised')
  const month = today().slice(0, 7)
  const open = latest.filter((x) => quoteState(x) === 'sent')
  const waiting = latest.filter((x) => x.status === 'pending_approval')
  const accM = latest.filter((x) => x.status === 'accepted' && (x.decided_at || '').slice(0, 7) === month)
  const decided = latest.filter((x) => ['accepted', 'rejected'].includes(x.status))
  const winPct = decided.length ? Math.round((100 * decided.filter((x) => x.status === 'accepted').length) / decided.length) : null
  const sum = (a) => a.reduce((s, x) => s + Number(x.total || 0), 0)

  const ql = q.toLowerCase()
  const rows = data.filter((x) => (st === 'all_versions' ? true : x.status !== 'revised') &&
    (!st || st === 'all_versions' || quoteState(x) === st) && (!mine || x.created_by === me.id) &&
    (!ql || [x.quote_no, x.subject, x.company?.name, x.contact?.full_name, x.lead?.lead_no].some((v) => v && v.toLowerCase().includes(ql))))

  return (
    <>
      <div className="phead">
        <div><h1>Quotations</h1><p className="sub">Priced offers to clients, with approval and revision history</p></div>
        <div className="row">
          {me.is_master && <button className="secondary" onClick={() => setSettings(true)}>Quotation settings</button>}
          {lvl('crm') >= 2 && <button className="primary" onClick={() => setForm(true)}>New quotation</button>}
        </div>
      </div>
      <div className="kpis">
        <button className="kpi" onClick={() => setSt('sent')}><span className="kl">Open (sent)</span><span className="kv">{open.length}</span><span className="ks">{money(sum(open))}</span></button>
        <button className={'kpi' + (waiting.length ? ' warn' : '')} onClick={() => setSt('pending_approval')}><span className="kl">Awaiting approval</span><span className="kv">{waiting.length}</span><span className="ks">{money(sum(waiting))}</span></button>
        <button className="kpi good" onClick={() => setSt('accepted')}><span className="kl">Accepted this month</span><span className="kv">{accM.length}</span><span className="ks">{money(sum(accM))}</span></button>
        <div className="kpi"><span className="kl">Quote win rate</span><span className="kv">{winPct === null ? '—' : winPct + '%'}</span><span className="ks">{decided.length} decided</span></div>
      </div>
      {waiting.length > 0 && lvl('crm') >= 3 && (
        <div className="alert">{waiting.length} quotation{waiting.length > 1 ? 's are' : ' is'} waiting for your approval. <button className="link small" onClick={() => setSt('pending_approval')}>Show</button></div>
      )}
      <div className="filters">
        <input className="search" placeholder="Search number, client, subject, lead" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={st} onChange={(e) => setSt(e.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(QSTATUS).filter(([k]) => k !== 'revised').map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
          <option value="all_versions">All versions (incl. revised)</option>
        </select>
        <label className="chk"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Made by me</label>
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Number</th><th>Client</th><th>Subject</th><th>Date</th><th>Valid until</th><th className="num">Total</th><th>By</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.id} onClick={() => nav('/quotations/' + x.id)}>
                <td><b className="mono">{x.quote_no}</b>{x.revision > 0 && <span className="muted small"> Rev {x.revision}</span>}</td>
                <td>{x.company?.name || x.contact?.full_name || '—'}<div className="muted small">{x.lead?.lead_no}</div></td>
                <td>{x.subject}</td>
                <td>{fmtDate(x.quote_date)}</td>
                <td className={quoteState(x) === 'expired' ? 'bad' : ''}>{fmtDate(x.valid_until)}</td>
                <td className="num mono">{rs(x.total)}</td>
                <td className="muted small">{x.author?.full_name || '—'}</td>
                <td><QChip q={x} /></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan="8" className="muted pad">No quotations found</td></tr>}
          </tbody>
        </table>
      </div>
      {form && <QuoteForm onClose={() => setForm(false)} onSaved={(id) => { setForm(false); nav('/quotations/' + id) }} />}
      {settings && <SettingsForm onClose={() => setSettings(false)} />}
    </>
  )
}

// list block used inside a lead
export function LeadQuotes({ leadId, canAdd }) {
  const nav = useNavigate()
  const { data } = useLoad(() => api.listQuotes(leadId), [leadId])
  const [form, setForm] = useState(false)
  const rows = (data || []).filter((x) => x.status !== 'revised')
  return (
    <section className="card">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <h2 style={{ margin: 0 }}>Quotations</h2>
        {canAdd && <button className="secondary small" onClick={() => setForm(true)}>New quotation</button>}
      </div>
      {!data ? <p className="muted small">Loading</p> : rows.length === 0 ? <p className="muted small" style={{ margin: 0 }}>No quotation yet for this lead.</p> : (
        <ul className="list">
          {rows.map((x) => (
            <li key={x.id} style={{ cursor: 'pointer' }} onClick={() => nav('/quotations/' + x.id)}>
              <span><b className="mono">{quoteLabel(x)}</b> <span className="muted small">{fmtDate(x.quote_date)}</span></span>
              <span className="row"><span className="mono">{rs(x.total)}</span><QChip q={x} /></span>
            </li>
          ))}
        </ul>
      )}
      {form && <QuoteForm leadId={leadId} onClose={() => setForm(false)} onSaved={(id) => { setForm(false); nav('/quotations/' + id) }} />}
    </section>
  )
}

export function QuotationDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const { me, lvl, refresh } = useApp()
  const { data: q, err } = useLoad(() => api.getQuote(id), [id])
  const { data: S } = useLoad(() => api.quoteSettings())
  const [edit, setEdit] = useState(false)
  const [msg, setMsg] = useState('')
  if (err) return <Err msg={err} />
  if (!q || !S) return <Loading />

  const state = quoteState(q)
  const mgr = lvl('crm') >= 3
  const owner = mgr || q.created_by === me.id
  const label = quoteLabel(q)
  const run = async (fn, okMsg) => {
    setMsg('')
    try { const r = await fn(); setMsg(okMsg); if (r?.id && r.id !== q.id) nav('/quotations/' + r.id); else refresh() } catch (e) { setMsg('Error: ' + e.message) }
  }
  const act = (action, okMsg, note) => run(() => api.quoteAction(q.id, action, note), okMsg)
  const withNote = async (title, action, okMsg, required) => {
    const n = await ask(title)
    if (n === null || (required && !n.trim())) return
    act(action, okMsg, n.trim() || null)
  }
  const c = q.company || {}
  const addr = [c.house_no, c.street, c.area, c.city].filter(Boolean).join(', ')
  const draftMark = ['draft', 'pending_approval'].includes(q.status)
  const waText = `${S.company_name} — Quotation ${label}\n${q.subject || ''}\nTotal: ${rs(q.total)} (incl. GST ${q.tax_percent}%)\nValid until: ${fmtDate(q.valid_until)}`

  return (
    <>
      <div className="crumb noprint"><Link to="/quotations">Quotations</Link> / {label}{q.lead && <> · <Link to={'/leads/' + q.lead.id}>{q.lead.lead_no}</Link></>}</div>
      <div className="row noprint" style={{ marginBottom: 12 }}>
        <button className="secondary" onClick={() => window.print()}>Print / Save PDF</button>
        {owner && ['draft', 'pending_approval', 'approved'].includes(q.status) && <button className="secondary" onClick={() => setEdit(true)}>Edit</button>}
        {owner && q.status === 'draft' && q.needs_approval && <button className="primary" onClick={() => act('submit', 'Sent to manager for approval.')}>Submit for approval</button>}
        {mgr && q.status === 'pending_approval' && <>
          <button className="primary" onClick={() => withNote('Approval note (optional)', 'approve', 'Approved.')}>Approve</button>
          <button className="secondary" onClick={() => withNote('What should be changed?', 'return', 'Returned to the sales person.', true)}>Return for changes</button>
        </>}
        {owner && (q.status === 'approved' || (q.status === 'draft' && !q.needs_approval)) &&
          <button className="primary" onClick={async () => { if (await ask(`Mark ${label} as sent to the client? The lead moves to "Quotation Sent".`, { yesNo: true })) act('send', 'Marked as sent. Lead updated.') }}>Mark as sent to client</button>}
        {owner && q.status === 'sent' && <>
          <button className="primary" onClick={() => withNote('Accepted — PO number or note (optional)', 'accept', 'Accepted. The lead is now Won.')}>Client accepted</button>
          <button className="secondary" onClick={() => withNote('Why did the client reject it?', 'reject', 'Marked as rejected.', true)}>Client rejected</button>
        </>}
        {owner && ['approved', 'sent', 'rejected', 'expired'].includes(q.status) && !q.revisions?.some((r) => r.revision > q.revision) &&
          <button className="secondary" onClick={() => withNote('Reason for revision (optional)', 'revise', 'New revision created.')}>Make revision</button>}
        {q.status === 'accepted' && (lvl('sales') >= 2 || lvl('crm') >= 2) && <button className="primary" onClick={async () => { try { const sid = await api.soFromQuote(q.id); nav('/sales/' + sid) } catch (e) { setMsg('Error: ' + e.message) } }}>Sales order</button>}
        {(q.status === 'sent' || q.status === 'approved') && <button className="ghost" onClick={() => { navigator.clipboard?.writeText(waText); setMsg('Summary copied — paste it in WhatsApp with the PDF.') }}>Copy WhatsApp summary</button>}
        {owner && ['draft', 'pending_approval'].includes(q.status) &&
          <button className="ghost danger" onClick={async () => { if (await ask(`Delete draft ${label}?`, { yesNo: true })) { try { await api.deleteQuote(q.id); nav(q.parent_id ? '/quotations/' + q.parent_id : '/quotations') } catch (e) { setMsg('Error: ' + e.message) } } }}>Delete draft</button>}
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'err noprint' : 'alert good noprint'}>{msg}</div>}
      {q.status === 'draft' && q.approval_note && <div className="alert noprint">Returned by manager: {q.approval_note}</div>}
      {q.status === 'draft' && q.needs_approval && <div className="alert noprint">Needs CRM manager approval before it can be sent (discount above {S.approval_discount_pct}% or total above {money(S.approval_amount)}).</div>}

      <div className="qwrap">
        <div className="doc quote">
          {draftMark && <div className="wmark">DRAFT</div>}
          <div className="doc-head qhead">
            <div>
              <div className="doc-brand">{S.company_name?.split(' ')[0]} <span>{S.company_name?.split(' ').slice(1).join(' ')}</span></div>
              <div className="muted small">{S.company_tagline}</div>
              <div className="small qco">{[S.company_address, S.company_phone, S.company_email, S.company_web].filter(Boolean).join(' · ')}{S.company_ntn ? ' · NTN ' + S.company_ntn : ''}</div>
            </div>
            <div className="doc-title">
              <div>QUOTATION</div>
              <b className="mono" style={{ fontSize: 20 }}>{q.quote_no}</b>
              {q.revision > 0 && <span className="small">Revision {q.revision}</span>}
              <span className="noprint"><QChip q={q} /></span>
            </div>
          </div>
          <div className="doc-grid qgrid">
            <div className="wide2"><span>To</span><b>{c.name || q.contact?.full_name || '—'}</b>
              {q.contact?.full_name && c.name && <em>Attn: {q.contact.full_name}{q.contact.designation ? ', ' + q.contact.designation : ''}</em>}
              {addr && <em>{addr}</em>}
              {(q.contact?.mobile || c.phone) && <em>{q.contact?.mobile || c.phone}</em>}
            </div>
            <div><span>Date</span><b>{fmtDate(q.quote_date)}</b></div>
            <div><span>Valid until</span><b className={state === 'expired' ? 'bad' : ''}>{fmtDate(q.valid_until)}</b></div>
            <div><span>Our ref.</span><b>{q.lead?.lead_no || '—'}</b></div>
            <div><span>Prepared by</span><b>{q.author?.full_name || '—'}</b></div>
            {q.subject && <div className="wide"><span>Subject</span><b>{q.subject}</b></div>}
          </div>
          <table className="tbl doc-lines qtable">
            <thead><tr><th style={{ width: 34 }}>#</th><th>Description</th><th className="num">Qty</th><th>Unit</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {q.items.map((i, k) => (
                <tr key={i.id}>
                  <td>{k + 1}</td>
                  <td>{i.description}{i.item?.item_code && <span className="muted small"> · {i.item.item_code}</span>}{i.details && <div className="muted small">{i.details}</div>}</td>
                  <td className="num mono">{Number(i.qty).toLocaleString('en-US')}</td>
                  <td>{i.unit}</td>
                  <td className="num mono">{Number(i.rate).toLocaleString('en-US')}</td>
                  <td className="num mono">{Number(i.amount ?? i.qty * i.rate).toLocaleString('en-US')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="qsum">
            <div className="words"><span>Amount in words</span><b>{amountInWords(q.total)}</b></div>
            <table className="qtot">
              <tbody>
                <tr><td>Subtotal</td><td>{rs(q.subtotal)}</td></tr>
                {Number(q.discount_percent) > 0 && <tr><td>Discount {Number(q.discount_percent)}%</td><td>- {rs(q.discount_amount)}</td></tr>}
                {Number(q.tax_percent) > 0 && <tr><td>GST {Number(q.tax_percent)}%</td><td>{rs(q.tax_amount)}</td></tr>}
                <tr className="grand"><td>Total</td><td>{rs(q.total)}</td></tr>
              </tbody>
            </table>
          </div>
          {q.terms && <div className="qterms"><span>Terms and conditions</span><p>{q.terms}</p></div>}
          {S.bank_details && <div className="qterms"><span>Bank details</span><p>{S.bank_details}</p></div>}
          <div className="doc-sign qsign">
            <div><span>Prepared by</span><b>{q.author?.full_name || ''}</b></div>
            <div><span>Approved by</span><b>{q.approver?.full_name || ''}</b></div>
            <div><span>Accepted by client (sign and stamp)</span><b /></div>
          </div>
          <p className="doc-foot muted small">{S.company_name} · {S.company_web} · This is a computer-generated quotation.</p>
        </div>

        <aside className="qside noprint">
          <section className="card">
            <h2>Versions</h2>
            <ul className="list">
              {(q.revisions || []).map((r) => (
                <li key={r.id}>
                  {r.id === q.id ? <b>{r.revision ? 'Rev ' + r.revision : 'Original'}</b> : <Link to={'/quotations/' + r.id}>{r.revision ? 'Rev ' + r.revision : 'Original'}</Link>}
                  <span className="row"><span className="mono small">{rs(r.total)}</span><QChip q={r} /></span>
                </li>
              ))}
            </ul>
          </section>
          <section className="card">
            <h2>Timeline</h2>
            <dl className="dl">
              <dt>Created</dt><dd>{fmtDT(q.created_at)}</dd>
              {q.approved_at && <><dt>Approved</dt><dd>{fmtDT(q.approved_at)}{q.approver ? ' · ' + q.approver.full_name : ''}</dd></>}
              {q.sent_at && <><dt>Sent</dt><dd>{fmtDT(q.sent_at)}</dd></>}
              {q.decided_at && <><dt>{q.status === 'accepted' ? 'Accepted' : 'Decided'}</dt><dd>{fmtDT(q.decided_at)}</dd></>}
              {q.decision_note && <><dt>Note</dt><dd>{q.decision_note}</dd></>}
              {q.notes && <><dt>Internal</dt><dd>{q.notes}</dd></>}
            </dl>
          </section>
        </aside>
      </div>
      {edit && <QuoteForm quote={q} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); setMsg('Saved. Any change needs fresh approval.'); refresh() }} />}
    </>
  )
}

function SettingsForm({ onClose }) {
  const { data } = useLoad(() => api.quoteSettings())
  const [f, setF] = useState(null)
  const [err, setErr] = useState('')
  const v = f || data
  if (!v) return null
  const set = (k) => (e) => setF({ ...v, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault()
    try {
      await api.saveQuoteSettings({ ...v, tax_percent: Number(v.tax_percent), approval_discount_pct: Number(v.approval_discount_pct), approval_amount: Number(v.approval_amount), validity_days: Number(v.validity_days) })
      onClose()
    } catch (x) { setErr(x.message) }
  }
  return (
    <Modal title="Quotation settings" onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <fieldset><legend>Rules</legend>
          <div className="grid4">
            <label>Default GST %<input type="number" step="any" value={v.tax_percent} onChange={set('tax_percent')} /></label>
            <label>Approval if discount above %<input type="number" step="any" value={v.approval_discount_pct} onChange={set('approval_discount_pct')} /></label>
            <label>Approval if total above (Rs)<input type="number" step="any" value={v.approval_amount} onChange={set('approval_amount')} /></label>
            <label>Validity (days)<input type="number" value={v.validity_days} onChange={set('validity_days')} /></label>
          </div>
        </fieldset>
        <fieldset><legend>Letterhead</legend>
          <div className="grid3">
            <label>Company name<input value={v.company_name} onChange={set('company_name')} /></label>
            <label>Tagline<input value={v.company_tagline} onChange={set('company_tagline')} /></label>
            <label>NTN<input value={v.company_ntn} onChange={set('company_ntn')} /></label>
            <label>Address<input value={v.company_address} onChange={set('company_address')} /></label>
            <label>Phone<input value={v.company_phone} onChange={set('company_phone')} /></label>
            <label>Email<input value={v.company_email} onChange={set('company_email')} /></label>
          </div>
          <label>Bank details (printed)<textarea rows={2} value={v.bank_details} onChange={set('bank_details')} placeholder="Bank, account title, IBAN" /></label>
        </fieldset>
        <label>Default terms and conditions<textarea rows={6} value={v.terms} onChange={set('terms')} /></label>
        <Err msg={err} />
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save settings</button></div>
      </form>
    </Modal>
  )
}
