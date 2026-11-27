import { useState } from 'react'
import { api, DEMO, AUTH_LINK_ERROR } from '../api'

export default function Login() {
  const [mode, setMode] = useState('login') // login | forgot | sent | signup | signedup
  const [name, setName] = useState('')
  const [pw2, setPw2] = useState('')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState(AUTH_LINK_ERROR ? `Reset link problem: ${decodeURIComponent(AUTH_LINK_ERROR)}. Please request a new link.` : '')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setErr('')
    try { await api.signIn(email.trim(), pw) } catch (x) { setErr(x.message === 'Invalid login credentials' ? 'Incorrect email or password' : x.message) }
    setBusy(false)
  }

  const signUp = async (e) => {
    e.preventDefault()
    setErr('')
    if (name.trim().length < 3) return setErr('Please enter your full name')
    if (pw.length < 8) return setErr('Password must be at least 8 characters')
    if (pw !== pw2) return setErr('Passwords do not match')
    setBusy(true)
    try {
      const r = await api.signUp(name.trim(), email.trim(), pw)
      if (r.needsConfirm) setMode('signedup')
    } catch (x) {
      setErr(/rate|seconds|limit/i.test(x.message) ? 'Too many requests — please wait a few minutes and try again.' : x.message)
    }
    setBusy(false)
  }

  const sendReset = async (e) => {
    e.preventDefault()
    setBusy(true); setErr('')
    try {
      await api.sendPasswordReset(email.trim())
      setMode('sent')
    } catch (x) {
      setErr(/rate|seconds|limit/i.test(x.message) ? 'Too many requests — please wait a few minutes and try again.' : x.message)
    }
    setBusy(false)
  }

  return (
    <div className="login">
      <div className="lside">
        <div className="lbrand">ASG <span>Systems</span></div>
        <p>Enterprise Resource Planning</p>
        <ul><li>Sales &amp; CRM</li><li>Store, stock &amp; gate passes</li><li>Role-based access, approved by the admin</li></ul>
      </div>
      <div className="lcard">
        <div className="brand big">Sign in <span>to ASG ERP</span></div>
        {DEMO && mode === 'login' ? (
          <>
            <div className="demo">TEST / DEMO — not real data</div>
            <p className="muted small">Sign in as which user? (to compare access levels)</p>
            <div className="demo-users">
              {api.demoUsers.map((u) => (
                <button key={u.id} onClick={() => api.signIn(u.email)}>
                  <b>{u.full_name}</b><span>{u.is_master ? 'Master Admin' : u.email}</span>
                </button>
              ))}
            </div>
            <div className="row">
              <button className="link small" onClick={() => { api.resetDemo(); location.reload() }}>Reset demo data</button>
              <button className="link small" onClick={() => setMode('forgot')}>Preview “Forgot password”</button>
              <button className="link small" onClick={() => setMode('signup')}>Preview “Create account”</button>
            </div>
          </>
        ) : mode === 'login' ? (
          <form onSubmit={submit}>
            <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus autoComplete="username" /></label>
            <label>Password<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required autoComplete="current-password" /></label>
            {err && <div className="err">{err}</div>}
            <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Login'}</button>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <button type="button" className="link small" onClick={() => { setErr(''); setMode('forgot') }}>Forgot password?</button>
              <button type="button" className="link small" onClick={() => { setErr(''); setPw(''); setMode('signup') }}>Create account</button>
            </div>
          </form>
        ) : mode === 'signup' ? (
          <form onSubmit={signUp}>
            <h3 style={{ margin: 0 }}>Create your account</h3>
            <p className="muted small" style={{ margin: 0 }}>After you sign up, the admin will approve your account and give you access.</p>
            <label>Full name<input value={name} onChange={(e) => setName(e.target.value)} required autoFocus autoComplete="name" /></label>
            <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
            <label>Password<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required autoComplete="new-password" /></label>
            <label>Confirm password<input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required autoComplete="new-password" /></label>
            {err && <div className="err">{err}</div>}
            <button className="primary" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
            <button type="button" className="link small" onClick={() => { setErr(''); setMode('login') }}>Back to login</button>
          </form>
        ) : mode === 'signedup' ? (
          <div className="form">
            <div className="alert good">Account created. We sent a confirmation link to <b>{email}</b> — open it to verify your email.</div>
            <p className="muted small">After confirming, log in. You will see your modules once the admin approves your account.</p>
            <button className="link small" onClick={() => { setPw(''); setMode('login') }}>Back to login</button>
          </div>
        ) : mode === 'forgot' ? (
          <form onSubmit={sendReset}>
            <h3 style={{ margin: 0 }}>Reset your password</h3>
            <p className="muted small" style={{ margin: 0 }}>Enter your account email. We will send you a link to set a new password.</p>
            <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></label>
            {err && <div className="err">{err}</div>}
            <button className="primary" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
            <button type="button" className="link small" onClick={() => { setErr(''); setMode('login') }}>Back to login</button>
          </form>
        ) : (
          <div className="form">
            <div className="alert good">If an account exists for <b>{email}</b>, a reset link has been sent. Check your inbox (and spam folder). The link works once.</div>
            <p className="muted small">No email? Ask the Master Admin to reset your password from Users &amp; Access.</p>
            <button className="link small" onClick={() => setMode('login')}>Back to login</button>
          </div>
        )}
      </div>
    </div>
  )
}

export function SetNewPassword({ onDone, onCancel }) {
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  const save = async (e) => {
    e.preventDefault()
    setErr('')
    if (pw.length < 8) return setErr('Password must be at least 8 characters')
    if (pw !== pw2) return setErr('Passwords do not match')
    setBusy(true)
    try {
      await api.setNewPassword(pw)
      setDone(true)
      history.replaceState(null, '', window.location.pathname)
    } catch (x) { setErr(x.message) }
    setBusy(false)
  }

  return (
    <div className="login">
      <div className="lside">
        <div className="lbrand">ASG <span>Systems</span></div>
        <p>Enterprise Resource Planning</p>
        <ul><li>Sales &amp; CRM</li><li>Store, stock &amp; gate passes</li><li>Role-based access, approved by the admin</li></ul>
      </div>
      <div className="lcard">
        <div className="brand big">ASG <span>ERP</span></div>
        {done ? (
          <>
            <div className="alert good">Password updated. You are signed in.</div>
            <button className="primary" onClick={onDone}>Continue</button>
          </>
        ) : (
          <form onSubmit={save}>
            <h3 style={{ margin: 0 }}>Set a new password</h3>
            <label>New password<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required autoFocus autoComplete="new-password" /></label>
            <label>Confirm new password<input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required autoComplete="new-password" /></label>
            <p className="muted small" style={{ margin: 0 }}>At least 8 characters. Use letters and numbers.</p>
            {err && <div className="err">{err}</div>}
            <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
            {onCancel && <button type="button" className="link small" onClick={onCancel}>Cancel</button>}
          </form>
        )}
      </div>
    </div>
  )
}

export function Waiting({ me }) {
  const rejected = me.status === 'rejected'
  return (
    <div className="login">
      <div className="lside">
        <div className="lbrand">ASG <span>Systems</span></div>
        <p>Enterprise Resource Planning</p>
        <ul><li>Sales &amp; CRM</li><li>Store, stock &amp; gate passes</li><li>Role-based access, approved by the admin</li></ul>
      </div>
      <div className="lcard">
        <div className="brand big">ASG <span>ERP</span></div>
        <div className={'alert' + (rejected ? '' : ' good')}>
          {rejected ? <>Your account request was <b>not approved</b>. Please contact the admin.</>
            : <>Hi <b>{me.full_name}</b>, your account is <b>waiting for approval</b> from the admin. You will see your modules as soon as access is given.</>}
        </div>
        <p className="muted small">Signed in as {me.email}</p>
        <div className="row">
          {!rejected && <button className="primary" onClick={() => location.reload()}>Check again</button>}
          <button className="ghost" onClick={() => api.signOut()}>Logout</button>
        </div>
      </div>
    </div>
  )
}
