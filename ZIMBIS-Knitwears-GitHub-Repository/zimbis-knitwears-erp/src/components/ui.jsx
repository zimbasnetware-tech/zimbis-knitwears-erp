import { useEffect, useState } from 'react'
import { useApp } from '../App'
import { leadScore, scoreLabel, isUntouched, PRIORITIES } from '../lib/util'

export function useLoad(fn, deps = []) {
  const { tick } = useApp()
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let live = true
    fn().then((d) => live && setData(d)).catch((e) => live && setErr(e.message))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps])
  return { data, err, setData }
}

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')}>
        <div className="mhead"><h3>{title}</h3><button className="ghost small" onClick={onClose}>Close</button></div>
        {children}
      </div>
    </div>
  )
}

export function StageBadge({ stageId }) {
  const { lk } = useApp()
  const s = lk.stages.find((x) => x.id === stageId)
  const cls = s?.is_won ? 'won' : s?.is_lost ? 'lost' : 's' + (s?.sort || 1)
  return <span className={'badge stage ' + cls}>{s?.name || '—'}</span>
}

export function PriorityBadge({ p }) {
  return <span className={'badge pr-' + p}>{PRIORITIES.find((x) => x.v === p)?.label || p}</span>
}

export function useScore() {
  const { lk } = useApp()
  return (l) => leadScore(l, lk.stages.find((s) => s.id === l.stage_id), lk.sources.find((s) => s.id === l.source_id)?.name)
}

export function ScoreChip({ lead }) {
  const score = useScore()(lead)
  const lab = scoreLabel(score)
  return (
    <span className={'score ' + lab} title="Lead score: stage + priority + value + recent contact + source">
      {lead.status === 'open' ? `${score} · ${lab}` : lead.status}
    </span>
  )
}

export function Untouched({ lead }) {
  return isUntouched(lead) ? <span className="badge warn" title="No activity for 7+ days">Untouched 7d+</span> : null
}

export const Err = ({ msg }) => (msg ? <div className="err">{msg}</div> : null)
export const Loading = () => <div className="muted pad">Loading…</div>

// In-app replacement for prompt()/confirm() (works everywhere, incl. mobile)
let pushAsk = null
export function ask(title, { placeholder = '', yesNo = false } = {}) {
  return new Promise((resolve) => pushAsk?.({ title, placeholder, yesNo, resolve }))
}
export function AskHost() {
  const [q, setQ] = useState(null)
  const [v, setV] = useState('')
  useEffect(() => { pushAsk = (x) => { setV(''); setQ(x) }; return () => { pushAsk = null } }, [])
  if (!q) return null
  const close = (val) => { q.resolve(val); setQ(null) }
  return (
    <Modal title={q.title} onClose={() => close(q.yesNo ? false : null)}>
      {!q.yesNo && <input autoFocus placeholder={q.placeholder} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && close(v)} />}
      <div className="actions">
        <button className="ghost" onClick={() => close(q.yesNo ? false : null)}>{q.yesNo ? 'No' : 'Cancel'}</button>
        <button className="primary" onClick={() => close(q.yesNo ? true : v)}>{q.yesNo ? 'Yes' : 'OK'}</button>
      </div>
    </Modal>
  )
}
