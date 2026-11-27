import { createContext, useContext, useEffect, useState, useCallback, useRef, lazy, Suspense } from 'react'
import { HashRouter, MemoryRouter, Routes, Route, NavLink, Navigate, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { api, DEMO, RECOVERY } from './api'
import Login, { SetNewPassword, Waiting } from './pages/Login'
import Bell, { RequestBanner } from './components/Bell'
import { AskHost } from './components/ui'

// each screen loads only when it is opened (smaller first download)
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Leads = lazy(() => import('./pages/Leads'))
const LeadDetail = lazy(() => import('./pages/LeadDetail'))
const Pipeline = lazy(() => import('./pages/Pipeline'))
const Followups = lazy(() => import('./pages/Followups'))
const Clients = lazy(() => import('./pages/Clients'))
const ClientDetail = lazy(() => import('./pages/ClientDetail'))
const Users = lazy(() => import('./pages/Users'))
const Items = lazy(() => import('./pages/Items'))
const Stock = lazy(() => import('./pages/Stock'))
const Moves = lazy(() => import('./pages/Moves'))
const GatePasses = lazy(() => import('./pages/GatePasses'))
const GatePassDetail = lazy(() => import('./pages/GatePasses').then((m) => ({ default: m.GatePassDetail })))
const Quotations = lazy(() => import('./pages/Quotations'))
const QuotationDetail = lazy(() => import('./pages/Quotations').then((m) => ({ default: m.QuotationDetail })))
const Cash = lazy(() => import('./pages/Cash'))
const Expenses = lazy(() => import('./pages/Expenses'))
const Employees = lazy(() => import('./pages/Employees'))
const Attendance = lazy(() => import('./pages/Attendance'))
const Payroll = lazy(() => import('./pages/Payroll'))
const Advances = lazy(() => import('./pages/Advances'))
const MyHR = lazy(() => import('./pages/MyHR'))
const Service = lazy(() => import('./pages/Service'))
const TicketDetail = lazy(() => import('./pages/Service').then((m) => ({ default: m.TicketDetail })))
const Equipment = lazy(() => import('./pages/Equipment'))
const Amc = lazy(() => import('./pages/Amc'))
const Purchase = lazy(() => import('./pages/Purchase'))
const PODetail = lazy(() => import('./pages/Purchase').then((m) => ({ default: m.PODetail })))
const Suppliers = lazy(() => import('./pages/Suppliers'))
const Payables = lazy(() => import('./pages/Payables'))
const CmDashboard = lazy(() => import('./pages/cm/Dashboard'))
const CmClients = lazy(() => import('./pages/cm/Clients'))
const CmClientDetail = lazy(() => import('./pages/cm/Clients').then((m) => ({ default: m.CmClientDetail })))
const CmBilling = lazy(() => import('./pages/cm/Billing'))
const CmRecovery = lazy(() => import('./pages/cm/Billing').then((m) => ({ default: m.CmRecovery })))
const CmComplaints = lazy(() => import('./pages/cm/Complaints'))
const CmCash = lazy(() => import('./pages/cm/Cash'))
const CmSetup = lazy(() => import('./pages/cm/Setup'))
const Import = lazy(() => import('./pages/Import'))
const ImportDetail = lazy(() => import('./pages/Import').then((m) => ({ default: m.ImportDetail })))
const ImportSetup = lazy(() => import('./pages/Import').then((m) => ({ default: m.ImportSetup })))
const Sales = lazy(() => import('./pages/Sales'))
const SODetail = lazy(() => import('./pages/Sales').then((m) => ({ default: m.SODetail })))
const DCDoc = lazy(() => import('./pages/Sales').then((m) => ({ default: m.DCDoc })))
const InvoiceDoc = lazy(() => import('./pages/Sales').then((m) => ({ default: m.InvoiceDoc })))
const Accounts = lazy(() => import('./pages/Accounts'))
const Projects = lazy(() => import('./pages/Projects'))
const ProjectDetail = lazy(() => import('./pages/Projects').then((m) => ({ default: m.ProjectDetail })))
const Tenders = lazy(() => import('./pages/Tenders'))
const Assets = lazy(() => import('./pages/Assets'))
const Documents = lazy(() => import('./pages/Documents'))
const Ceo = lazy(() => import('./pages/Ceo'))
const Reports = lazy(() => import('./pages/Ceo').then((m) => ({ default: m.Reports })))
const ModuleDash = lazy(() => import('./pages/ModuleDash'))
const Textile = lazy(() => import('./pages/Textile'))

const Router = import.meta.env.VITE_ROUTER === 'memory' ? MemoryRouter : HashRouter
// VITE_APP_MODE=cms builds the stand-alone "Client Manager": same code, only the Client Management menus.
export const CMS_ONLY = import.meta.env.VITE_APP_MODE === 'cms'
const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)

// [path, label, module required]  — a 1-item entry is a section heading
const CM_NAV = [
  ['Client Management'],
  ['/cm', 'Overview', 'cms'],
  ['/cm-clients', 'Clients', 'cms'],
  ['/cm-billing', 'Invoices & Payments', 'cms'],
  ['/cm-recovery', 'Recovery', 'cms'],
  ['/cm-complaints', 'Complaints', 'cms'],
  ['/cm-cash', 'Day Book', 'cms'],
  ['/cm-setup', 'Setup & Import', 'cmsmgr'],
]
const ERP_NAV = [
  ['Management'],
  ['/ceo', 'CEO Dashboard', 'reports'],
  ['/reports', 'Reports', 'rptview'],
  ['Sales & CRM'],
  ['/', 'Dashboard', 'crm'],
  ['/leads', 'Leads', 'crm'],
  ['/pipeline', 'Pipeline', 'crm'],
  ['/followups', 'Follow-ups', 'crm'],
  ['/quotations', 'Quotations', 'crm'],
  ['/clients', 'Clients', 'crm'],
  ['/tenders', 'Tenders', 'tndview'],
  ['/dash/sales', 'Sales Dashboard', 'salesview'],
  ['/sales', 'Sales Orders & Invoices', 'salesview'],
  ['Textile Operations'],
  ['/textile', 'Production & Dyeing', 'store'],
  ['Store'],
  ['/dash/store', 'Dashboard', 'store'],
  ['/stock', 'Stock', 'store'],
  ['/moves', 'Movements', 'store'],
  ['/gatepasses', 'Gate Passes', 'store'],
  ['/items', 'Items', 'items'],
  ['Purchase'],
  ['/dash/purchase', 'Dashboard', 'purview'],
  ['/purchase', 'Purchase Orders', 'purview'],
  ['/suppliers', 'Suppliers', 'supview'],
  ['/payables', 'Supplier Bills', 'payview'],
  ['Import'],
  ['/dash/import', 'Dashboard', 'impview'],
  ['/import', 'Import Files', 'impview'],
  ['/import-setup', 'HS Codes & Agents', 'import'],
  ['Projects'],
  ['/dash/projects', 'Dashboard', 'prjview'],
  ['/projects', 'Projects & Guarantees', 'prjview'],
  // Service menus are hidden: complaints, systems and warranty now live in Client Management (one place). Routes stay for old links.
  ['HR & Payroll'],
  ['/dash/hr', 'Dashboard', 'hr'],
  ['/employees', 'Employees', 'hr'],
  ['/attendance', 'Attendance', 'hr'],
  ['/advances', 'Advances', 'adv'],
  ['/payroll', 'Payroll', 'pay'],
  ['/my-hr', 'My HR', 'self'],
  ['Accounts'],
  ['/dash/accounts', 'Dashboard', 'accounts'],
  ['/cash', 'Office Cash & Bank', 'accounts'],
  ['/accounts', 'Ledger & Financial Reports', 'glview'],
  ['/expenses', 'Expense Claims', 'any'],
  ...CM_NAV,
  ['Administration'],
  ['/dash/admin', 'Assets & Documents Dashboard', 'astview'],
  ['/assets', 'Assets & Vehicles', 'astview'],
  ['/documents', 'Documents', 'any'],
  ['/users', 'Users & Access', 'master'],
]
const NAV = CMS_ONLY ? [...CM_NAV, ['Administration'], ['/users', 'Users & Access', 'master']] : ERP_NAV

function NoAccess() {
  return <div className="card pad"><h2>You don't have access to any module yet</h2><p className="muted">Please ask the Master Admin to grant you access.</p></div>
}

export default function App() {
  const [me, setMe] = useState(undefined)
  const [lk, setLk] = useState(null)
  const [setPw, setSetPw] = useState(RECOVERY)
  const [acctOpen, setAcctOpen] = useState(false)
  const [tick, setTick] = useState(0)
  const refresh = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    const load = () => api.me().then(setMe).catch(() => setMe(null))
    load()
    return api.onAuthChange(load)
  }, [])
  useEffect(() => {
    if (me) api.lookups().then(setLk)
    // run the day's alerts (expiries, deadlines, cash with staff …) once a day per person; the scheduled job does it too
    if (me && api.runDailyAlerts && (me.is_master || !me.status || me.status === 'approved')) {
      const k = 'asg-alerts-' + new Date().toISOString().slice(0, 10) + '-' + me.id
      try { if (!localStorage.getItem(k)) { localStorage.setItem(k, '1'); api.runDailyAlerts().then((n) => n && setTick((t) => t + 1)).catch(() => {}) } } catch { /* storage blocked */ }
    }
  }, [me])

  if (me === undefined) return <div className="center muted">Loading</div>
  if (!me) return <Login />
  if (!me.is_master && me.status && me.status !== 'approved') return <Waiting me={me} />
  if (setPw) return <SetNewPassword onDone={() => setSetPw(false)} onCancel={RECOVERY ? null : () => setSetPw(false)} />
  if (!lk) return <div className="center muted">Loading data</div>

  // an Accounts Manager also gets manager rights in Client Management (full cash book access)
  const lvl = (m) => (m === 'cms' ? Math.max(me.access?.cms || 0, (me.access?.accounts || 0) >= 3 ? 3 : 0) : me.access?.[m] || 0)
  const isMgr = lvl('crm') >= 3
  const can = (need) => need === 'any' ? true : need === 'purview' ? lvl('purchase') > 0 || lvl('store') > 0 || lvl('accounts') > 0 || lvl('projects') >= 2 : need === 'supview' ? lvl('purchase') > 0 || lvl('import') > 0 || lvl('accounts') > 0 || lvl('store') > 0 : need === 'rptview' ? lvl('reports') > 0 || lvl('accounts') > 0 : need === 'tndview' ? lvl('crm') > 0 || lvl('projects') >= 3 || lvl('reports') > 0 : need === 'astview' ? lvl('assets') > 0 || lvl('reports') > 0 : need === 'prjview' ? lvl('projects') > 0 || lvl('accounts') > 0 || lvl('reports') > 0 : need === 'glview' ? lvl('accounts') > 0 || lvl('reports') > 0 : need === 'salesview' ? lvl('sales') > 0 || lvl('crm') >= 2 || lvl('accounts') > 0 || lvl('store') > 0 : need === 'impview' ? lvl('import') > 0 || lvl('accounts') > 0 || lvl('purchase') > 0 || lvl('store') > 0 : need === 'payview' ? lvl('purchase') > 0 || lvl('accounts') > 0 : need === 'svcview' ? lvl('service') > 0 || lvl('crm') > 0 : need === 'self' ? !!me.employee_id : need === 'pay' ? lvl('payroll') > 0 || lvl('accounts') >= 2 : need === 'adv' ? lvl('hr') > 0 || lvl('payroll') > 0 || lvl('accounts') >= 2 || !!me.employee_id : need === 'master' ? me.is_master : need === 'cmsmgr' ? lvl('cms') >= 3 : need === 'items' ? (lvl('store') || lvl('crm') || lvl('sales') || lvl('purchase')) > 0 : lvl(need) > 0
  const nav = []
  NAV.forEach((n) => {
    if (n.length === 1) nav.push(n)
    else if (can(n[2])) nav.push(n)
  })
  const navClean = nav.filter((n, i) => n.length > 1 || (nav[i + 1] && nav[i + 1].length > 1))
  const home = CMS_ONLY ? (can('cms') ? '/cm' : me.is_master ? '/users' : null) : me.is_master || (can('reports') && !can('crm')) ? '/ceo' : can('crm') ? '/' : can('cms') && !can('store') && !can('accounts') ? '/cm' : can('store') ? '/stock' : can('accounts') ? '/cash' : can('service') ? '/service' : can('hr') ? '/employees' : can('self') ? '/my-hr' : can('items') ? '/items' : can('cms') ? '/cm' : me.is_master ? '/users' : null
  const initials = (me.full_name || me.email || '?').replace(/[^A-Za-z ]/g, ' ').trim().split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase()
  const roleLabel = me.is_master ? 'Master Admin' : Object.entries(me.access || {}).filter(([, v]) => v).map(([m, v]) => `${m === 'cms' ? 'CLIENT MANAGEMENT' : m.toUpperCase()} ${['', 'view', 'user', 'manager', 'admin'][v]}`).join(' · ') || 'no access'
  return (
    <Ctx.Provider value={{ me, lk, isMgr, lvl, tick, refresh }}>
      <Router>
        <div className="shell">
          <aside className="side">
            <div className="brandbox">
              <div className="brand">ZIMBIS <span>ERP</span></div>
              <div className="mod">Knitwears Pvt. Ltd.</div>
            </div>
            <nav>
              {navClean.map((n) => (n.length === 1 ? <div key={n[0]} className="navh">{n[0]}</div> :
                <NavLink key={n[0]} to={n[0]} end={n[0] === '/'} className={({ isActive }) => (isActive ? 'on' : '')}>{n[1]}</NavLink>
              ))}
            </nav>
          </aside>
          <main>
            <header className="top">
              <BackBar home={home} />
              {DEMO && <span className="demo"><span className="deskonly">Test environment · demo data</span><span className="mobonly">Test</span></span>}
              <span className="grow" />
              <Bell />
              <button className="ghost small deskonly" onClick={() => setSetPw(true)}>Change password</button>
              <div className="who deskonly">
                <span className="avatar">{initials}</span>
                <span className="whotext"><b>{me.full_name}</b><em>{roleLabel}</em></span>
              </div>
              <button className="secondary small deskonly" onClick={() => api.signOut()}>Log out</button>
              <div className="mobonly acct">
                <button className="ghost small" aria-expanded={acctOpen} onClick={() => setAcctOpen(!acctOpen)}>Account</button>
                {acctOpen && <div className="acctpop" onClick={() => setAcctOpen(false)}>
                  <div className="whotext"><b>{me.full_name}</b><em>{roleLabel}</em></div>
                  <button className="ghost" onClick={() => setSetPw(true)}>Change password</button>
                  <button className="secondary" onClick={() => api.signOut()}>Log out</button>
                </div>}
              </div>
            </header>
            <div className="page">
              <RequestBanner />
              <Suspense fallback={<div className="muted pad">Loading</div>}>
              <Routes>
                {can('crm') && <>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/leads" element={<Leads />} />
                  <Route path="/leads/:id" element={<LeadDetail />} />
                  <Route path="/pipeline" element={<Pipeline />} />
                  <Route path="/followups" element={<Followups />} />
                  <Route path="/clients" element={<Clients />} />
                  <Route path="/clients/:id" element={<ClientDetail />} />
                  <Route path="/quotations" element={<Quotations />} />
                  <Route path="/quotations/:id" element={<QuotationDetail />} />
                </>}
                {can('items') && <Route path="/items" element={<Items />} />}
                {can('store') && <Route path="/textile" element={<Textile />} />}
                {can('store') && <>
                  <Route path="/stock" element={<Stock />} />
                  <Route path="/moves" element={<Moves />} />
                  <Route path="/gatepasses" element={<GatePasses />} />
                  <Route path="/gatepasses/:id" element={<GatePassDetail />} />
                </>}
                {can('accounts') && <Route path="/cash" element={<Cash />} />}
                {can('glview') && <Route path="/accounts" element={<Accounts />} />}
                {can('prjview') && <Route path="/projects" element={<Projects />} />}
                {can('tndview') && <Route path="/tenders" element={<Tenders />} />}
                {can('astview') && <Route path="/assets" element={<Assets />} />}
                <Route path="/documents" element={<Documents />} />
                <Route path="/dash/:m" element={<ModuleDash />} />
                {can('reports') && <Route path="/ceo" element={<Ceo />} />}
                {can('rptview') && <Route path="/reports" element={<Reports />} />}
                {can('prjview') && <Route path="/projects/:id" element={<ProjectDetail />} />}
                <Route path="/expenses" element={<Expenses />} />
                {can('purview') && <Route path="/purchase" element={<Purchase />} />}
                {can('purview') && <Route path="/purchase/:id" element={<PODetail />} />}
                {can('supview') && <Route path="/suppliers" element={<Suppliers />} />}
                {can('payview') && <Route path="/payables" element={<Payables />} />}
                {can('salesview') && <>
                  <Route path="/sales" element={<Sales />} />
                  <Route path="/sales/:id" element={<SODetail />} />
                  <Route path="/dc/:id" element={<DCDoc />} />
                  <Route path="/invoices/:id" element={<InvoiceDoc />} />
                </>}
                {can('impview') && <Route path="/import" element={<Import />} />}
                {can('impview') && <Route path="/import/:id" element={<ImportDetail />} />}
                {can('import') && <Route path="/import-setup" element={<ImportSetup />} />}
                <Route path="/service" element={<Service />} />
                <Route path="/service/:id" element={<TicketDetail />} />
                {can('svcview') && <Route path="/equipment" element={<Equipment />} />}
                {can('service') && <Route path="/amc" element={<Amc />} />}
                {can('hr') && <Route path="/employees" element={<Employees />} />}
                {can('hr') && <Route path="/attendance" element={<Attendance />} />}
                {can('adv') && <Route path="/advances" element={<Advances />} />}
                {can('pay') && <Route path="/payroll" element={<Payroll />} />}
                {can('self') && <Route path="/my-hr" element={<MyHR />} />}
                {can('cms') && <>
                  <Route path="/cm" element={<CmDashboard />} />
                  <Route path="/cm-clients" element={<CmClients />} />
                  <Route path="/cm-clients/:id" element={<CmClientDetail />} />
                  <Route path="/cm-billing" element={<CmBilling />} />
                  <Route path="/cm-recovery" element={<CmRecovery />} />
                  <Route path="/cm-complaints" element={<CmComplaints />} />
                  <Route path="/cm-cash" element={<CmCash />} />
                  {can('cmsmgr') && <Route path="/cm-setup" element={<CmSetup />} />}
                </>}
                {me.is_master && <Route path="/users" element={<Users />} />}
                <Route path="*" element={home ? <Navigate to={home} /> : <NoAccess />} />
              </Routes>
              </Suspense>
            </div>
          </main>
        </div>
        <AskHost />
      </Router>
    </Ctx.Provider>
  )
}

// Back button. Uses in-app history when there is one,
// otherwise goes up one level (detail -> its list, list -> home).
function BackBar({ home }) {
  const loc = useLocation()
  const go = useNavigate()
  const type = useNavigationType()
  const depth = useRef(0)
  const last = useRef(loc.key)
  if (last.current !== loc.key) {
    last.current = loc.key
    if (type === 'PUSH') depth.current += 1
    else if (type === 'POP') depth.current = Math.max(0, depth.current - 1)
  }
  const parts = loc.pathname.split('/').filter(Boolean)
  const base = '/' + (parts[0] || '')
  const parent = parts.length > 1 ? base : home && home !== loc.pathname ? home : null
  const canBack = depth.current > 0 || !!parent
  const back = () => {
    if (depth.current > 0) go(-1)
    else if (parent) go(parent)
  }
  return (
    <div className="backbar">
      {canBack && <button className="secondary small backbtn" onClick={back} title="Go back to the previous screen">Back</button>}
    </div>
  )
}
