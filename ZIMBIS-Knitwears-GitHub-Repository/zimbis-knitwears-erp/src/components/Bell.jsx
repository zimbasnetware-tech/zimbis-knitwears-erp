import { useEffect, useRef, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../App'
import { fmtDT } from '../lib/util'
import { Modal } from './ui'

// Notification bell: unread count, dropdown list, auto-refresh every minute.
export default function Bell() {
  const { tick, me } = useApp()
  const nav = useNavigate()
  const [list, setList] = useState([])
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState('all')
  const [send, setSend] = useState(false)
  const box = useRef()

  useEffect(() => {
    let live = true
    const load = () => api.listNotifications().then((d) => live && setList(d)).catch(() => {})
    load()
    const t = setInterval(load, 60000)
    return () => { live = false; clearInterval(t) }
  }, [tick])
  useEffect(() => {
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const unread = list.filter((n) => !n.read_at)
  const grp = (n) => (n.type === 'message' ? 'message' : n.type === 'activity' ? 'activity' : 'other')
  const shown = kind === 'all' ? list : list.filter((n) => grp(n) === kind)
  const go = async (n) => {
    setOpen(false)
    if (!n.read_at) {
      await api.markNotificationsRead([n.id])
      setList(list.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)))
    }
    if (n.link) nav(n.link)
  }
  const readAll = async () => {
    await api.markNotificationsRead()
    setList(list.map((x) => ({ ...x, read_at: x.read_at || new Date().toISOString() })))
  }

  return (
    <div className="bell" ref={box}>
      <button className="ghost" onClick={() => setOpen(!open)} title="Notifications">
        Notifications{unread.length > 0 && <span className="dot">{unread.length}</span>}
      </button>
      {open && (
        <div className="bellbox">
          <div className="bellhead"><b>Notifications</b>
            <span className="row" style={{ gap: 6 }}><button className="secondary small" onClick={() => { setSend(true); setOpen(false) }}>{me.is_master ? 'Send message' : 'Message Master Admin'}</button>
              {unread.length > 0 && <button className="link small" onClick={readAll}>Mark all read</button>}</span></div>
          <div className="seg bseg">{[['all', 'All'], ['message', 'Messages'], ['activity', 'Activity'], ['other', 'Alerts & tasks']].map(([k, l]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{l}{k !== 'all' && list.some((n) => !n.read_at && grp(n) === k) ? ' ·' : ''}</button>)}</div>
          {shown.length === 0 && <p className="muted small pad">No notifications</p>}
          {shown.map((n) => (
            <div key={n.id} className={'bitem' + (n.read_at ? '' : ' unread')} onClick={() => go(n)}>
              <b>{n.type === 'message' && <span className="chip blue" style={{ marginRight: 6 }}>Message</span>}{n.title}</b>
              {n.body && <span className="small">{n.body}</span>}
              <span className="muted small">{fmtDT(n.created_at)}</span>
            </div>
          ))}
        </div>
      )}
      {send && <SendMessage onClose={() => setSend(false)} />}
    </div>
  )
}

// A Master Admin sends a message (optionally with a link to this page) to anyone; others can write to the Master Admins.
function SendMessage({ onClose }) {
  const { me } = useApp()
  const loc = useLocation()
  const [users, setUsers] = useState(null)
  const [to, setTo] = useState([])
  const [f, setF] = useState({ title: '', msg: '', withLink: true })
  const [q, setQ] = useState('')
  const [msg, setMsg] = useState('')
  useEffect(() => { api.userNames().then((u) => setUsers(u.filter((x) => x.id !== me.id && (me.is_master || x.is_master)))).catch((e) => setMsg('Error: ' + e.message)) }, [me])
  const sendNow = async (e) => {
    e.preventDefault(); setMsg('')
    try { const n = await api.sendMessage(to, f.title, f.msg, f.withLink ? loc.pathname : null); setMsg(`Sent to ${n} person(s).`); setTo([]); setF({ ...f, title: '', msg: '' }) } catch (x) { setMsg('Error: ' + x.message) }
  }
  const list = (users || []).filter((u) => !q || u.full_name.toLowerCase().includes(q.toLowerCase()))
  return (
    <Modal title={me.is_master ? 'Send a message' : 'Message the Master Admin'} onClose={onClose}>
      <form className="form" onSubmit={sendNow}>
        {msg && <div className={msg.startsWith('Error') ? 'err' : 'alert good'}>{msg}</div>}
        <label>To {me.is_master && <span className="row small" style={{ gap: 8, display: 'inline-flex' }}><button type="button" className="link small" onClick={() => setTo(list.map((u) => u.id))}>Select all</button><button type="button" className="link small" onClick={() => setTo([])}>Clear</button></span>}
          {(users || []).length > 6 && <input placeholder="Search name" value={q} onChange={(e) => setQ(e.target.value)} />}</label>
        <div className="pickbox">{list.map((u) => <label key={u.id} className="chk"><input type="checkbox" checked={to.includes(u.id)} onChange={(e) => setTo(e.target.checked ? [...to, u.id] : to.filter((x) => x !== u.id))} /> {u.full_name}{u.is_master ? ' (Master Admin)' : ''}</label>)}
          {users && list.length === 0 && <span className="muted small">Nobody to choose</span>}</div>
        <label>Subject<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required placeholder="e.g. Please check stock in Store 2" /></label>
        <label>Message<textarea rows="3" value={f.msg} onChange={(e) => setF({ ...f, msg: e.target.value })} /></label>
        <label className="chk"><input type="checkbox" checked={f.withLink} onChange={(e) => setF({ ...f, withLink: e.target.checked })} /> Attach this page ({loc.pathname}) so they open it with one click</label>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Close</button><button className="primary" disabled={!to.length}>Send</button></div>
      </form>
    </Modal>
  )
}

// Banner for Master Admins when account requests are waiting
export function RequestBanner() {
  const { me, tick } = useApp()
  const nav = useNavigate()
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!me.is_master) return
    api.listNotifications().then((d) => setN(d.filter((x) => x.type === 'signup_request' && !x.read_at).length)).catch(() => {})
  }, [me, tick])
  if (!n) return null
  return (
    <div className="reqbanner">
      <b>{n} new account request{n > 1 ? 's' : ''}</b> waiting for your approval.
      <button className="primary small" onClick={() => nav('/users')}>Review now</button>
    </div>
  )
}
