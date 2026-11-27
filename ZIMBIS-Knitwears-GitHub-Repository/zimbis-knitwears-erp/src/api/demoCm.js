// Client Management — demo data + demo functions (same rules as database/12_client_management.sql)

export const CMS_DEFAULTS = {
  company_name: 'ASG Systems', due_days: 10, approval_limit: 5000, cash_hold_hours: 24,
  heads: ['Petrol / Patrol', 'Bike Service / Repair', 'Staff Lunch', 'Tea / Refreshment', 'Water', 'Utility Bills', 'Office Supplies', 'Medical', 'Guest', 'Repair / Maintenance', 'Transport', 'Miscellaneous'],
  channels: ['Bank Transfer', 'JazzCash', 'Easypaisa', 'Cheque', 'Other'],
  categories: ['Not Working', 'Remote Issue', 'Battery', 'Wiring', 'Motor Fault', 'Sensor / Photocell', 'Fence Voltage Low', 'Shifting', 'Billing', 'Other'],
  system_types: ['Fence', 'D5 Evo', 'D10', 'D3', 'D2 Turbo', 'Swing System', 'Sliding Gate', 'Traffic Barrier', 'CCTV'].map((name) => ({ name, warranty_months: 12 })),
  areas: [],
  wa_template: 'Dear {name}, your balance with {company} for {site} is Rs {amount}. Kindly pay at your earliest. Thank you.',
}

const iso = (d) => d.toISOString().slice(0, 10)
const dayAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d) }
const ym = (d) => d.slice(0, 7) + '-01'
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return iso(x) }
const mon = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const fmt = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })

export function seedCm() {
  let r = 11
  const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647 }
  const pick = (a) => a[Math.floor(rnd() * a.length)]
  const today = iso(new Date())
  const staff = [['Shahiyar', 'Supervisor'], ['Hamza', 'Technician'], ['Shabir', 'Technician'], ['Kamil', 'Cashier'], ['Ramzan', 'Technician'], ['Faisal', 'Technician'], ['Asif', 'Helper'], ['Shakeel', 'Technician']]
    .map(([name, role], i) => ({ id: i + 1, name, phone: '0300-55500' + (10 + i), role, profile_id: null, active: true, created_at: '2026-01-05T09:00:00.000Z' }))
  const techs = [2, 3, 5, 6, 8]
  const AREAS = ['DHA Phase V', 'DHA Phase VI', 'DHA Phase VII', 'DHA Phase VIII', 'DHA Phase IX', 'DHA Phase IV', 'Model Town', 'Johar Town', 'OPF Society', 'Valencia Town', 'Bahria Town', 'Parkview City', 'Gulberg', 'Cantt']
  const BLK = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'Y', 'Z', 'HH', 'CC']
  const PEOPLE = ['Mr. Awais', 'Mr. Bilal', 'Mr. Ali Arch', 'Mr. Yaseen', 'Mr. Akbar', 'Mr. Shoaib Malik', 'Mr. Faheem', 'Mr. Kashif', 'Mr. Haroon Rasheed', 'Mr. Rashid', 'Mr. Khurram', 'Mr. Hassan', 'Mr. Tariq', 'Mrs. Afzal', 'Mrs. Wasi Shah', 'Mrs. Salahudin', 'Mr. Ashan Iftikhar', 'Mr. Subhan Akhtar', 'Dr. Imran', 'Mr. Nadeem']
  const TYPES = [['Fence', 50], ['D5 Evo', 22], ['D10', 8], ['Swing System', 7], ['D3', 4], ['D2 Turbo', 3], ['Sliding Gate', 3], ['Traffic Barrier', 3]]
  const pickType = () => { let x = rnd() * 100; for (const [t, w] of TYPES) { if ((x -= w) < 0) return t } return 'Fence' }
  const used = new Set(), clients = [], systems = []
  let sysId = 0
  for (let i = 0; i < 120; i++) {
    let name; do { const area = pick(AREAS); name = (area.startsWith('DHA') ? Math.floor(10 + rnd() * 990) + ' ' + pick(BLK) + ' ' : Math.floor(1 + rnd() * 400) + '-' + pick(BLK) + ' ') + area } while (used.has(name)); used.add(name)
    const area = AREAS.find((a) => name.endsWith(a))
    const y = 2021 + Math.floor(rnd() * 6), m = 1 + Math.floor(rnd() * 12), d = 1 + Math.floor(rnd() * 27)
    let inst = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; if (inst > today) inst = addDays(today, -40 - i)
    const mob = pick(['0300', '0321', '0333', '0307', '0346', '0322']) + '-' + String(1000000 + Math.floor(rnd() * 8999999))
    const id = 'cm' + i
    clients.push({ id, client_no: 'CL-' + String(i + 1).padStart(4, '0'), app_id: 'asg' + (2034 + i), file_no: String(1194 + i), name, contact_person: rnd() < 0.9 ? pick(PEOPLE) : '',
      mobile: mob, mobile_norm: mob.replace(/\D/g, '').slice(-10), whatsapp: rnd() < 0.6 ? mob : '', alt_phone: '', email: '', address: name, area, city: area === 'Cantt' && rnd() < 0.3 ? 'Islamabad' : 'Lahore',
      service: null, monthly_fee: 0, billing_start: inst.slice(0, 7) + '-01', status: i % 23 === 7 ? 'paused' : 'active', pay_ref: null, ref_by: rnd() < 0.15 ? pick(['FSL', 'FSW', 'Website', 'Old client']) : '', company_id: null,
      notes: '', created_by: 'u-cmm', created_at: inst + 'T09:00:00.000Z' })
    const t1 = pickType()
    systems.push({ id: ++sysId, client_id: id, system_type: t1, install_date: inst, warranty_months: 12, serial_no: null, notes: null, active: true, created_at: inst + 'T09:00:00.000Z' })
    if (rnd() < 0.22) { const t2 = t1 === 'Fence' ? pick(['D5 Evo', 'Swing System', 'D10']) : 'Fence'; let i2 = addDays(inst, Math.floor(rnd() * 300)); if (i2 > today) i2 = inst; systems.push({ id: ++sysId, client_id: id, system_type: t2, install_date: i2, warranty_months: 12, serial_no: null, notes: null, active: true, created_at: i2 + 'T09:00:00.000Z' }) }
  }
  const bills = [], payments = [], complaints = [], clog = [], seq = { client: 120, bill: 0, rcp: 0, cmp: 1000, cash: 0 }
  const DESC = { Fence: ['Fence alarm beeping', 'Fence voltage low', 'Energizer not working', 'Wire broken at back side'], 'D5 Evo': ['Gate not opening', 'Remote not working', 'Gate stops half way', 'Motor making noise'], D10: ['Gate not closing', 'Remote not working'], 'Swing System': ['Arm not moving', 'Gate opens slowly'], D3: ['Gate not opening'], 'D2 Turbo': ['Gate stuck'], 'Sliding Gate': ['Gate off track'], 'Traffic Barrier': ['Boom not lifting', 'Loop sensor fault'] }
  const PARTS = { Fence: ['Energizer fuse', 'Battery 12V 7Ah', 'Fence wire 50 m', 'Insulators x10', 'Siren'], 'D5 Evo': ['D5 control card', 'Remote x2', 'Battery 12V 7Ah', 'Photocell pair', 'Gear rack 1 m'], D10: ['D10 control card', 'Remote x1'], 'Swing System': ['Arm motor', 'Remote x1'], D3: ['Battery 12V'], 'D2 Turbo': ['Gearbox'], 'Sliding Gate': ['Wheel set'], 'Traffic Barrier': ['Loop detector', 'Boom arm'] }
  const cats = CMS_DEFAULTS.categories
  const months = ['2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01']
  months.forEach((m, mi) => {
    const last = mi === months.length - 1
    const n = last ? 22 : 26 + Math.floor(rnd() * 10)
    for (let k = 0; k < n; k++) {
      const s = systems[Math.floor(rnd() * systems.length)], c = clients.find((x) => x.id === s.client_id)
      let opened = addDays(m, Math.floor(rnd() * 28)); if (opened > today) opened = addDays(today, -Math.floor(rnd() * 6))
      const y = rnd()
      const status = last ? (y < 0.45 ? 'done' : y < 0.78 ? 'in_progress' : 'new') : y < 0.94 ? 'done' : y < 0.97 ? 'cancelled' : 'in_progress'
      const at = opened + 'T' + String(9 + Math.floor(rnd() * 8)).padStart(2, '0') + ':' + pick(['05', '20', '35', '50']) + ':00.000Z'
      const hrs = 2 + Math.floor(rnd() * 30)
      let res = new Date(new Date(at).getTime() + hrs * 3600000).toISOString(); if (res > new Date().toISOString()) res = new Date().toISOString()
      const sid = status === 'new' ? null : pick(techs)
      const inWarranty = s.install_date && addDays(s.install_date, 365) >= opened
      const changed = status === 'done' && rnd() < 0.35
      const parts = changed ? pick(PARTS[s.system_type] || ['Spare part']) : null
      const charge = status === 'done' && !inWarranty && rnd() < 0.85 ? (changed ? pick([3500, 4500, 6500, 8500, 12000]) : pick([1500, 2000, 2500, 3000])) : 0
      seq.cmp += 1
      const id = 'cc' + seq.cmp
      const cp = { id, complaint_no: String(seq.cmp), client_id: c.id, system_id: s.id, contact_person: c.contact_person, contact_no: c.mobile, opened_at: at, category: pick(cats), description: pick(DESC[s.system_type] || ['Not working']),
        priority: rnd() < 0.08 ? 'urgent' : rnd() < 0.25 ? 'high' : 'normal', staff_id: sid, status, resolved_at: ['done', 'cancelled'].includes(status) ? res : null,
        resolution: status === 'done' ? pick(['Visited and fixed', 'Settings reset', 'Wiring repaired', 'Part replaced and tested', 'Remote programmed']) : status === 'cancelled' ? 'Client cancelled' : null,
        equipment_changed: changed, parts, charge, bill_id: null, created_by: 'u-cmf', created_at: at }
      complaints.push(cp)
      clog.push({ id: clog.length + 1, complaint_id: id, at, by_user: 'u-cmf', action: 'opened', note: cp.description })
      if (sid) clog.push({ id: clog.length + 1, complaint_id: id, at, by_user: 'u-cmm', action: 'assigned', note: staff[sid - 1].name })
      if (status === 'done') clog.push({ id: clog.length + 1, complaint_id: id, at: res, by_user: 'u-cmf', action: 'resolved', note: cp.resolution + (parts ? ' · Changed: ' + parts : '') + (charge ? ' · Rs ' + fmt(charge) : '') })
      if (charge) {
        seq.bill += 1
        const d = res.slice(0, 10)
        const b = { id: 'cb' + seq.bill, bill_no: 'BL-2026-' + String(seq.bill).padStart(5, '0'), client_id: c.id, period: ym(d), kind: 'complaint', description: 'Service charges, complaint #' + cp.complaint_no + (parts ? ' (' + parts + ')' : ''),
          amount: charge, due_date: addDays(ym(d), 10), status: 'open', cancel_reason: null, complaint_id: id, created_by: 'u-cmf', created_at: res }
        bills.push(b); cp.bill_id = b.id
        const pr = rnd()
        if (pr < (last ? 0.6 : 0.84)) {
          let pd = pr < 0.65 ? d : addDays(d, 3 + Math.floor(rnd() * 20)); if (pd > today) pd = today
          const online = rnd() < 0.5
          seq.rcp += 1
          payments.push({ id: 'cp' + seq.rcp, receipt_no: 'RC-2026-' + String(seq.rcp).padStart(5, '0'), client_id: c.id, pay_date: pd, amount: charge, mode: online ? 'online' : 'cash',
            channel: online ? pick(['Bank Transfer', 'JazzCash', 'Easypaisa', 'Bank Transfer']) : null, reference: online ? 'TX' + Math.floor(100000 + rnd() * 899999) : null,
            staff_id: online ? null : sid, notes: 'Complaint #' + cp.complaint_no, status: 'posted', cancel_reason: null, created_by: 'u-cmf', created_at: pd + 'T15:00:00.000Z' })
        }
      }
    }
  })
  // cash book: last 14 days, like the Daily Expense Sheet
  const cash = []
  const E = (ago, kind, amount, description, extra = {}) => {
    seq.cash += 1
    const d = dayAgo(ago)
    cash.push({ id: seq.cash, entry_no: 'CB-2026-' + String(seq.cash).padStart(5, '0'), entry_date: d, kind, staff_id: null, party: null, description, head: null, amount, status: 'posted',
      approved_by: null, approved_at: null, decision_note: null, photo_path: null, cancel_reason: null, created_by: 'u-cmf', created_at: d + 'T10:00:00.000Z', ...extra })
  }
  for (let ago = 13; ago >= 0; ago--) {
    if (ago % 7 === 5) continue
    E(ago, 'in', [15000, 8000, 10000, 12000][ago % 4], 'Cash received from office', { party: 'Head Office' })
    E(ago, 'out', 1000, 'Service bike patrol', { party: 'Hamza', head: 'Petrol / Patrol' })
    E(ago, 'out', [800, 1000, 600][ago % 3], 'Staff lunch', { party: 'Shahiyar', head: 'Staff Lunch' })
    E(ago, 'out', [300, 500, 400][ago % 3], 'Staff tea', { party: 'Asif', head: 'Tea / Refreshment' })
    if (ago % 3 === 0) E(ago, 'out', 200, 'Water', { party: 'Shahiyar', head: 'Water' })
    if (ago % 4 === 1) E(ago, 'handover', 5000, 'Float for complaint visits', { staff_id: 1, party: 'Shahiyar' })
    if (ago % 4 === 0 && ago < 13) E(ago, 'staff_expense', 780, 'Patrol for going to complaints', { staff_id: 1, party: 'Shahiyar', head: 'Petrol / Patrol' })
    if (ago === 6) E(ago, 'handover', 3000, 'Float', { staff_id: 2, party: 'Hamza' })
    if (ago === 4) E(ago, 'staff_expense', 1200, 'Bike tube change', { staff_id: 2, party: 'Hamza', head: 'Bike Service / Repair' })
  }
  const cbFrom = [dayAgo(13), ym(dayAgo(0))].sort()[0]  // cash book covers the whole current month, so it matches the overview
  payments.filter((p) => p.mode === 'cash' && p.pay_date >= cbFrom).sort((a, b) => a.pay_date.localeCompare(b.pay_date)).forEach((p) => {
    seq.cash += 1
    cash.push({ id: seq.cash, entry_no: 'CB-2026-' + String(seq.cash).padStart(5, '0'), entry_date: p.pay_date, kind: p.staff_id ? 'collection' : 'in', staff_id: p.staff_id, party: clients.find((c) => c.id === p.client_id).name,
      description: 'Client payment ' + p.receipt_no + (p.notes ? ' · ' + p.notes : ''), head: null, amount: p.amount, status: 'posted', approved_by: null, approved_at: null, decision_note: null, photo_path: null, cancel_reason: null, payment_id: p.id, created_by: 'u-cmf', created_at: p.pay_date + 'T16:00:00.000Z' })
  })
  // staff hand in what they collected, a day later
  for (let ago = Math.round((Date.parse(dayAgo(0)) - Date.parse(cbFrom)) / 864e5); ago >= 1; ago--) { const d = dayAgo(ago); const coll = cash.filter((c) => c.kind === 'collection' && c.entry_date === dayAgo(ago + 1)); const by = {}
    coll.forEach((c) => (by[c.staff_id] = (by[c.staff_id] || 0) + c.amount))
    Object.entries(by).forEach(([sid, amt]) => E(ago, 'staff_return', amt, 'Collection handed in', { staff_id: Number(sid), party: staff[Number(sid) - 1].name, entry_date: d })) }
  // staff hand in the rest of their float three days ago, so cash in hand starts from then
  staff.forEach((st) => {
    const V = { handover: 1, collection: 1, staff_expense: -1, staff_return: -1 }
    const b = cash.filter((c) => c.staff_id === st.id && c.status === 'posted' && c.entry_date <= dayAgo(3)).reduce((t, c) => t + (V[c.kind] || 0) * c.amount, 0)
    if (b > 0) E(3, 'staff_return', b, 'Float balance handed in', { staff_id: st.id, party: st.name })
  })
  cash.sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.id - b.id)
  E(1, 'out', 4000, 'Bike repairing + medical, approved by Usman Sir', { party: 'Kamil', head: 'Bike Service / Repair', approved_by: 'u-cmm', approved_at: dayAgo(1) + 'T15:00:00.000Z' })
  E(0, 'out', 9500, 'Generator repair at office', { party: 'Faisal', head: 'Repair / Maintenance', status: 'pending' })
  const closings = []
  let bal = 0
  const closeUpTo = dayAgo(3)
  ;[...new Set(cash.map((c) => c.entry_date))].sort().forEach((d) => {
    cash.filter((c) => c.entry_date === d && c.status === 'posted').forEach((c) => { bal += ({ in: 1, staff_return: 1, out: -1, handover: -1 }[c.kind] || 0) * c.amount })
    if (d <= closeUpTo) closings.push({ close_date: d, book_balance: bal, counted: bal, difference: 0, note: null, closed_by: 'u-cmm', closed_at: d + 'T19:00:00.000Z' })
  })
  return { v: 3, staff, clients, systems, bills, payments, complaints, clog, cash, closings: closings.reverse(), seq }
}

// ctx: { db, lvl, current, users, notifyMod, notify, save, delay, isMaster }
// cash in each staff member's hand and since when (FIFO from the last time the balance was zero)
function holdingFrom(cash, staff) {
  const V = { handover: 1, collection: 1, staff_expense: -1, staff_return: -1 }
  const by = {}
  cash.filter((x) => x.staff_id && x.status === 'posted' && V[x.kind]).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || '')).forEach((x) => (by[x.staff_id] ||= []).push(x))
  return Object.entries(by).map(([sid, L]) => {
    let bal = 0, since = null
    L.forEach((x) => { const before = bal; bal += V[x.kind] * x.amount; if (bal <= 0) since = null; else if (before <= 0 || !since) since = since || x.created_at })
    const st = staff.find((s) => s.id === Number(sid))
    return bal > 0 && since ? { staff_id: Number(sid), staff: st?.name, profile_id: st?.profile_id || null, balance: bal, since, hours: Math.round((Date.now() - new Date(since).getTime()) / 360000) / 10 } : null
  }).filter(Boolean).sort((a, b) => a.since.localeCompare(b.since))
}
export const cmHolding = (db) => holdingFrom(db.cm?.cash || [], db.cm?.staff || [])

export function cmDemo(ctx0) {
  // an Accounts Manager works as a Client Management manager (full cash book access)
  const ctx = { ...ctx0, get db() { return ctx0.db }, lvl: (m) => (m === 'cms' ? Math.max(ctx0.lvl('cms'), ctx0.lvl('accounts') >= 3 ? 3 : 0) : ctx0.lvl(m)) }
  const C = () => ctx.db.cm
  const need = (n, what) => { if (ctx.lvl('cms') < n) throw new Error(`You do not have permission to ${what}. (Client Management ${['', 'view', 'user', 'manager', 'admin'][n]} level needed)`) }
  const S = () => ctx.db.settings.cms
  const cashHolding = () => (ctx.lvl('cms') >= 1 ? cmHolding(ctx.db) : cmHolding(ctx.db).filter((h) => h.profile_id === ctx.current()?.id))
  const today = () => iso(new Date())
  const lastClose = () => C().closings.map((x) => x.close_date).sort().at(-1) || null
  const staffName = (id) => C().staff.find((s) => s.id === id)?.name || null
  const staffBal = (sid) => C().cash.filter((x) => x.staff_id === sid && x.status === 'posted').reduce((a, x) => a + (['handover', 'collection'].includes(x.kind) ? x.amount : ['staff_expense', 'staff_return'].includes(x.kind) ? -x.amount : 0), 0)
  const box = (upto) => C().cash.filter((x) => x.status === 'posted' && x.entry_date <= upto).reduce((a, x) => a + ({ in: 1, staff_return: 1, out: -1, handover: -1 }[x.kind] || 0) * x.amount, 0)
  const who = (id) => ctx.users().find((u) => u.id === id) || null
  const dues = () => {
    const m = {}
    C().clients.forEach((c) => { m[c.id] = { client_id: c.id, billed: 0, paid: 0, balance: 0, oldest_unpaid: null, months_due: 0, last_payment: null } })
    C().payments.filter((p) => p.status === 'posted').forEach((p) => { const x = m[p.client_id]; if (x) { x.paid += p.amount; if (!x.last_payment || p.pay_date > x.last_payment) x.last_payment = p.pay_date } })
    const bills = C().bills.filter((b) => b.status === 'open').sort((a, b) => a.period.localeCompare(b.period) || a.created_at.localeCompare(b.created_at))
    const cum = {}
    bills.forEach((b) => { const x = m[b.client_id]; if (!x) return; x.billed += b.amount; cum[b.client_id] = (cum[b.client_id] || 0) + b.amount; if (cum[b.client_id] > x.paid) { x.months_due += 1; if (!x.oldest_unpaid) x.oldest_unpaid = b.period } })
    Object.values(m).forEach((x) => (x.balance = x.billed - x.paid))
    return m
  }
  const client = (id) => C().clients.find((c) => c.id === id)
  const nextNo = (k, prefix, d, w = 5) => { C().seq[k] += 1; return prefix + '-' + (d || today()).slice(0, 4) + '-' + String(C().seq[k]).padStart(w, '0') }
  const sysWarranty = (t) => Number((S().system_types || []).find((x) => x.name.toLowerCase() === String(t || '').trim().toLowerCase())?.warranty_months ?? 12)
  const saveClient = (p) => {
    need(2, 'add or edit clients')
    const name = (p.name || '').trim(); if (!name) throw new Error('Enter the site address.')
    if (Number(p.monthly_fee || 0) < 0) throw new Error('Monthly fee cannot be negative.')
    const mn = (p.mobile || '').replace(/\D/g, '').slice(-10)
    if (mn.length === 10 && !p.allow_duplicate) {
      const d = C().clients.find((c) => c.mobile_norm === mn && c.status !== 'closed' && c.id !== p.id)
      if (d) throw new Error(`This contact number is already saved for ${d.app_id || d.client_no} ${d.name}. Tick "same number allowed" to save anyway (one owner, two sites).`)
    }
    const appId = (p.app_id || '').trim()
    if (appId && C().clients.some((x) => x.id !== p.id && (x.app_id || '').toLowerCase() === appId.toLowerCase())) throw new Error(`App ID "${appId}" is already used by another client.`)
    const sys = Array.isArray(p.systems) ? p.systems : null
    if (sys) sys.forEach((x) => {
      if (!x.remove && !(x.system_type || '').trim()) throw new Error('Choose the type for every system, or remove the empty row.')
      if (x.install_date && x.install_date > today()) throw new Error(`Install date of ${x.system_type} cannot be in the future.`)
    })
    let c = p.id && client(p.id)
    if (!c) {
      C().seq.client += 1
      const no = 'CL-' + String(C().seq.client).padStart(4, '0')
      c = { id: 'cm' + Date.now() + Math.random().toString(36).slice(2, 6), client_no: no, pay_ref: no, status: 'active', monthly_fee: 0, billing_start: ym(today()), created_by: ctx.current()?.id, created_at: new Date().toISOString() }
      C().clients.push(c)
    }
    Object.assign(c, { name, contact_person: p.contact_person || null, mobile: p.mobile || null, mobile_norm: mn || null, whatsapp: p.whatsapp || null, alt_phone: p.alt_phone || null, email: p.email || null,
      address: p.address ?? c.address ?? name, area: p.area || null, city: p.city || null, service: p.service || null, file_no: (p.file_no || '').toString().trim() || null, app_id: appId || null, ref_by: p.ref_by || null,
      status: p.status || c.status, notes: p.notes || null })
    if (sys) sys.forEach((x) => {
      if (x.remove) {
        if (!x.id) return
        if (C().complaints.some((k) => k.system_id === Number(x.id))) { const o = C().systems.find((y) => y.id === Number(x.id) && y.client_id === c.id); if (o) o.active = false }
        else C().systems = C().systems.filter((y) => !(y.id === Number(x.id) && y.client_id === c.id))
      } else if (!x.id) {
        C().systems.push({ id: Math.max(0, ...C().systems.map((y) => y.id)) + 1, client_id: c.id, system_type: x.system_type.trim(), install_date: x.install_date || null, warranty_months: x.warranty_months !== '' && x.warranty_months != null ? Number(x.warranty_months) : sysWarranty(x.system_type), serial_no: x.serial_no || null, notes: x.notes || null, active: true, created_at: new Date().toISOString() })
      } else {
        const o = C().systems.find((y) => y.id === Number(x.id) && y.client_id === c.id)
        if (o) Object.assign(o, { system_type: x.system_type.trim(), install_date: x.install_date || null, warranty_months: x.warranty_months !== '' && x.warranty_months != null ? Number(x.warranty_months) : o.warranty_months, serial_no: x.serial_no || null, notes: x.notes || null, active: true })
      }
    })
    return c.id
  }
  const sysOf = (cid) => C().systems.filter((y) => y.client_id === cid).sort((a, b) => a.id - b.id)
  const billDue = () => {
    const out = {}, paid = {}
    C().payments.filter((p) => p.status === 'posted').forEach((p) => { paid[p.client_id] = (paid[p.client_id] || 0) + p.amount })
    const cum = {}
    C().bills.filter((b) => b.status === 'open').sort((a, b) => a.period.localeCompare(b.period) || a.created_at.localeCompare(b.created_at) || a.bill_no.localeCompare(b.bill_no))
      .forEach((b) => { cum[b.client_id] = (cum[b.client_id] || 0) + b.amount; out[b.id] = Math.max(0, Math.min(b.amount, cum[b.client_id] - (paid[b.client_id] || 0))) })
    return out
  }
  const cplx = (x) => { const c = client(x.client_id), s = C().systems.find((y) => y.id === x.system_id), b = C().bills.find((y) => y.id === x.bill_id)
    return { ...x, client: c && { id: c.id, client_no: c.client_no, app_id: c.app_id, file_no: c.file_no, name: c.name, contact_person: c.contact_person, mobile: c.mobile, area: c.area, address: c.address },
      staff: x.staff_id ? { name: staffName(x.staff_id) } : null, system: s ? { id: s.id, system_type: s.system_type, install_date: s.install_date, warranty_months: s.warranty_months } : null, bill: b ? { id: b.id, bill_no: b.bill_no, amount: b.amount } : null } }
  const invoice = (cp, amt, pay) => {
    if (cp.bill_id) throw new Error('This complaint already has invoice ' + (C().bills.find((b) => b.id === cp.bill_id)?.bill_no || '') + '.')
    if (!(Number(amt) > 0)) return null
    const bid = addBill({ client_id: cp.client_id, period: today(), kind: 'complaint', amount: amt, description: 'Service charges, complaint #' + cp.complaint_no + (cp.parts ? ' (' + cp.parts + ')' : '') })
    const b = C().bills.find((x) => x.id === bid); b.complaint_id = cp.id
    Object.assign(cp, { charge: Number(amt), bill_id: bid })
    if (pay && ['cash', 'online'].includes(pay.mode)) payment({ client_id: cp.client_id, amount: pay.amount || amt, mode: pay.mode, channel: pay.channel, reference: pay.reference, staff_id: pay.staff_id || cp.staff_id, notes: 'Complaint #' + cp.complaint_no })
    return bid
  }
  const addBill = (p) => {
    need(2, 'add bills')
    if (!client(p.client_id)) throw new Error('Choose the client.')
    const amt = Number(p.amount || 0); if (amt <= 0) throw new Error('Amount must be more than zero.')
    const kind = p.kind || 'extra', m = ym(p.period || today())
    if (!['monthly', 'extra', 'complaint'].includes(kind)) throw new Error('Unknown bill type.')
    if (kind === 'extra' && !(p.description || '').trim()) throw new Error('Describe what this bill is for.')
    if (kind === 'monthly' && C().bills.some((b) => b.client_id === p.client_id && b.period === m && b.kind === 'monthly' && b.status === 'open')) throw new Error(`This client already has a monthly bill for ${mon(m)}.`)
    const b = { id: 'cb' + Date.now() + Math.random().toString(36).slice(2, 5), bill_no: nextNo('bill', 'BL', m), client_id: p.client_id, period: m, kind, description: (p.description || '').trim() || 'Monthly charges ' + mon(m),
      amount: amt, due_date: p.due_date || addDays(m, Number(S().due_days || 10)), status: 'open', created_by: ctx.current()?.id, created_at: new Date().toISOString() }
    C().bills.push(b); return b.id
  }
  const payment = (p, imported) => {
    need(2, 'record payments')
    if (!client(p.client_id)) throw new Error('Choose the client.')
    const amt = Number(p.amount || 0); if (amt <= 0) throw new Error('Amount must be more than zero.')
    if (!['cash', 'online'].includes(p.mode)) throw new Error('Choose cash or online.')
    if (p.mode === 'online' && !(p.channel || '').trim()) throw new Error('Choose how the online payment came (bank, JazzCash, Easypaisa...).')
    const d = p.pay_date || today(); if (d > today()) throw new Error(imported ? 'Date is in the future' : 'Payment date cannot be in the future.')
    const sidP = p.staff_id ? Number(p.staff_id) : null
    if (p.mode === 'cash' && !imported) {
      const lc = lastClose(); if (lc && d <= lc) throw new Error(`The client cash book is closed up to ${new Date(lc).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}. Use a later date.`)
      if (sidP && !C().staff.some((x) => x.id === sidP && x.active)) throw new Error('Choose an active staff member.')
    }
    const ref = (p.reference || '').trim()
    if (p.mode === 'online' && ref && C().payments.some((x) => x.status === 'posted' && (x.reference || '').toLowerCase() === ref.toLowerCase() && x.channel === p.channel)) throw new Error(`A payment with reference ${ref} via ${p.channel} is already recorded.`)
    const x = { id: 'cp' + Date.now() + Math.random().toString(36).slice(2, 5), receipt_no: nextNo('rcp', 'RC', d), client_id: p.client_id, pay_date: d, amount: amt, mode: p.mode, channel: p.mode === 'online' ? p.channel : null,
      reference: ref || null, staff_id: p.staff_id ? Number(p.staff_id) : null, notes: p.notes || null, status: 'posted', created_by: ctx.current()?.id, created_at: new Date().toISOString() }
    C().payments.push(x)
    if (x.mode === 'cash' && !imported) {
      C().seq.cash += 1
      C().cash.push({ id: C().seq.cash, entry_no: 'CB-' + d.slice(0, 4) + '-' + String(C().seq.cash).padStart(5, '0'), entry_date: d, kind: sidP ? 'collection' : 'in', staff_id: sidP, party: client(x.client_id).name,
        description: 'Client payment ' + x.receipt_no + (p.notes ? ' · ' + p.notes : ''), head: null, amount: amt, status: 'posted', payment_id: x.id, created_by: ctx.current()?.id, created_at: new Date().toISOString() })
    }
    return x.id
  }
  const cashEntry = (p, imported) => {
    if (!imported) need(2, 'make cash book entries')
    const k = p.kind, amt = Number(p.amount || 0), d = p.entry_date || today(), lc = lastClose()
    if (!['in', 'out', 'handover', 'staff_expense', 'staff_return'].includes(k)) throw new Error('Choose the entry type.')
    if (amt <= 0) throw new Error('Amount must be more than zero.')
    if (d > today()) throw new Error('Date cannot be in the future.')
    if (lc && d <= lc) throw new Error(`The cash book is closed up to ${new Date(lc).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}. Enter it on a later date.`)
    if (!(p.description || '').trim()) throw new Error('Write a description.')
    if (['out', 'staff_expense'].includes(k) && !(p.head || '').trim()) throw new Error('Choose the expense head.')
    const sid = p.staff_id ? Number(p.staff_id) : null
    let sname = null
    if (['handover', 'staff_expense', 'staff_return'].includes(k)) { const s = C().staff.find((x) => x.id === sid && x.active); if (!s) throw new Error('Choose the staff member.'); sname = s.name }
    if (['staff_expense', 'staff_return'].includes(k) && amt > staffBal(sid)) throw new Error(`${sname} has only Rs ${fmt(staffBal(sid))} in hand. Record the cash handed over first.`)
    const lim = Number(S().approval_limit || 0)
    const status = ['out', 'staff_expense'].includes(k) && lim > 0 && amt > lim && ctx.lvl('cms') < 3 ? 'pending' : 'posted'
    C().seq.cash += 1
    const e = { id: C().seq.cash, entry_no: 'CB-' + d.slice(0, 4) + '-' + String(C().seq.cash).padStart(5, '0'), entry_date: d, kind: k, staff_id: sid, party: (p.party || '').trim() || sname, description: p.description.trim(),
      head: ['out', 'staff_expense'].includes(k) ? p.head.trim() : null, amount: amt, status, photo_path: p.photo_path || null, created_by: ctx.current()?.id, created_at: new Date().toISOString() }
    C().cash.push(e)
    if (status === 'pending') ctx.notifyMod('cms', 3, { type: 'cm_approval', title: 'Expense needs approval: Rs ' + fmt(amt), body: e.description, link: '/cm-cash' })
    return e.id
  }

  return {
    cmSettings: () => ctx.delay(S()),
    async saveCmSettings(v) { need(4, 'change Client Management settings'); if (Number(v.approval_limit) < 0 || Number(v.due_days) < 0) throw new Error('Limits cannot be negative.'); const old = S() || {}; ctx.db.settings.cms = { ...v, accounts: old.accounts, channels: old.channels || v.channels }; ctx.save() },
    // account heads: where client money is received (bank accounts with last 4 digits, wallets)
    async cmAddAccount(p) {
      need(3, 'add account heads')
      const type = ['bank', 'jazzcash', 'easypaisa', 'other'].includes(p.type) ? p.type : 'other'
      const name = (p.name || '').trim(); if (!name) throw new Error(type === 'bank' ? 'Enter the bank name.' : 'Enter the account name.')
      const last4 = (p.last4 || '').trim()
      if (type === 'bank' && !/^\d{4}$/.test(last4)) throw new Error('Enter the last 4 digits of the bank account number.')
      if (last4 && !/^\d{4}$/.test(last4)) throw new Error('Last 4 digits must be exactly 4 numbers.')
      const label = name + (last4 ? ' ••••' + last4 : '')
      const st = S(); const channels = [...(st.channels || [])]
      const accounts = Array.isArray(st.accounts) ? [...st.accounts] : []
      if ([...channels, ...accounts.map((a) => a.label)].some((x) => String(x).toLowerCase() === label.toLowerCase())) throw new Error(`"${label}" is already in the list.`)
      accounts.push({ label, type, name, title: (p.title || '').trim() || null, last4: last4 || null, active: true, added_at: new Date().toISOString() })
      channels.push(label)
      ctx.db.settings.cms = { ...st, accounts, channels }; ctx.save(); return label
    },
    async cmSetAccount(label, active) {
      need(3, 'change account heads')
      const st = S(); let accounts = Array.isArray(st.accounts) ? [...st.accounts] : []
      if (!accounts.some((a) => a.label === label)) {
        if (!(st.channels || []).includes(label)) throw new Error('Account not found.')
        accounts.push({ label, type: 'other', name: label, active: true })
      }
      accounts = accounts.map((a) => (a.label === label ? { ...a, active: !!active } : a))
      const channels = (st.channels || []).filter((c) => c !== label || active)
      if (active && !channels.includes(label)) channels.push(label)
      ctx.db.settings.cms = { ...st, accounts, channels }; ctx.save()
    },
    cmStaff: () => ctx.delay(ctx.lvl('cms') ? [...C().staff].sort((a, b) => a.name.localeCompare(b.name)) : []),
    async saveCmStaff(p) {
      need(3, 'add or edit staff')
      const name = (p.name || '').trim(); if (!name) throw new Error('Enter the staff name.')
      if (C().staff.some((s) => s.id !== Number(p.id) && s.name.toLowerCase() === name.toLowerCase())) throw new Error(`A staff member named "${name}" already exists.`)
      let s = p.id && C().staff.find((x) => x.id === Number(p.id))
      if (!s) { s = { id: Math.max(0, ...C().staff.map((x) => x.id)) + 1, active: true, created_at: new Date().toISOString() }; C().staff.push(s) }
      Object.assign(s, { name, phone: p.phone || null, role: p.role || null }, p.id ? { active: p.active !== false } : {})
      ctx.save(); return s.id
    },
    cmStaffBalances() { const m = {}; C().staff.forEach((s) => (m[s.id] = staffBal(s.id))); return ctx.delay(ctx.lvl('cms') ? m : {}) },
    cmClients() { if (!ctx.lvl('cms')) return ctx.delay([]); const d = dues(); return ctx.delay(C().clients.map((c) => ({ ...c, systems: sysOf(c.id), dues: d[c.id] })).sort((a, b) => a.client_no.localeCompare(b.client_no))) },
    getCmClient(id) {
      need(1, 'view clients')
      const c = client(id); if (!c) throw new Error('Client not found.')
      const st = (x) => ({ ...x, staff: x.staff_id ? { name: staffName(x.staff_id) } : null })
      return ctx.delay({ ...c, systems: sysOf(id), dues: dues()[id], bills: C().bills.filter((b) => b.client_id === id).sort((a, b) => b.period.localeCompare(a.period)),
        payments: C().payments.filter((p) => p.client_id === id).map(st).sort((a, b) => b.pay_date.localeCompare(a.pay_date)),
        complaints: C().complaints.filter((p) => p.client_id === id).map(cplx).sort((a, b) => b.opened_at.localeCompare(a.opened_at)) })
    },
    async saveCmClient(p) { const id = saveClient(p); ctx.save(); return id },
    cmBills(period) { const cl = (id) => { const c = client(id); return c && { client_no: c.client_no, app_id: c.app_id, name: c.name, contact_person: c.contact_person, mobile: c.mobile, area: c.area } }; return ctx.delay(ctx.lvl('cms') ? C().bills.filter((b) => b.period === period).map((b) => ({ ...b, client: cl(b.client_id) })).sort((a, b) => a.bill_no.localeCompare(b.bill_no)) : []) },
    async generateCmBills(month) {
      need(3, 'generate monthly bills')
      const m = ym(month), lim = new Date(); lim.setDate(lim.getDate() + 31)
      if (m > ym(iso(lim))) throw new Error('You can bill at most one month ahead.')
      let n = 0
      C().clients.filter((c) => c.status === 'active' && c.monthly_fee > 0 && c.billing_start <= m && !C().bills.some((b) => b.client_id === c.id && b.period === m && b.kind === 'monthly' && b.status === 'open'))
        .sort((a, b) => a.client_no.localeCompare(b.client_no)).forEach((c) => { addBill({ client_id: c.id, period: m, kind: 'monthly', amount: c.monthly_fee }); n++ })
      ctx.save(); return n
    },
    async addCmBill(p) { const id = addBill(p); ctx.save(); return id },
    async cancelCmBill(id, reason) {
      need(3, 'cancel bills'); if (!(reason || '').trim()) throw new Error('Give a reason for cancelling.')
      const b = C().bills.find((x) => x.id === id); if (!b || b.status !== 'open') throw new Error('Bill not found or already cancelled.')
      Object.assign(b, { status: 'cancelled', cancel_reason: reason }); ctx.save()
    },
    cmPayments(from, to) {
      if (!ctx.lvl('cms')) return ctx.delay([])
      return ctx.delay(C().payments.filter((p) => p.pay_date >= from && p.pay_date <= to).map((p) => { const c = client(p.client_id); return { ...p, client: c && { client_no: c.client_no, name: c.name, mobile: c.mobile }, staff: p.staff_id ? { name: staffName(p.staff_id) } : null } })
        .sort((a, b) => b.pay_date.localeCompare(a.pay_date) || b.receipt_no.localeCompare(a.receipt_no)))
    },
    async recordCmPayment(p) { const id = payment(p); ctx.save(); return id },
    async cancelCmPayment(id, reason) {
      need(3, 'cancel payments'); if (!(reason || '').trim()) throw new Error('Give a reason for cancelling.')
      const p = C().payments.find((x) => x.id === id); if (!p || p.status !== 'posted') throw new Error('Payment not found or already cancelled.')
      const e = C().cash.find((x) => x.payment_id === id && x.status === 'posted')
      if (e) {
        const lc = lastClose(); if (lc && e.entry_date <= lc) throw new Error(`This cash was counted in a closed day (${new Date(lc).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}). It can no longer be cancelled.`)
        if (e.kind === 'collection' && staffBal(e.staff_id) < e.amount) throw new Error('The staff member has already handed in this cash. Cancel the hand-in entry first.')
        Object.assign(e, { status: 'cancelled', cancel_reason: 'Payment cancelled: ' + reason })
      }
      Object.assign(p, { status: 'cancelled', cancel_reason: reason }); ctx.save()
    },
    cmComplaints() { return ctx.delay(ctx.lvl('cms') ? C().complaints.map(cplx).sort((a, b) => b.opened_at.localeCompare(a.opened_at)) : []) },
    cmNextComplaintNo: () => ctx.delay(Number(C().seq.cmp) + 1),
    cmBillStatus: () => ctx.delay(ctx.lvl('cms') ? billDue() : {}),
    cmComplaintLog: (id) => ctx.delay(C().clog.filter((l) => l.complaint_id === id).map((l) => ({ ...l, who: who(l.by_user) && { full_name: who(l.by_user).full_name } })).sort((a, b) => a.at.localeCompare(b.at))),
    async createCmComplaint(p) {
      need(2, 'register complaints')
      if (!(p.description || '').trim()) throw new Error('Describe the complaint.')
      let cl = p.client_id || null
      if (!cl && p.new_client) cl = saveClient({ ...p.new_client, allow_duplicate: true })
      const c = cl && client(cl); if (!c) throw new Error('Choose the client from the list, or add them as a new client.')
      const sid = p.system_id ? Number(p.system_id) : null
      if (sid && !C().systems.some((y) => y.id === sid && y.client_id === c.id)) throw new Error('That system does not belong to this client.')
      C().seq.cmp += 1
      const at = p.opened_at ? new Date(p.opened_at).toISOString() : new Date().toISOString()
      const id = 'cc' + Date.now()
      const st = p.staff_id ? Number(p.staff_id) : null
      C().complaints.push({ id, complaint_no: String(C().seq.cmp), client_id: c.id, system_id: sid, contact_person: (p.contact_person || '').trim() || c.contact_person, contact_no: (p.contact_no || '').trim() || c.mobile,
        opened_at: at, category: p.category || null, description: p.description.trim(), priority: p.priority || 'normal', staff_id: st, status: st ? 'in_progress' : 'new', resolved_at: null, resolution: null,
        equipment_changed: false, parts: null, charge: 0, bill_id: null, created_by: ctx.current()?.id, created_at: new Date().toISOString() })
      const log = (a, n) => C().clog.push({ id: C().clog.length + 1, complaint_id: id, at: new Date().toISOString(), by_user: ctx.current()?.id, action: a, note: n || null })
      log('opened', p.description.trim()); if (st) log('assigned', staffName(st))
      if (p.priority === 'urgent') ctx.notifyMod('cms', 3, { type: 'cm_complaint', title: 'Urgent complaint #' + C().seq.cmp, body: p.description.trim(), link: '/cm-complaints' })
      ctx.save(); return id
    },
    async cmComplaintAction(id, action, p = {}) {
      need(2, 'update complaints')
      const c = C().complaints.find((x) => x.id === id); if (!c) throw new Error('Complaint not found.')
      const closed = ['done', 'cancelled'].includes(c.status), note = (p.note || '').trim(), amt = Number(p.charge || 0), chg = !!p.equipment_changed
      const log = (a, n) => C().clog.push({ id: C().clog.length + 1, complaint_id: id, at: new Date().toISOString(), by_user: ctx.current()?.id, action: a, note: n || null })
      if (action === 'assign') {
        const s = C().staff.find((x) => x.id === Number(p.staff_id) && x.active); if (!s) throw new Error('Choose an active technician.')
        if (closed) throw new Error('This complaint is closed. Reopen it first.')
        Object.assign(c, { staff_id: s.id, status: 'in_progress' }); log('assigned', s.name)
      } else if (action === 'update') {
        if (closed) throw new Error('This complaint is closed. Reopen it first.')
        if (p.system_id && !C().systems.some((y) => y.id === Number(p.system_id) && y.client_id === c.client_id)) throw new Error('That system does not belong to this client.')
        if (p.contact_person != null) c.contact_person = p.contact_person
        if (p.contact_no != null) c.contact_no = p.contact_no
        if ('system_id' in p) c.system_id = p.system_id ? Number(p.system_id) : null
        if (p.category != null) c.category = p.category
        if (p.priority) c.priority = p.priority
        if ((p.description || '').trim()) c.description = p.description.trim()
        log('edited')
      } else if (action === 'done') {
        if (closed) throw new Error('This complaint is already closed.')
        if (!note) throw new Error('Write what was done to resolve it.')
        if (!c.staff_id && !p.staff_id) throw new Error('Choose the technician who attended it.')
        if (chg && !(p.parts || '').trim()) throw new Error('Write which equipment or parts were changed.')
        if (amt < 0) throw new Error('Amount cannot be negative.')
        if (p.pay && p.pay.mode === 'online' && amt > 0 && !(p.pay.channel || '').trim()) throw new Error('Choose how the online payment came (bank, JazzCash, Easypaisa...).')
        Object.assign(c, { status: 'done', resolved_at: new Date().toISOString(), resolution: note, staff_id: p.staff_id ? Number(p.staff_id) : c.staff_id, equipment_changed: chg, parts: chg ? p.parts.trim() : null })
        log('resolved', note + (chg ? ' · Changed: ' + p.parts.trim() : '') + (amt > 0 ? ' · Rs ' + fmt(amt) : ''))
        invoice(c, amt, p.pay)
      } else if (action === 'invoice') {
        if (c.status !== 'done') throw new Error('Close the complaint first, then make the invoice.')
        if (!(amt > 0)) throw new Error('Enter the amount.')
        invoice(c, amt, p.pay); log('invoiced', 'Rs ' + fmt(amt))
      } else if (action === 'cancel') {
        if (closed) throw new Error('This complaint is already closed.'); if (!note) throw new Error('Give a reason for cancelling.')
        Object.assign(c, { status: 'cancelled', resolved_at: new Date().toISOString(), resolution: note }); log('cancelled', note)
      } else if (action === 'reopen') {
        need(3, 'reopen complaints'); if (!closed) throw new Error('This complaint is still open.')
        Object.assign(c, { status: c.staff_id ? 'in_progress' : 'new', resolved_at: null }); log('reopened', note)
      } else if (action === 'note') { if (!note) throw new Error('Write the note.'); log('note', note) }
      ctx.save()
    },
    cmCash(from, to) {
      if (!ctx.lvl('cms')) return ctx.delay({ rows: [], opening: 0, closings: [] })
      const prev = addDays(from, -1)
      return ctx.delay({ rows: C().cash.filter((x) => x.entry_date >= from && x.entry_date <= to).map((x) => ({ ...x, staff: x.staff_id ? { name: staffName(x.staff_id) } : null, payment: x.payment_id ? ((y) => (y ? { ...y, client: ((c) => c && { client_no: c.client_no, name: c.name, mobile: c.mobile })(client(y.client_id)), staff: y.staff_id ? { name: staffName(y.staff_id) } : null } : null))(C().payments.find((y) => y.id === x.payment_id)) : null, author: who(x.created_by) && { full_name: who(x.created_by).full_name }, approver: who(x.approved_by) && { full_name: who(x.approved_by).full_name } }))
        .sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.id - b.id), opening: box(prev), closings: [...C().closings].sort((a, b) => b.close_date.localeCompare(a.close_date)) })
    },
    cmPending: () => ctx.delay(ctx.lvl('cms') ? C().cash.filter((x) => x.status === 'pending').map((x) => ({ ...x, staff: x.staff_id ? { name: staffName(x.staff_id) } : null, author: who(x.created_by) && { full_name: who(x.created_by).full_name } })) : []),
    async cmCashEntry(p) { const id = cashEntry(p); ctx.save(); return id },
    async cmCashDecide(id, approve, note) {
      need(3, 'approve expenses')
      const e = C().cash.find((x) => x.id === id); if (!e || e.status !== 'pending') throw new Error('This entry is not waiting for approval.')
      if (e.created_by === ctx.current()?.id && !ctx.current()?.is_master) throw new Error('You cannot approve your own entry.')
      const lc = lastClose(); if (lc && e.entry_date <= lc) throw new Error('That day is already closed.')
      if (approve && e.kind === 'staff_expense' && e.amount > staffBal(e.staff_id)) throw new Error('The staff member no longer has enough cash in hand for this.')
      Object.assign(e, { status: approve ? 'posted' : 'rejected', approved_by: ctx.current()?.id, approved_at: new Date().toISOString(), decision_note: note || null })
      ctx.notify(e.created_by, { type: 'cm_decision', title: e.entry_no + (approve ? ' approved' : ' rejected'), body: note || e.description, link: '/cm-cash' })
      ctx.save()
    },
    async cmCashCancel(id, reason) {
      need(3, 'cancel cash entries'); if (!(reason || '').trim()) throw new Error('Give a reason for cancelling.')
      const e = C().cash.find((x) => x.id === id); if (!e || !['posted', 'pending'].includes(e.status)) throw new Error('Entry not found or already cancelled.')
      const lc = lastClose(); if (lc && e.entry_date <= lc) throw new Error('That day is closed; entries can no longer be cancelled.')
      if (e.payment_id) throw new Error('This line comes from receipt ' + (C().payments.find((x) => x.id === e.payment_id)?.receipt_no || '') + '. Cancel the payment instead.')
      if (e.kind === 'handover' && e.status === 'posted' && staffBal(e.staff_id) < e.amount) throw new Error('The staff member has already spent part of this cash. Cancel those entries first.')
      Object.assign(e, { status: 'cancelled', cancel_reason: reason }); ctx.save()
    },
    async cmCloseDay(d, counted, note) {
      need(3, 'close the cash book')
      const lc = lastClose()
      if (d > today()) throw new Error('You cannot close a future date.')
      if (lc && d <= lc) throw new Error(`Already closed up to ${new Date(lc).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}.`)
      if (C().cash.some((x) => x.status === 'pending' && x.entry_date <= d)) throw new Error('Some expenses up to this date still need approval.')
      if (counted === '' || counted == null || Number(counted) < 0) throw new Error('Enter the cash counted.')
      const bk = box(d), diff = Number(counted) - bk
      if (diff !== 0 && !(note || '').trim()) throw new Error(`Counted cash differs from the book by Rs ${fmt(diff)}. Write a note explaining it.`)
      C().closings.push({ close_date: d, book_balance: bk, counted: Number(counted), difference: diff, note: note || null, closed_by: ctx.current()?.id, closed_at: new Date().toISOString() })
      ctx.save(); return diff
    },
    cmBoxBalance: (d) => ctx.delay(box(d)),
    cmMonthReport(y) {
      if (!ctx.lvl('cms')) return ctx.delay([])
      const out = []
      for (let i = 1; i <= 12; i++) {
        const m = `${y}-${String(i).padStart(2, '0')}-01`, k = m.slice(0, 7)
        const billed = C().bills.filter((b) => b.status === 'open' && b.period === m).reduce((a, b) => a + b.amount, 0)
        const ps = C().payments.filter((p) => p.status === 'posted' && p.pay_date.startsWith(k))
        const cash = ps.filter((p) => p.mode === 'cash').reduce((a, p) => a + p.amount, 0), online = ps.filter((p) => p.mode === 'online').reduce((a, p) => a + p.amount, 0)
        const cs = C().complaints.filter((c) => c.opened_at.startsWith(k))
        out.push({ month: m, billed, cash, online, received: cash + online, balance: billed - cash - online, complaints: cs.length, done: cs.filter((c) => c.status === 'done').length,
          pending: cs.filter((c) => c.status === 'new').length, in_progress: cs.filter((c) => c.status === 'in_progress').length, cancelled: cs.filter((c) => c.status === 'cancelled').length,
          expenses: C().cash.filter((x) => x.status === 'posted' && ['out', 'staff_expense'].includes(x.kind) && x.entry_date.startsWith(k)).reduce((a, x) => a + x.amount, 0) })
      }
      return ctx.delay(out)
    },
    async cmImport(kind, rows) {
      need(4, 'import data')
      if (!Array.isArray(rows) || !rows.length) throw new Error('Nothing to import.')
      if (rows.length > 5000) throw new Error('Import at most 5,000 rows at a time.')
      const errors = []; let ok = 0
      const findClient = (v) => { const t = String(v || '').trim().toLowerCase(), mn = t.replace(/\D/g, '').slice(-10); return C().clients.filter((c) => c.client_no.toLowerCase() === t || c.name.toLowerCase() === t || (c.app_id || '').toLowerCase() === t || (c.file_no || '') === t || (mn.length === 10 && c.mobile_norm === mn)).sort((a, b) => (b.status === 'active') - (a.status === 'active'))[0] }
      const staffId = (v) => { const n = String(v || '').trim(); if (!n) return null; let s = C().staff.find((x) => x.name.toLowerCase() === n.toLowerCase()); if (!s) { s = { id: Math.max(0, ...C().staff.map((x) => x.id)) + 1, name: n, active: true, created_at: new Date().toISOString() }; C().staff.push(s) } return s.id }
      rows.forEach((r, i) => {
        try {
          let cl = null
          if (!['clients', 'staff'].includes(kind)) { cl = findClient(r.client); if (kind !== 'cash' && !cl) throw new Error(`Client "${r.client ?? ''}" not found`) }
          if (kind === 'staff') { if (!staffId(r.staff || r.name)) throw new Error('Name is empty') }
          else if (kind === 'clients') {
            const st = String(r.status || '').toLowerCase()
            const sys = [r.sys_type && { system_type: String(r.sys_type).trim(), install_date: r.install_date || null }, r.sys_type2 && { system_type: String(r.sys_type2).trim(), install_date: r.install_date2 || r.install_date || null }].filter(Boolean)
            saveClient({ ...r, allow_duplicate: true, status: st.startsWith('no') ? 'paused' : st.startsWith('clos') ? 'closed' : 'active', systems: sys })
          }
          else if (kind === 'bills') { if (!r.period) throw new Error('Month missing or not understood'); addBill({ client_id: cl.id, period: r.period, amount: r.amount, kind: (r.description || '').trim() ? r.kind || 'extra' : 'monthly', description: r.description }) }
          else if (kind === 'payments') { if (!r.pay_date) throw new Error('Date missing or not understood'); const cash = String(r.mode || 'cash').toLowerCase().startsWith('cash'); payment({ client_id: cl.id, pay_date: r.pay_date, amount: r.amount, mode: cash ? 'cash' : 'online', channel: cash ? null : r.channel || 'Other', reference: r.reference, staff_id: staffId(r.staff), notes: 'Imported' }, true) }
          else if (kind === 'complaints') {
            const st = { done: 'done', pending: 'new', 'in progress': 'in_progress', canceled: 'cancelled', cancelled: 'cancelled' }[String(r.status || '').toLowerCase()] || 'new'
            const at = r.opened_at ? new Date(r.opened_at).toISOString() : new Date().toISOString()
            C().seq.cmp += 1
            C().complaints.push({ id: 'cc' + Date.now() + i, complaint_no: String(C().seq.cmp), client_id: cl.id, system_id: null, contact_person: cl.contact_person, contact_no: cl.mobile, equipment_changed: false, parts: null, charge: 0, bill_id: null, opened_at: at, category: r.category || null, description: (r.description || '').trim() || 'Imported complaint', priority: 'normal',
              staff_id: staffId(r.staff), status: st, resolved_at: ['done', 'cancelled'].includes(st) ? at : null, resolution: ['done', 'cancelled'].includes(st) ? 'Imported' : null, created_by: ctx.current()?.id, created_at: at })
          } else if (kind === 'cash') {
            if (!(Number(r.amount) > 0)) throw new Error('Amount missing')
            const k = ['in', 'out', 'handover', 'staff_expense', 'staff_return'].includes(r.kind) ? r.kind : 'out'
            const sid = staffId(r.staff)
            const lc = lastClose(), d = r.entry_date || today()
            if (lc && d <= lc) throw new Error('Cash book is closed up to ' + new Date(lc).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }))
            C().seq.cash += 1
            C().cash.push({ id: C().seq.cash, entry_no: 'CB-' + d.slice(0, 4) + '-' + String(C().seq.cash).padStart(5, '0'), entry_date: d, kind: k, staff_id: sid, party: (r.party || '').trim() || r.staff || null,
              description: (r.description || '').trim() || 'Imported', head: (r.head || '').trim() || (['out', 'staff_expense'].includes(k) ? 'Miscellaneous' : null), amount: Number(r.amount), status: 'posted', created_by: ctx.current()?.id, created_at: new Date().toISOString() })
          } else throw new Error('Unknown import type ' + kind)
          ok++
        } catch (e) { errors.push({ row: i + 1, error: e.message }) }
      })
      ctx.save()
      return { imported: ok, failed: errors.length, errors }
    },
    async uploadCmPhoto(file) {
      need(2, 'attach bill photos')
      if (file.size > 3 * 1024 * 1024) throw new Error('Photo is larger than 3 MB.')
      return await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error('Could not read the photo.')); fr.readAsDataURL(file) })
    },
    cmPhotoUrl: (path) => ctx.delay(path),
    async cmComplaintPhoto(id, path) { need(2, 'add photos'); const x = C().complaints.find((k) => k.id === id); if (!x) throw new Error('Complaint not found.'); x.photos = [...(x.photos || []), path]; ctx.save() },
    cmCashHolding() { return ctx.delay(cashHolding()) },
  }
}
