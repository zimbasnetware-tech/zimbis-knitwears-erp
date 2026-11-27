import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import { Chip, Tabs, Kpi, Facts, useForm, downloadCsv } from '../components/kit'
import { money, fmtDate, fmtDT } from '../lib/util'

export const TST = { identified: ['Identified', 'gray'], preparing: ['Preparing', 'amber'], submitted: ['Submitted', 'blue'], won: ['Won', 'green'], lost: ['Lost', 'red'], cancelled: ['Cancelled', 'gray'], not_bidding: ['Not bidding', 'gray'] }
const SRC = { ppra: 'PPRA', newspaper: 'Newspaper', portal: 'e-Portal (EPADS)', email: 'Email / invitation', direct: 'Direct', other: 'Other' }
const left = (d) => Math.ceil((new Date(d).getTime() - Date.now()) / 86400000)
const toLocal = (iso) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '')

export default function Tenders() {
  const { lvl, refresh } = useApp()
  const { data, err } = useLoad(() => api.listTenders())
  const [tab, setTab] = useState('Open tenders')
  const [open, setOpen] = useState(null)
  const [form, setForm] = useState(null)
  if (err) return <Err msg={err} />
  if (!data) return <Loading />
  const live = data.filter((t) => ['identified', 'preparing'].includes(t.status)), sub = data.filter((t) => t.status === 'submitted')
  const decided = data.filter((t) => ['won', 'lost'].includes(t.status)), won = decided.filter((t) => t.status === 'won')
  const rows = tab === 'Open tenders' ? [...live, ...sub] : tab === 'Results' ? decided : data
  const cur = open && data.find((t) => t.id === open)
  return (
    <>
      <div className="phead">
        <div><h1>Tenders</h1><p className="sub">PPRA, newspaper and portal tenders: deadline, bid security, documents, bid and result</p></div>
        {lvl('crm') >= 2 && <button className="primary" onClick={() => setForm({})}>Add tender</button>}
      </div>
      <div className="kpis">
        <Kpi label="To submit" value={live.length} sub={live.filter((t) => left(t.deadline) <= 7).length + ' due within 7 days'} tone={live.some((t) => left(t.deadline) <= 3) ? 'bad' : ''} />
        <Kpi label="Submitted, waiting" value={sub.length} sub={money(sub.reduce((a, t) => a + Number(t.bid_amount || 0), 0))} />
        <Kpi label="Win rate" value={decided.length ? Math.round((100 * won.length) / decided.length) + '%' : '—'} sub={`${won.length} won of ${decided.length}`} tone="good" />
        <Kpi label="Bid security out" value={money(sub.concat(live).reduce((a, t) => a + Number(t.bid_security_amount || 0), 0))} sub="on open and submitted tenders" />
      </div>
      <Tabs list={['Open tenders', 'Results', 'All']} on={tab} set={setTab} />
      <div className="tablewrap"><table className="tbl">
        <thead><tr><th>Tender</th><th>Organization</th><th>Source</th><th>Deadline</th><th className="num">Value / bid</th><th>Documents</th><th>Status</th></tr></thead>
        <tbody>{rows.map((t) => { const d = left(t.deadline), done = (t.checklist || []).filter((c) => c.done).length; return (
          <tr key={t.id} onClick={() => setOpen(t.id)}>
            <td><b>{t.title}</b><div className="muted small mono">{t.tender_no}{t.ref_no ? ' · ' + t.ref_no : ''}</div></td><td>{t.organization}</td><td className="small">{SRC[t.source]}</td>
            <td className="nowrap">{fmtDT(t.deadline)}{['identified', 'preparing'].includes(t.status) && <div className={'small ' + (d <= 3 ? 'bad' : d <= 7 ? 'warnc' : 'muted')}>{d < 0 ? 'passed' : d === 0 ? 'today' : d + ' day(s) left'}</div>}</td>
            <td className="num mono">{t.est_value ? money(t.est_value) : '—'}{t.bid_amount && <div className="small">bid {money(t.bid_amount)}</div>}</td>
            <td style={{ minWidth: 110 }}><div className="pbar"><span style={{ width: (t.checklist?.length ? (100 * done) / t.checklist.length : 0) + '%' }} /></div><span className="small muted">{done}/{t.checklist?.length || 0}</span></td>
            <td><Chip map={TST} s={t.status} />{t.status === 'lost' && t.our_rank && <div className="small muted">rank {t.our_rank}</div>}</td>
          </tr>) })}{rows.length === 0 && <tr><td colSpan="7" className="muted pad">No tenders here</td></tr>}</tbody>
      </table></div>
      {tab === 'Results' && decided.length > 0 && <button className="ghost small" onClick={() => downloadCsv('tender-results', decided.map((t) => ({ tender: t.title, organization: t.organization, our_bid: t.bid_amount, result: t.status, winner: t.winner, winning_amount: t.winning_amount, our_rank: t.our_rank,
        competitors: (t.competitors || []).map((c) => `${c.name}: ${c.amount}`).join('; ') })))}>Download win / loss report</button>}
      {cur && <TenderView t={cur} onClose={() => setOpen(null)} onEdit={() => { setForm(cur); setOpen(null) }} />}
      {form && <TenderForm t={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); refresh() }} />}
    </>
  )
}

function TenderView({ t, onClose, onEdit }) {
  const { lvl, refresh } = useApp()
  const [msg, setMsg] = useState('')
  const [cl, setCl] = useState(t.checklist || [])
  const [res, setRes] = useState(null)
  const can = lvl('crm') >= 2, open = ['identified', 'preparing'].includes(t.status)
  const run = async (fn, ok) => { setMsg(''); try { await fn(); setMsg(ok); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  const toggle = (i) => { const n = cl.map((c, j) => (j === i ? { ...c, done: !c.done } : c)); setCl(n); run(() => api.tenderAction(t.id, 'checklist', { checklist: n }), 'Checklist saved.') }
  return (
    <Modal title={t.tender_no + ' · ' + t.title} onClose={onClose} wide>
      {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
      <p><Chip map={TST} s={t.status} /></p>
      <Facts rows={[['Organization', t.organization], ['Source', SRC[t.source]], ['Reference', t.ref_no], ['Category', t.category], ['Published', fmtDate(t.publish_date)], ['Deadline', fmtDT(t.deadline)],
        ['Opening', fmtDT(t.opening_at)], ['Estimated value', t.est_value ? money(t.est_value) : null], ['Document fee', t.doc_fee ? money(t.doc_fee) : null],
        ['Bid security', t.bid_security_amount ? `${money(t.bid_security_amount)} · ${t.bid_security_form || ''}` : null], ['Our bid', t.bid_amount ? money(t.bid_amount) : null], ['Owner', t.owner?.full_name],
        t.winner && ['Winner', `${t.winner} · ${money(t.winning_amount)}`], t.our_rank && ['Our rank', t.our_rank]]} />
      {t.competitors?.length > 0 && <><h2 style={{ marginTop: 14 }}>Competitor rates</h2><table className="tbl"><tbody>{[...t.competitors].sort((a, b) => a.amount - b.amount).map((c, i) => <tr key={i}><td>{i + 1}</td><td>{c.name}</td><td className="num mono">{money(c.amount)}</td></tr>)}</tbody></table></>}
      <h2 style={{ marginTop: 14 }}>Documents checklist</h2>
      <div className="checklist">{cl.map((c, i) => <label key={i} className="chk"><input type="checkbox" checked={c.done} disabled={!can || !open} onChange={() => toggle(i)} /> {c.item}</label>)}</div>
      {t.notes && <p className="small muted" style={{ whiteSpace: 'pre-line' }}>{t.notes}</p>}
      {can && <div className="actions" style={{ flexWrap: 'wrap' }}>
        {open && <button className="secondary" onClick={onEdit}>Edit</button>}
        {open && <button className="ghost" onClick={async () => { const n = await ask('Why are we not bidding?'); if (n?.trim()) run(() => api.tenderAction(t.id, 'not_bidding', { note: n }), 'Marked as not bidding.') }}>Not bidding</button>}
        {open && <button className="primary" onClick={async () => { const n = await ask('Our bid amount (Rs)'); if (n?.trim()) run(() => api.tenderAction(t.id, 'submit', { bid_amount: n.replace(/,/g, '') }), 'Bid submitted.') }}>Bid submitted</button>}
        {t.status === 'submitted' && <><button className="primary" onClick={() => run(() => api.tenderAction(t.id, 'won', {}), 'Tender won. Projects team informed.')}>We won</button><button className="secondary" onClick={() => setRes({ winner: '', winning_amount: '', our_rank: '', comp: '' })}>We lost</button></>}
      </div>}
      {res && <form className="form card" onSubmit={(e) => { e.preventDefault(); run(() => api.tenderAction(t.id, 'lost', { winner: res.winner, winning_amount: res.winning_amount, our_rank: res.our_rank,
        competitors: res.comp.split('\n').map((l) => l.split(':')).filter((x) => x[0]?.trim() && x[1]).map(([n, a]) => ({ name: n.trim(), amount: Number(a.replace(/[^\d.]/g, '')) })) }), 'Result saved.'); setRes(null) }}>
        <div className="grid3"><label>Winner<input value={res.winner} onChange={(e) => setRes({ ...res, winner: e.target.value })} /></label><label>Winning amount<input type="number" value={res.winning_amount} onChange={(e) => setRes({ ...res, winning_amount: e.target.value })} /></label>
          <label>Our rank<input type="number" value={res.our_rank} onChange={(e) => setRes({ ...res, our_rank: e.target.value })} /></label></div>
        <label>Competitor rates (one per line, name: amount)<textarea rows="3" value={res.comp} onChange={(e) => setRes({ ...res, comp: e.target.value })} placeholder={'TechnoGate: 2310000\nSmart Parking: 2190000'} /></label>
        <div className="actions"><button className="primary">Save result</button></div></form>}
    </Modal>
  )
}

function TenderForm({ t, onClose, onSaved }) {
  const { lk } = useApp()
  const [f, set] = useForm({ title: '', organization: '', source: 'ppra', ref_no: '', category: '', publish_date: '', est_value: '', doc_fee: '', bid_security_amount: '', bid_security_form: 'CDR', owner_id: '', notes: '',
    ...Object.fromEntries(Object.entries(t).filter(([k]) => !['checklist', 'competitors', 'owner', 'company', 'guarantee'].includes(k)).map(([k, v]) => [k, v ?? ''])), deadline: toLocal(t.deadline), opening_at: toLocal(t.opening_at) })
  const [err, setErr] = useState('')
  const save = async (e) => { e.preventDefault(); setErr(''); try { await api.saveTender({ ...f, id: t.id }); onSaved() } catch (x) { setErr(x.message) } }
  return (
    <Modal title={t.id ? 'Edit ' + t.tender_no : 'Add tender'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid3">
          <label className="wide2">Tender title<input value={f.title} onChange={set('title')} required /></label>
          <label>Organization<input value={f.organization} onChange={set('organization')} required /></label>
          <label>Source<select value={f.source} onChange={set('source')}>{Object.entries(SRC).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Reference / tender no.<input value={f.ref_no} onChange={set('ref_no')} /></label>
          <label>Category<select value={f.category} onChange={set('category')}><option value="">Choose</option>{lk.categories.map((c) => <option key={c.id}>{c.name}</option>)}</select></label>
          <label>Published<input type="date" value={f.publish_date} onChange={set('publish_date')} /></label>
          <label>Submission deadline<input type="datetime-local" value={f.deadline} onChange={set('deadline')} required /></label>
          <label>Opening<input type="datetime-local" value={f.opening_at} onChange={set('opening_at')} /></label>
          <label>Estimated value<input type="number" value={f.est_value} onChange={set('est_value')} /></label>
          <label>Document fee<input type="number" value={f.doc_fee} onChange={set('doc_fee')} /></label>
          <label>Bid security amount<input type="number" value={f.bid_security_amount} onChange={set('bid_security_amount')} /></label>
          <label>Bid security form<select value={f.bid_security_form} onChange={set('bid_security_form')}>{['CDR', 'Pay order', 'Bank guarantee', 'Demand draft', 'None'].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Owner<select value={f.owner_id || ''} onChange={set('owner_id')}><option value="">Me</option>{lk.users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></label>
          <label className="wide2">Notes<input value={f.notes} onChange={set('notes')} /></label>
        </div>
        <p className="small muted">The documents checklist is added automatically. Reminders go 7, 3 and 1 day before the deadline.</p>
        <div className="err" hidden={!err}>{err}</div>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save tender</button></div>
      </form>
    </Modal>
  )
}
