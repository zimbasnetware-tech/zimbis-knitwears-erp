import { useEffect, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import QRCode from 'qrcode'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal, ask } from '../components/ui'
import GatePassForm from '../components/GatePassForm'
import { fmtDate, fmtDT } from '../lib/util'

const today = () => new Date().toISOString().slice(0, 10)
export const gpState = (g) => {
  if (g.status === 'cancelled') return ['Cancelled', 'gray']
  if (g.status === 'returned') return ['Returned', 'green']
  if (g.returnable && g.expected_return && g.expected_return < today() && ['open', 'exited'].includes(g.status)) return ['Overdue', 'red']
  if (g.status === 'exited') return [g.returnable ? 'Out — to return' : 'Exited', 'blue']
  return ['Open', 'amber']
}

export default function GatePasses() {
  const { lk, lvl } = useApp()
  const nav = useNavigate()
  const { data, err } = useLoad(() => api.listGatePasses())
  const [q, setQ] = useState('')
  const [st, setSt] = useState('')
  const [form, setForm] = useState(false)
  if (err) return <Err msg={err} />
  if (!data) return <Loading />

  const ql = q.toLowerCase()
  const rows = data.map((g) => ({ ...g, s: gpState(g) }))
    .filter((g) => (!st || g.s[0] === st || (st === 'Out' && g.s[0].startsWith('Out'))) &&
      (!ql || [g.gp_no, g.party, g.person, g.vehicle_no, g.destination].some((x) => x && x.toLowerCase().includes(ql))))
  const overdue = data.filter((g) => gpState(g)[0] === 'Overdue').length

  return (
    <>
      <div className="phead">
        <div><h1>Gate Passes</h1><p className="sub">Goods leaving or entering the premises, with QR verification at the gate</p></div>
        {lvl('store') >= 2 && <button className="primary" onClick={() => setForm(true)}>New gate pass</button>}
      </div>
      {overdue > 0 && <div className="alert">{overdue} returnable gate pass{overdue > 1 ? 'es are' : ' is'} overdue. <button className="link small" onClick={() => setSt('Overdue')}>Show overdue</button></div>}
      <div className="filters">
        <input className="search" placeholder="Search number, party, person or vehicle" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={st} onChange={(e) => setSt(e.target.value)}>
          <option value="">All</option><option>Open</option><option value="Out">Out — to return</option><option>Overdue</option><option>Exited</option><option>Returned</option><option>Cancelled</option>
        </select>
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead><tr><th>Gate pass</th><th>Date</th><th>Direction</th><th>To / From</th><th>Carried by</th><th>Items</th><th>Return</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((g) => (
              <tr key={g.id} onClick={() => nav('/gatepasses/' + g.id)}>
                <td className="mono"><b>{g.gp_no}</b>{g.move && <div className="muted small">{g.move.move_no}</div>}</td>
                <td>{fmtDate(g.created_at)}</td>
                <td>{g.direction === 'out' ? 'Outward' : 'Inward'}</td>
                <td>{g.party || '—'}{g.destination && <div className="muted small">{g.destination}</div>}</td>
                <td>{g.person || '—'}{g.vehicle_no && <div className="muted small">{g.vehicle_no}</div>}</td>
                <td className="small">{g.lines.length} line{g.lines.length > 1 ? 's' : ''}</td>
                <td>{g.returnable ? fmtDate(g.expected_return) : <span className="muted">Non-returnable</span>}</td>
                <td><span className={'chip ' + g.s[1]}>{g.s[0]}</span></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan="8" className="muted pad">No gate passes found</td></tr>}
          </tbody>
        </table>
      </div>
      {form && <GatePassForm onClose={() => setForm(false)} onSaved={(id) => { setForm(false); nav('/gatepasses/' + id) }} />}
      <span hidden>{lk.stores.length}</span>
    </>
  )
}

export function GatePassDetail() {
  const { id } = useParams()
  const { lk, lvl, refresh } = useApp()
  const { data: g, err } = useLoad(() => api.getGatePass(id), [id])
  const [qr, setQr] = useState('')
  const [msg, setMsg] = useState('')
  const [ret, setRet] = useState(false)
  const url = `${window.location.origin}${window.location.pathname}#/gatepasses/${id}`
  useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 220, color: { dark: '#1a1d23' } }).then(setQr).catch(() => {}) }, [url])
  if (err) return <Err msg={err} />
  if (!g) return <Loading />

  const [label, color] = gpState(g)
  const run = async (fn, okMsg) => { setMsg(''); try { await fn(); setMsg(okMsg); refresh() } catch (e) { setMsg('Error: ' + e.message) } }
  const store = lk.stores.find((s) => s.id === Number(g.store_id))?.name

  return (
    <>
      <div className="crumb noprint"><Link to="/gatepasses">Gate Passes</Link> / {g.gp_no}</div>
      <div className="row noprint" style={{ marginBottom: 12 }}>
        <button className="secondary" onClick={() => window.print()}>Print</button>
        {g.status === 'open' && lvl('store') >= 1 && <button className="primary" onClick={() => run(() => api.gatePassExit(g.id), 'Marked as passed through the gate.')}>Mark as exited at gate</button>}
        {g.returnable && ['open', 'exited'].includes(g.status) && lvl('store') >= 2 && <button className="secondary" onClick={() => setRet(true)}>Record return</button>}
        {g.status === 'open' && lvl('store') >= 3 && <button className="ghost danger" onClick={async () => { if (await ask(`Cancel ${g.gp_no}?`, { yesNo: true })) run(() => api.gatePassCancel(g.id), 'Gate pass cancelled.') }}>Cancel</button>}
      </div>
      {msg && <div className={'alert noprint ' + (msg.startsWith('Error') ? '' : 'good')}>{msg}</div>}

      <div className="doc">
        <div className="doc-head">
          <div>
            <div className="doc-brand">ASG <span>Systems</span></div>
            <div className="muted small">Security &amp; Automation Solutions · asg.com.pk</div>
          </div>
          <div className="doc-title">
            <div>{g.direction === 'out' ? 'OUTWARD' : 'INWARD'} GATE PASS</div>
            <div className="mono big">{g.gp_no}</div>
            <span className={'chip ' + color}>{label}</span>
          </div>
          {qr && <img className="qr" src={qr} alt={'QR code for ' + g.gp_no} />}
        </div>

        <div className="doc-grid">
          <div><span>Date</span><b>{fmtDT(g.created_at)}</b></div>
          <div><span>Store</span><b>{store || '—'}</b></div>
          <div><span>{g.direction === 'out' ? 'Issued to' : 'Received from'}</span><b>{g.party || '—'}</b></div>
          <div><span>Destination</span><b>{g.destination || '—'}</b></div>
          <div><span>Carried by</span><b>{g.person || '—'}{g.person_phone ? ' · ' + g.person_phone : ''}</b></div>
          <div><span>Vehicle no.</span><b>{g.vehicle_no || '—'}</b></div>
          <div><span>Type</span><b>{g.returnable ? 'Returnable — due ' + fmtDate(g.expected_return) : 'Non-returnable'}</b></div>
          <div><span>Reference</span><b>{g.move?.move_no || '—'}</b></div>
          {g.purpose && <div className="wide"><span>Purpose</span><b>{g.purpose}</b></div>}
        </div>

        <table className="tbl doc-lines">
          <thead><tr><th>#</th><th>Code</th><th>Item / Description</th><th className="num">Qty</th>{g.returnable && <th className="num">Returned</th>}{g.returnable && <th className="num">Pending</th>}</tr></thead>
          <tbody>
            {g.lines.map((l, k) => (
              <tr key={l.id}>
                <td>{k + 1}</td><td className="mono">{l.item?.item_code || '—'}</td><td>{l.item?.name || l.description}</td>
                <td className="num">{Number(l.qty)} {l.item?.unit || ''}</td>
                {g.returnable && <td className="num">{Number(l.returned_qty)}</td>}
                {g.returnable && <td className={'num ' + (Number(l.qty) - Number(l.returned_qty) > 0 ? 'bad' : '')}>{Number(l.qty) - Number(l.returned_qty)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {g.notes && <p className="small"><b>Notes:</b> {g.notes}</p>}

        <div className="doc-sign">
          <div><span>Prepared by</span><b>{g.author?.full_name || ''}</b></div>
          <div><span>Approved by</span><b>&nbsp;</b></div>
          <div><span>Received by</span><b>&nbsp;</b></div>
          <div><span>Security / Gate</span><b>{g.exited_at ? `${g.exiter?.full_name || 'Verified'} · ${fmtDT(g.exited_at)}` : ' '}</b></div>
        </div>
        <p className="muted small doc-foot">Scan the QR code to verify this gate pass in ASG ERP. A gate pass can be used only once.</p>
      </div>
      {ret && <ReturnForm g={g} onClose={() => setRet(false)} onDone={() => { setRet(false); setMsg('Return recorded. Stock updated.'); refresh() }} />}
    </>
  )
}

function ReturnForm({ g, onClose, onDone }) {
  const [q, setQ] = useState(Object.fromEntries(g.lines.map((l) => [l.id, ''])))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async (e) => {
    e.preventDefault()
    setBusy(true); setErr('')
    try {
      await api.gatePassReturn(g.id, Object.entries(q).filter(([, v]) => Number(v) > 0).map(([line_id, qty]) => ({ line_id: isNaN(line_id) ? line_id : Number(line_id), qty: Number(qty) })))
      onDone()
    } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <Modal title={'Record return · ' + g.gp_no} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <table className="tbl">
          <thead><tr><th>Item</th><th className="num">Pending</th><th>Returned now</th></tr></thead>
          <tbody>
            {g.lines.map((l) => {
              const pend = Number(l.qty) - Number(l.returned_qty)
              return (
                <tr key={l.id}><td>{l.item?.name || l.description}</td><td className="num">{pend}</td>
                  <td><input type="number" step="any" min="0" max={pend} value={q[l.id]} disabled={pend <= 0} onChange={(e) => setQ({ ...q, [l.id]: e.target.value })} /></td></tr>
              )
            })}
          </tbody>
        </table>
        {g.move && <p className="muted small" style={{ margin: 0 }}>Returned items will be added back to stock automatically.</p>}
        <Err msg={err} />
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={busy}>{busy ? 'Saving' : 'Save return'}</button></div>
      </form>
    </Modal>
  )
}
