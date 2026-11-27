// Demo backend: same functions as the Supabase API, data kept in browser memory.
// Mirrors the Supabase rules (stage to status, follow-up sync, duplicate mobile, users see only their own leads).
import { normPhone, today } from '../lib/util'
import { seedCm, cmDemo, CMS_DEFAULTS } from './demoCm'
import { seedErp, erpDemo, IMPORT_DEFAULTS, TENDER_DEFAULTS } from './demoErp'

const KEY = 'asg-crm-demo-v1'
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2))
const now = () => new Date().toISOString()
const daysAgo = (n, h = 10) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, 0, 0, 0); return d.toISOString() }
const daysAhead = (n, h = 11) => daysAgo(-n, h)

const STAGES = [
  ['New Inquiry', 10], ['Contacted', 20], ['Requirement / Site Survey', 35], ['Quotation Sent', 50],
  ['Negotiation', 70], ['Won', 100], ['Lost', 0],
].map(([name, probability], i) => ({ id: i + 1, name, sort: i + 1, probability, is_won: name === 'Won', is_lost: name === 'Lost' }))
const SOURCES = ['Website', 'Google My Business', 'Facebook / Instagram', 'WhatsApp', 'Phone Call', 'Walk-in', 'Referral',
  'Tender', 'Existing Client', 'Email Outreach', 'LinkedIn', 'Exhibition / Event'].map((name, i) => ({ id: i + 1, name, active: true }))
const CATS = ['Baggage Handling System', 'Parking Guidance System', 'Boom Barrier / Access Control', 'Electric Fence',
  'CCTV / Security', 'Conveyor', 'Maintenance / AMC', 'Other'].map((name, i) => ({ id: i + 1, name, active: true }))
const USERS = [
  { id: 'u-owner', full_name: 'Demo Master Admin', role: 'owner', is_master: true, active: true, email: 'owner@demo' },
  { id: 'u-sales1', full_name: 'Bilal (CRM Manager)', role: 'sales', active: true, email: 'bilal@demo' },
  { id: 'u-sales2', full_name: 'Sana (Sales)', role: 'sales', active: true, email: 'sana@demo' },
  { id: 'u-tender', full_name: 'Usman (Tender)', role: 'tender', active: true, email: 'usman@demo' },
  { id: 'u-store', full_name: 'Kamran (Store Admin)', role: 'viewer', active: true, email: 'kamran@demo' },
  { id: 'u-acc', full_name: 'Hina (Accounts Manager)', role: 'viewer', active: true, email: 'hina@demo' },
  { id: 'u-hr', full_name: 'Nadia (HR Manager)', role: 'viewer', active: true, email: 'nadia@demo' },
  { id: 'u-svc', full_name: 'Faraz (Service Manager)', role: 'viewer', active: true, email: 'faraz@demo' },
  { id: 'u-tech', full_name: 'Zubair (Service Engineer)', role: 'viewer', active: true, email: 'zubair@demo' },
  { id: 'u-pur', full_name: 'Tahir (Purchase Officer)', role: 'viewer', active: true, email: 'tahir@demo' },
  { id: 'u-cmm', full_name: 'Saad (Client Management)', role: 'viewer', active: true, email: 'saad@demo' },
  { id: 'u-cmf', full_name: 'Kamil (Cashier)', role: 'viewer', active: true, email: 'kamil@demo' },
  { id: 'u-imp', full_name: 'Omar (Import Officer)', role: 'viewer', active: true, email: 'omar@demo' },
  { id: 'u-pm', full_name: 'Imran (Project Manager)', role: 'viewer', active: true, email: 'imran@demo' },
]
const LV = { view: 1, user: 2, manager: 3, admin: 4 }
const MODULES = ['crm', 'store', 'purchase', 'import', 'sales', 'hr', 'payroll', 'service', 'accounts', 'projects', 'reports', 'cms', 'assets']
const STORES = ['Store 1 (Main)', 'Store 2', 'Store 3', 'Site Store'].map((name, i) => ({ id: i + 1, name, active: true }))
const ICATS = ['BHS Parts', 'Conveyor / Belts', 'Motors / Gearboxes', 'Sensors', 'PLC / Electrical', 'Boom Barrier', 'Electric Fence',
  'CCTV / Security', 'Parking System', 'Cables', 'Tools', 'Consumables', 'Other'].map((name, i) => ({ id: i + 1, name, active: true }))
export const HR_DOC_TYPES = [['CNIC (ID card) copy', true, true], ['Police verification / character certificate', true, true], ['CV / resume', true, false], ['Photo', true, false], ['Educational certificates', false, false],
  ['Experience letters', false, false], ['Appointment letter (signed)', true, false], ['Guarantor / undertaking', false, false], ['Medical certificate', false, true], ['Driving license', false, true]].map(([name, required, expiry]) => ({ name, required, expiry }))
export const HR_DEFAULTS = { doc_types: HR_DOC_TYPES, working_days: 26, weekly_off: 'Sunday', late_grace_minutes: 15, lates_per_absent: 3, ot_multiplier: 1, work_hours_per_day: 8, salary_day: 7, deduct_absent: true, deduct_late: true, pay_overtime: true, half_day_factor: 0.5 }
export const SVC_DEFAULTS = { sla_hours_urgent: 4, sla_hours_high: 24, sla_hours_normal: 48, sla_hours_low: 72, default_warranty_months: 12, visit_charge: 3000 }
export const PUR_DEFAULTS = { po_approval_amount: 500000, default_tax_percent: 18, default_payment_days: 30,
  po_terms: '1. Please quote our PO number on the invoice and delivery challan.\n2. Goods must match the specification; rejected goods will be returned at supplier cost.\n3. Payment as per agreed terms after receipt of goods and correct invoice.' }
export const QUOTE_DEFAULTS = {
  tax_percent: 18, approval_discount_pct: 10, approval_amount: 5000000, validity_days: 30,
  company_name: 'ASG Systems', company_tagline: 'Security & Automation Solutions', company_address: 'Lahore, Pakistan',
  company_phone: '', company_email: 'info@asg.com.pk', company_web: 'asg.com.pk', company_ntn: '', bank_details: '',
  terms: '1. Prices are in Pak Rupees and valid until the date shown.\n2. Payment: 50% advance with purchase order, balance on delivery / installation.\n3. Delivery: 2 to 4 weeks from advance payment, subject to stock.\n4. Warranty: 12 months from installation against manufacturing defects.\n5. Civil work, electrical supply and permissions are in client scope unless stated.',
}
const svgPhoto = (label, color) => 'data:image/svg+xml;utf8,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180"><rect width="240" height="180" fill="${color}"/><text x="120" y="98" font-family="Arial" font-size="20" fill="#fff" text-anchor="middle">${label}</text></svg>`)

function seed() {
  const companies = [
    ['City Centre Mall', 'Mall', 'Lahore'], ['Al-Noor Hospital', 'Hospital', 'Lahore'], ['Green Valley Housing', 'Housing Society', 'Islamabad'],
    ['Skyline Plaza', 'Commercial', 'Karachi'], ['Metro Logistics', 'Warehouse', 'Lahore'], ['Riverside Hotel', 'Hotel', 'Multan'],
    ['Model Heights Society', 'Housing Society', 'Lahore'], ['Northern Airport Authority (demo)', 'Airport', 'Peshawar'],
  ].map(([name, type, city], i) => ({ id: 'c' + i, name, type, city, area: ['Gulberg', 'DHA', 'F-7', 'Clifton', 'Kot Lakhpat', 'Cantt', 'Model Town', 'Airport Rd'][i],
    house_no: String(10 + i * 7), street: 'Main Blvd', phone: '', email: '', is_client: i === 4, created_by: 'u-owner', created_at: daysAgo(40 - i), updated_at: daysAgo(10) }))
  const people = ['Imran Qureshi', 'Dr. Ayesha Khan', 'Faisal Mehmood', 'Hamza Siddiqui', 'Tariq Javed', 'Nadia Hussain', 'Kashif Ali', 'Engr. Waqas Ahmed']
  const contacts = people.map((full_name, i) => ({ id: 'p' + i, company_id: 'c' + i, full_name, designation: ['GM', 'Admin Head', 'Project Manager', 'Facility Manager', 'Owner', 'GM Operations', 'Secretary', 'Director Engg.'][i],
    mobile: `0300-12345${String(10 + i)}`, whatsapp: `0300-12345${String(10 + i)}`, email: '', city: companies[i].city, area: companies[i].area,
    house_no: companies[i].house_no, street: 'Main Blvd', created_by: 'u-owner', created_at: daysAgo(40 - i) }))
  contacts.forEach((c) => (c.mobile_norm = normPhone(c.mobile)))
  const L = [
    ['Parking guidance — 3 floors', 0, 1, 2, 4, 1850000, 'hot', 'u-sales1', 2, 1],
    ['Boom barriers + RFID, 2 gates', 1, 3, 3, 2, 650000, 'high', 'u-sales1', 5, 2],
    ['Electric fence — boundary 2.4 km', 2, 7, 4, 3, 3200000, 'high', 'u-sales2', 1, 3],
    ['Parking system upgrade', 3, 2, 2, 1, 900000, 'normal', 'u-sales2', 9, 0],
    ['Conveyor for warehouse', 4, 9, 6, 5, 2400000, 'hot', 'u-sales1', 0, 1],
    ['CCTV + access control', 5, 4, 5, 2, 420000, 'normal', 'u-sales2', 12, -1],
    ['Boom barrier — society main gate', 6, 5, 3, 1, 280000, 'low', 'u-sales1', 3, 0],
    ['BHS maintenance contract (tender)', 7, 8, 7, 4, 5500000, 'hot', 'u-tender', 1, 4],
    ['Electric fence repair', 6, 6, 4, 7, 150000, 'normal', 'u-sales2', 20, null],
    ['Parking guidance — basement', 0, 10, 2, 6, 1200000, 'high', 'u-sales1', 25, null],
  ]
  const leads = [], acts = []
  L.forEach(([title, ci, src, cat, stage, val, pr, ass, ago, fu], i) => {
    const id = 'l' + i
    const st = STAGES[stage - 1]
    leads.push({ id, lead_no: `L-2026-${String(i + 1).padStart(4, '0')}`, title, company_id: 'c' + ci, contact_id: 'p' + ci,
      source_id: src, category_id: cat, stage_id: stage, status: st.is_won ? 'won' : st.is_lost ? 'lost' : 'open',
      lost_reason: st.is_lost ? 'Price too high' : null, priority: pr, est_value: val, assigned_to: ass, created_by: ass,
      requirement: '', city: companies[ci].city, created_at: daysAgo(ago + 6), updated_at: daysAgo(ago),
      first_response_at: daysAgo(ago + 5), tender_no: src === 8 ? 'T-NAA-2026-117' : null, tender_deadline: src === 8 ? daysAhead(6, 14) : null,
      expected_close: daysAhead(20 + i).slice(0, 10) })
    acts.push({ id: uid(), lead_id: id, type: 'call', summary: 'First call — understood requirement', done: true, created_by: ass, created_at: daysAgo(ago + 5) })
    if (stage >= 4) acts.push({ id: uid(), lead_id: id, type: 'quotation', summary: 'Quotation sent', done: true, created_by: ass, created_at: daysAgo(ago + 1) })
    if (fu !== null) acts.push({ id: uid(), lead_id: id, type: 'followup', summary: 'Follow-up call', done: false, due_at: fu < 0 ? daysAgo(-fu, 12) : daysAhead(fu, 11), created_by: ass, created_at: daysAgo(ago) })
  })
  const access = [
    { user_id: 'u-sales1', module: 'crm', level: 'manager' }, { user_id: 'u-sales2', module: 'crm', level: 'user' },
    { user_id: 'u-tender', module: 'crm', level: 'user' }, { user_id: 'u-store', module: 'store', level: 'admin' },
    { user_id: 'u-sales2', module: 'store', level: 'view' }, { user_id: 'u-acc', module: 'accounts', level: 'manager' },
    { user_id: 'u-hr', module: 'hr', level: 'manager' }, { user_id: 'u-svc', module: 'service', level: 'manager' }, { user_id: 'u-tech', module: 'service', level: 'user' }, { user_id: 'u-pur', module: 'purchase', level: 'user' }, { user_id: 'u-pur', module: 'store', level: 'view' },
    { user_id: 'u-svc', module: 'crm', level: 'view' }, { user_id: 'u-hr', module: 'payroll', level: 'manager' },
    { user_id: 'u-cmm', module: 'cms', level: 'manager' }, { user_id: 'u-cmf', module: 'cms', level: 'user' }, { user_id: 'u-cmf', module: 'accounts', level: 'user' },
    { user_id: 'u-imp', module: 'import', level: 'manager' }, { user_id: 'u-imp', module: 'store', level: 'view' },
    { user_id: 'u-pm', module: 'projects', level: 'user' }, { user_id: 'u-store', module: 'assets', level: 'manager' }, { user_id: 'u-hr', module: 'assets', level: 'user' }, { user_id: 'u-pm', module: 'store', level: 'view' },
  ]
  const I = [['Geared motor 1.5 kW', 3, 'pcs', 'SEW', 15, '#7a0000', 62000], ['Conveyor belt PVC 800mm', 2, 'meter', 'Habasit', 300, '#444', 4800],
    ['Photo-eye sensor', 4, 'pcs', 'SICK', 30, '#0e7c86', 12500], ['Boom barrier 4m arm', 6, 'pcs', 'ASG', 5, '#990000', 185000],
    ['Energizer 12J', 7, 'pcs', 'Revolt', 3, '#2e8b57', 78000], ['Cable 4 core 2.5mm', 10, 'meter', 'Pakistan Cables', 500, '#5b3fa0', 320]]
  const items = I.map(([name, cat, unit, brand, min, col, sale], i) => ({ id: 'it' + i, item_code: 'ITM-' + String(i + 1).padStart(5, '0'), name,
    category_id: cat, unit, brand, model: '', min_level: min, rack: 'R' + (i + 1), active: true, photos: [], photo_url: svgPhoto(name.split(' ')[0], col),
    purchase_rate: null, sale_rate: sale, created_at: daysAgo(30 - i) }))
  const extraUsers = [{ id: 'u-new', full_name: 'Ali Khan (new sign-up)', email: 'ali@demo', role: 'sales', status: 'pending', active: true, requested_at: daysAgo(0, 9) }]
  const notifs = [{ id: 1, user_id: 'u-owner', type: 'signup_request', title: 'New account request', body: 'Ali Khan (ali@demo) created an account and is waiting for approval.', link: '/users', ref_id: 'u-new', read_at: null, created_at: daysAgo(0, 9) }]
  // stock: opening GRNs, one issue, one returnable gate pass (overdue)
  const moves = [], ledger = [], gps = []
  const seqs = { in: 0, out: 0, transfer: 0, adjust: 0, gp: 0 }
  const pre = { in: 'GRN', out: 'ISS', transfer: 'TRF', adjust: 'ADJ' }
  const addMove = (type, store_id, lines, extra = {}, ago = 5) => {
    seqs[type] += 1
    const id = 'mv' + moves.length
    const m = { id, move_no: `${pre[type]}-2026-${String(seqs[type]).padStart(4, '0')}`, type, store_id, to_store_id: extra.to || null,
      move_date: daysAgo(ago).slice(0, 10), party: extra.party || null, reference: extra.ref || null, project: extra.project || null,
      notes: null, status: 'posted', created_by: 'u-store', created_at: daysAgo(ago, 11),
      lines: lines.map(([it, qty, rate], k) => ({ id: id + '-' + k, item_id: it, qty, rate: rate || null, remarks: null })) }
    moves.push(m)
    m.lines.forEach((l) => {
      const sign = type === 'out' || type === 'transfer' ? -1 : 1
      ledger.push({ id: ledger.length + 1, move_id: id, item_id: l.item_id, store_id, qty: sign * l.qty, rate: l.rate, reversal: false, at: m.created_at })
      if (type === 'transfer') ledger.push({ id: ledger.length + 1, move_id: id, item_id: l.item_id, store_id: extra.to, qty: l.qty, reversal: false, at: m.created_at })
    })
    return m
  }
  addMove('in', 1, [['it0', 20, 45000], ['it1', 900, 3200], ['it2', 60, 8500], ['it3', 8, 38000], ['it4', 6, 52000], ['it5', 1500, 210]], { party: 'Various suppliers', ref: 'Opening stock' }, 20)
  addMove('transfer', 1, [['it1', 300], ['it2', 15]], { to: 2 }, 12)
  const iss = addMove('out', 1, [['it0', 14], ['it2', 20]], { party: 'Lahore Airport site', project: 'AIIAP BHS', ref: 'MR-118' }, 6)
  addMove('in', 3, [['it5', 400, 205]], { party: 'Pakistan Cables', ref: 'INV-7781' }, 3)
  seqs.gp = 1
  gps.push({ id: 'gp0', gp_no: 'GP-2026-0001', direction: 'out', returnable: true, expected_return: daysAgo(2).slice(0, 10), move_id: iss.id, store_id: 1,
    party: 'Lahore Airport site', person: 'Rashid Mehmood', person_phone: '0301-5550000', vehicle_no: 'LEA-4512', destination: 'AIIAP Terminal 1',
    purpose: 'Motors for conveyor line 3 (spare, return unused)', notes: null, status: 'exited', exited_at: daysAgo(6, 12), created_by: 'u-store', created_at: daysAgo(6, 11),
    lines: [{ id: 1, item_id: 'it0', description: null, qty: 14, returned_qty: 0 }, { id: 2, item_id: 'it2', description: null, qty: 20, returned_qty: 0 }] })
  // quotations: sent (lead 0), pending approval (tender lead 7), accepted rev 1 (lead 4)
  const quotes = []
  const mkQ = (n, rev, li, status, disc, lines, ago, extra = {}) => {
    const l = leads[li]
    const q = { id: 'q' + quotes.length, quote_no: `Q-2026-${String(n).padStart(4, '0')}`, revision: rev, lead_id: l.id, company_id: l.company_id, contact_id: l.contact_id,
      subject: l.title, quote_date: daysAgo(ago).slice(0, 10), valid_until: daysAgo(ago - 30).slice(0, 10), tax_percent: 18, discount_percent: disc,
      status, terms: QUOTE_DEFAULTS.terms, notes: null, created_by: l.assigned_to, created_at: daysAgo(ago, 12), sent_at: ['sent', 'accepted', 'revised'].includes(status) ? daysAgo(ago, 15) : null,
      items: lines.map(([item_id, description, qty, unit, rate], k) => ({ id: 'qi' + quotes.length + '-' + k, sort: k + 1, item_id, description, details: null, qty, unit, rate })), ...extra }
    quotes.push(q)
    return q
  }
  mkQ(1, 0, 0, 'sent', 5, [[null, 'Parking guidance controller + software', 1, 'set', 650000], [null, 'Ultrasonic bay sensor with LED indicator', 180, 'pcs', 5200], [null, 'Installation, cabling and commissioning', 1, 'job', 180000]], 3)
  const r0 = mkQ(2, 0, 4, 'revised', 3, [['it0', 'Geared motor 1.5 kW', 12, 'pcs', 62000], ['it1', 'Conveyor belt PVC 800mm', 220, 'meter', 4800], [null, 'Fabrication and installation', 1, 'job', 520000]], 14)
  mkQ(2, 1, 4, 'accepted', 6, r0.items.map((i) => [i.item_id, i.description, i.qty, i.unit, i.rate]), 6, { parent_id: r0.id, parent_status: 'sent', decided_at: daysAgo(1), decision_note: 'PO received' })
  mkQ(3, 0, 7, 'pending_approval', 15, [[null, 'BHS preventive maintenance — 12 months (AMC)', 12, 'month', 410000], [null, 'Spare parts kit (motors, belts, sensors)', 1, 'lot', 1250000]], 1)
  // cash & bank: opening balances, one advance received, claims, a deposit, yesterday closed
  const day = (n) => daysAgo(n).slice(0, 10)
  const cash = { accounts: [
      { id: 1, name: 'Cash in Hand (Head Office)', kind: 'cash', active: true }, { id: 2, name: 'Petty Cash (Site)', kind: 'cash', active: true },
      { id: 3, name: 'HBL Current', kind: 'bank', bank_name: 'HBL', account_no: '0042-7781', active: true }, { id: 4, name: 'Meezan Bank', kind: 'bank', bank_name: 'Meezan', account_no: '0113-5520', active: true }],
    book: [], receipts: [], claims: [], transfers: [], closings: [], seq: { rcv: 0, exp: 0, cft: 0 } }
  const post = (account_id, txn_date, amount, source_type, source_id, doc_no, party, description, by = 'u-acc') =>
    cash.book.push({ id: cash.book.length + 1, account_id, txn_date, amount, source_type, source_id, doc_no, party, description, created_by: by, created_at: txn_date + 'T10:00:00.000Z' })
  post(1, day(10), 250000, 'opening', null, 'OPENING', null, 'Opening balance', 'u-owner')
  post(2, day(10), 40000, 'opening', null, 'OPENING', null, 'Opening balance', 'u-owner')
  post(3, day(10), 3800000, 'opening', null, 'OPENING', null, 'Opening balance', 'u-owner')
  post(4, day(10), 1250000, 'opening', null, 'OPENING', null, 'Opening balance', 'u-owner')
  cash.seq.rcv = 1
  cash.receipts.push({ id: 'rc0', receipt_no: 'RCV-2026-0001', receipt_date: day(1), account_id: 3, company_id: 'c4', quotation_id: 'q2', received_from: 'Metro Logistics', amount: 1500000,
    mode: 'bank_transfer', instrument_no: 'IBFT 88231', purpose: 'Advance payment', status: 'posted', created_by: 'u-acc', created_at: daysAgo(1, 12) })
  post(3, day(1), 1500000, 'receipt', 'rc0', 'RCV-2026-0001', 'Metro Logistics', 'Advance payment · Q-2026-0002')
  const claim = (n, who, cat, amt, desc, status, ago, extra = {}) => {
    cash.seq.exp = n
    const c = { id: 'ex' + n, claim_no: 'EXP-2026-' + String(n).padStart(4, '0'), claim_date: day(ago), claimant: who, category: cat, amount: amt, description: desc, project: extra.project || null,
      bill_ref: null, status, created_at: daysAgo(ago, 9), decided_by: status !== 'submitted' ? 'u-acc' : null, decided_at: status !== 'submitted' ? daysAgo(ago, 15) : null,
      decision_note: extra.note || null, paid_account: extra.acc || null, paid_at: status === 'paid' ? daysAgo(ago, 16) : null }
    cash.claims.push(c)
    if (status === 'paid') post(extra.acc, day(ago), -amt, 'expense', c.id, c.claim_no, USERS.find((u) => u.id === who).full_name, cat + ' · ' + desc)
  }
  claim(1, 'u-sales2', 'Fuel', 4200, 'Site survey — Green Valley Housing', 'paid', 4, { acc: 1 })
  claim(2, 'u-store', 'Transport', 9500, 'Loader rent — motors to AIIAP site', 'paid', 3, { acc: 2, project: 'AIIAP BHS' })
  claim(3, 'u-sales1', 'Client meeting', 6800, 'Lunch with Metro Logistics team', 'approved', 1)
  claim(4, 'u-tender', 'Tender fee', 15000, 'Tender document fee — NAA BHS AMC', 'submitted', 0)
  claim(5, 'u-sales2', 'Mobile / internet', 2500, 'Mobile package for field calls', 'submitted', 0)
  cash.seq.cft = 1
  cash.transfers.push({ id: 'tf0', transfer_no: 'CFT-2026-0001', transfer_date: day(2), from_account: 1, to_account: 3, amount: 150000, reference: 'Deposit slip 4471', created_by: 'u-acc', created_at: daysAgo(2, 14) })
  post(1, day(2), -150000, 'transfer', 'tf0', 'CFT-2026-0001', 'HBL Current', 'Transfer to HBL Current')
  post(3, day(2), 150000, 'transfer', 'tf0', 'CFT-2026-0001', 'Cash in Hand (Head Office)', 'Transfer from Cash in Hand (Head Office)')
  const balAt = (acc, d) => cash.book.filter((b) => b.account_id === acc && b.txn_date <= d).reduce((a, b) => a + b.amount, 0)
  cash.closings.push({ id: 1, account_id: 1, close_date: day(1), system_balance: balAt(1, day(1)), counted: balAt(1, day(1)), difference: 0, note: null, closed_by: 'u-acc', closed_at: daysAgo(1, 19) })
  // HR: departments, sites, employees, this month's attendance, last month's payroll (paid)
  const hr = { departments: ['Management', 'Sales & Marketing', 'Projects / Installation', 'Store', 'Accounts', 'Service / Maintenance', 'Admin'].map((name, i) => ({ id: i + 1, name, active: true })),
    sites: ['Head Office', 'AIIAP Site (Lahore Airport)', 'Warehouse'].map((name, i) => ({ id: i + 1, name, active: true })),
    employees: [], attendance: [], advances: [], runs: [], slips: [], seq: { emp: 0, adv: 0 } }
  const E = [
    ['Imran Akhtar', 'Project Manager', 3, 2, 'permanent', 'monthly', 145000, 20000, 10000, 0, null, '2023-03-01'],
    ['Sana Iqbal', 'Sales Executive', 2, 1, 'permanent', 'monthly', 65000, 8000, 5000, 0, 'u-sales2', '2025-08-15'],
    ['Kamran Shah', 'Store Keeper', 4, 3, 'permanent', 'monthly', 55000, 6000, 4000, 0, 'u-store', '2024-01-10'],
    ['Hina Tariq', 'Accounts Officer', 5, 1, 'permanent', 'monthly', 80000, 10000, 5000, 0, 'u-acc', '2024-06-01'],
    ['Usman Ghani', 'Tender Officer', 2, 1, 'contract', 'monthly', 70000, 8000, 5000, 0, 'u-tender', '2025-02-01'],
    ['Rashid Mehmood', 'Senior Technician', 3, 2, 'permanent', 'monthly', 60000, 5000, 6000, 0, null, '2022-11-20'],
    ['Waqas Ali', 'Electrician', 3, 2, 'permanent', 'monthly', 48000, 4000, 4000, 0, null, '2024-09-05'],
    ['Adeel Khan', 'Fitter', 3, 2, 'probation', 'monthly', 42000, 3000, 3000, 0, null, '2026-09-01'],
    ['Shafiq Ahmed', 'Helper', 3, 2, 'daily_wage', 'daily', 0, 0, 0, 1800, null, '2026-05-01'],
    ['Nadeem Abbas', 'Helper', 3, 2, 'daily_wage', 'daily', 0, 0, 0, 1800, null, '2026-07-12'],
    ['Zubair Hussain', 'Service Engineer', 6, 1, 'permanent', 'monthly', 75000, 8000, 7000, 0, 'u-tech', '2023-07-01'],
    ['Nadia Rehman', 'HR & Admin Officer', 7, 1, 'permanent', 'monthly', 68000, 8000, 4000, 0, 'u-hr', '2025-04-01'],
  ]
  E.forEach(([full_name, designation, department_id, site_id, employment_type, salary_type, basic_salary, house_rent, conveyance, daily_rate, profile_id, join_date], i) => {
    hr.seq.emp = i + 1
    hr.employees.push({ id: 'em' + i, emp_code: 'EMP-' + String(i + 1).padStart(4, '0'), full_name, father_name: null, cnic: `35202-${String(4100000 + i * 7919).slice(0, 7)}-${i % 9 + 1}`,
      phone: `0301-${String(4400000 + i * 311).slice(0, 7)}`, emergency_phone: null, address: 'Lahore', department_id, designation, site_id, join_date, employment_type, salary_type,
      basic_salary, house_rent, conveyance, other_allowance: 0, daily_rate, overtime_rate: null, bank_name: i % 3 ? 'HBL' : 'Meezan', bank_account: '****' + (1200 + i * 37),
      profile_id, status: 'active', leave_date: null, notes: null, created_at: daysAgo(60) })
  })
  // attendance: previous month full + this month up to yesterday; Sundays off
  const attFor = (d, i) => {
    const day = new Date(d)
    if (day.getDay() === 0) return { status: 'off' }
    const k = (day.getDate() * 7 + i * 13) % 41
    if (k === 3) return { status: 'absent' }
    if (k === 11) return { status: 'leave' }
    if (k === 17) return { status: 'half_day' }
    return { status: 'present', late_minutes: k === 5 || k === 23 || k === 29 ? 25 : 0, ot_hours: i >= 5 && i <= 9 && k % 6 === 0 ? 2 : 0 }
  }
  const t0 = new Date(); const firstPrev = new Date(t0.getFullYear(), t0.getMonth() - 1, 1)
  for (let d = new Date(firstPrev); d < new Date(t0.getFullYear(), t0.getMonth(), t0.getDate()); d.setDate(d.getDate() + 1)) {
    const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    hr.employees.forEach((e, i) => { if (ds >= e.join_date) hr.attendance.push({ id: hr.attendance.length + 1, employee_id: e.id, att_date: ds, late_minutes: 0, ot_hours: 0, site_id: e.site_id, remarks: null, marked_by: 'u-hr', ...attFor(ds, i) }) })
  }
  hr.seq.adv = 2
  hr.advances.push({ id: 'ad0', adv_no: 'ADV-2026-0001', employee_id: 'em5', req_date: daysAgo(50).slice(0, 10), amount: 30000, installment: 10000, reason: 'Medical expense in family', status: 'paid', recovered: 10000,
    decided_by: 'u-hr', decided_at: daysAgo(49), paid_account: 1, paid_at: firstPrev.toISOString(), created_at: daysAgo(50) })
  hr.advances.push({ id: 'ad1', adv_no: 'ADV-2026-0002', employee_id: 'em6', req_date: daysAgo(1).slice(0, 10), amount: 15000, installment: 5000, reason: 'House rent', status: 'requested', recovered: 0, created_at: daysAgo(1) })
  // service: installed equipment, one AMC, open and closed complaints
  const addMonths = (d, m) => { const x = new Date(d + 'T00:00:00'); x.setMonth(x.getMonth() + m); x.setDate(x.getDate() - 1); return ymdS(x) }
  const ymdS = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  const svc = { installations: [], amc: [], tickets: [], log: [], parts: [], visits: [], seq: { ins: 0, amc: 0, srv: 0, vis: 0 } }
  const ins = (company_id, item_id, description, serial_no, location, install_date, warranty_months) => {
    svc.seq.ins += 1
    const r = { id: 'in' + svc.seq.ins, asset_no: 'INS-' + String(svc.seq.ins).padStart(5, '0'), company_id, contact_id: null, quotation_id: null, item_id, description, serial_no, location,
      install_date, warranty_months, warranty_end: addMonths(install_date, warranty_months), status: 'active', notes: null, created_by: 'u-svc', created_at: install_date + 'T10:00:00.000Z' }
    svc.installations.push(r); return r
  }
  const i1 = ins('c4', 'it0', 'Conveyor drive unit 1.5 kW', 'SEW-88213', 'Line 1', day(40), 12)
  ins('c4', 'it2', 'Photo-eye sensor set', 'SICK-4410', 'Line 1 merge', day(40), 12)
  const i3 = ins('c6', 'it3', 'Boom barrier 4m — main gate', 'BB-2207', 'Main gate', day(430), 12)
  const i4 = ins('c7', null, 'Baggage handling system — check-in belts 1-8', 'BHS-NAA-01', 'Terminal hall', day(800), 24)
  const i5 = ins('c0', null, 'Parking guidance controller', 'PGS-CC-15', 'Basement 1', day(345), 12)
  svc.seq.amc = 1
  const amc0 = { id: 'am0', contract_no: 'AMC-2026-0001', company_id: 'c7', start_date: day(120), end_date: addMonths(day(120), 12), visits_per_year: 4, amount: 1800000, billing: 'quarterly',
    scope: 'Preventive maintenance of check-in belts, monthly report, 24h breakdown response', status: 'active', created_by: 'u-svc', created_at: daysAgo(120), equipment: [i4.id] }
  svc.amc.push(amc0)
  ;[90, 180, 270].forEach((k, n) => {
    svc.seq.vis += 1
    const pd = ymdS(new Date(new Date(amc0.start_date + 'T00:00:00').getTime() + (k + 2) * 86400000))
    svc.visits.push({ id: 'vi' + svc.seq.vis, visit_no: 'VIS-' + String(svc.seq.vis).padStart(5, '0'), amc_id: 'am0', ticket_id: null, company_id: 'c7', kind: 'preventive', planned_date: pd,
      technician: 'u-tech', status: pd < day(0) ? 'done' : 'planned', report: pd < day(0) ? 'All belts checked, two rollers greased, motor 4 current normal.' : null, done_at: pd < day(0) ? pd + 'T15:00:00.000Z' : null, done_by: 'u-tech' })
  })
  const tk = (company_id, inst, complaint, priority, coverage, status, agoH, extra = {}) => {
    svc.seq.srv += 1
    const created = new Date(Date.now() - agoH * 3600000)
    const hrs = SVC_DEFAULTS['sla_hours_' + priority]
    const t = { id: 'tk' + svc.seq.srv, ticket_no: 'SRV-2026-' + String(svc.seq.srv).padStart(4, '0'), company_id, installation_id: inst?.id || null, amc_id: coverage === 'amc' ? 'am0' : null,
      caller_name: extra.caller || null, caller_phone: extra.phone || null, channel: extra.channel || 'phone', complaint, priority, coverage, status,
      sla_due: new Date(created.getTime() + hrs * 3600000).toISOString(), assigned_to: extra.tech || null, assigned_at: extra.tech ? created.toISOString() : null,
      started_at: null, resolved_at: extra.resolved || null, closed_at: extra.closed || null, resolution: extra.resolution || null, root_cause: null, charge_amount: extra.charge || 0,
      hold_reason: extra.hold || null, feedback_rating: extra.rating || null, created_by: extra.by || 'u-sales2', created_at: created.toISOString() }
    svc.tickets.push(t)
    svc.log.push({ id: svc.log.length + 1, ticket_id: t.id, action: 'created', note: coverage + ' · ' + priority + ' priority', by_user: t.created_by, at: t.created_at })
    if (extra.tech) svc.log.push({ id: svc.log.length + 1, ticket_id: t.id, action: 'assign', note: 'Assigned to Zubair (Service Engineer)', by_user: 'u-svc', at: t.created_at })
    if (extra.resolution) svc.log.push({ id: svc.log.length + 1, ticket_id: t.id, action: 'resolve', note: extra.resolution, by_user: 'u-tech', at: extra.resolved })
    return t
  }
  tk('c4', i1, 'Conveyor stops after 10 minutes, motor gets hot', 'urgent', 'warranty', 'assigned', 6, { caller: 'Tariq Javed', phone: '0300-1234514', tech: 'u-tech' })
  tk('c7', i4, 'Belt 3 tracking off, bags falling at merge', 'high', 'amc', 'in_progress', 30, { caller: 'Engr. Waqas Ahmed', tech: 'u-tech', by: 'u-svc' })
  tk('c6', i3, 'Barrier arm not closing fully, remote not working', 'normal', 'chargeable', 'open', 3, { caller: 'Kashif Ali', phone: '0300-1234516', channel: 'whatsapp' })
  tk('c0', i5, 'Display boards showing wrong free-space count', 'normal', 'chargeable', 'resolved', 120, { caller: 'Imran Qureshi', tech: 'u-tech', resolution: 'Recalibrated 14 sensors and reset the controller counts.', resolved: daysAgo(3, 16), charge: 12000 })
  tk('c4', i1, 'Emergency stop button sticking', 'low', 'warranty', 'closed', 300, { tech: 'u-tech', resolution: 'Replaced e-stop contact block (under warranty).', resolved: daysAgo(10, 13), closed: daysAgo(9, 10), rating: 5 })
  // purchase: suppliers, a request, three POs (received+billed, sent, waiting approval), bills, a payment
  const pur = { suppliers: [], prs: [], pos: [], receipts: [], bills: [], payments: [], seq: { sup: 0, pr: 0, po: 0, sb: 0, sp: 0 } }
  ;[['SICK Pakistan (Pvt) Ltd', 'local', 'Faisal Rauf', '0300-4412233', 'Lahore', 45, 'Sensors, photo-eyes'], ['SEW-Eurodrive Pakistan', 'local', 'Asif Nawaz', '0321-5566778', 'Karachi', 30, 'Geared motors, drives'],
    ['Habasit Belting', 'local', 'Shahid Iqbal', '0333-8899001', 'Lahore', 30, 'Conveyor belts'], ['Pakistan Cables Ltd', 'local', 'Sales desk', '042-35761234', 'Lahore', 15, 'Cables'],
    ['Al-Madina Goods Transport', 'local', 'Haji Rafiq', '0300-7788990', 'Lahore', 7, 'Transport, loading'], ['ULMA Handling Systems', 'foreign', 'Export dept', '+34 943 034 900', 'Onati', 60, 'BHS equipment (import)']]
    .forEach(([name, kind, contact_person, phone, city, payment_days, categories], i) => {
      pur.seq.sup = i + 1
      pur.suppliers.push({ id: 'sp' + i, supplier_code: 'SUP-' + String(i + 1).padStart(4, '0'), name, kind, contact_person, phone, email: null, address: null, city, country: kind === 'foreign' ? 'Spain' : 'Pakistan',
        ntn: kind === 'local' ? String(3500000 + i * 1371) : null, strn: null, payment_days, bank_details: null, categories, active: true, notes: null, created_at: daysAgo(90) })
    })
  const tot = (lines, tax, disc = 0) => { const sub = lines.reduce((a, l) => a + l.qty * l.rate, 0); const d = Math.round(sub * disc) / 100; const t = Math.round((sub - d) * tax) / 100; return { subtotal: sub, discount_amount: d, tax_amount: t, total: sub - d + t } }
  const mkPO = (n, sup, store, status, ago, lines, extra = {}) => {
    pur.seq.po = n
    const ls = lines.map(([item_id, qty, rate, rec], k) => ({ id: n * 100 + k, sort: k + 1, item_id, description: null, qty, rate, received_qty: rec || 0, billed_qty: extra.billed ? rec || 0 : 0 }))
    const t = tot(ls, 18)
    const po = { id: 'po' + n, po_no: 'PO-2026-' + String(n).padStart(4, '0'), supplier_id: sup, po_date: day(ago), expected_date: day(ago - 10), store_id: store, pr_id: null, tax_percent: 18, discount_percent: 0, ...t,
      terms: PUR_DEFAULTS.po_terms, notes: null, status, needs_approval: t.total > PUR_DEFAULTS.po_approval_amount, approved_by: ['draft', 'pending_approval'].includes(status) ? null : 'u-owner',
      approved_at: ['draft', 'pending_approval'].includes(status) ? null : daysAgo(ago, 15), created_by: 'u-pur', created_at: daysAgo(ago, 11), lines: ls }
    pur.pos.push(po); return po
  }
  const po1 = mkPO(1, 'sp1', 1, 'received', 25, [['it0', 6, 62000, 6]], { billed: true })
  const po2 = mkPO(2, 'sp0', 1, 'sent', 6, [['it2', 40, 12500], ['it2', 0.0001, 0]].slice(0, 1))
  mkPO(3, 'sp2', 2, 'pending_approval', 1, [['it1', 200, 4800]])
  pur.receipts.push({ id: 1, po_id: po1.id, move_id: 'mv-po1', lines: [{ line_id: 100, qty: 6 }], received_by: 'u-store', received_at: daysAgo(20, 12) })
  moves.push({ id: 'mv-po1', move_no: 'GRN-2026-0090', type: 'in', store_id: 1, to_store_id: null, move_date: day(20), party: 'SEW-Eurodrive Pakistan', reference: 'PO-2026-0001', project: null,
    notes: 'Received against PO-2026-0001', status: 'posted', created_by: 'u-store', created_at: daysAgo(20, 12), lines: [{ id: 'mvl-po1', item_id: 'it0', qty: 6, rate: 62000, remarks: null }] })
  ledger.push({ id: ledger.length + 1, move_id: 'mv-po1', item_id: 'it0', store_id: 1, qty: 6, rate: 62000, reversal: false, at: daysAgo(20, 12) })
  pur.seq.sb = 2
  const b1t = tot([{ qty: 6, rate: 62000 }], 18)
  pur.bills.push({ id: 'sb1', bill_no: 'SB-2026-0001', supplier_id: 'sp1', po_id: po1.id, supplier_invoice: 'SEW/INV/4471', bill_date: day(19), due_date: day(19 - 30), description: null,
    subtotal: b1t.subtotal, tax_amount: b1t.tax_amount, total: b1t.total, status: 'partial', approved_by: 'u-acc', approved_at: daysAgo(18, 11), decision_note: null, created_by: 'u-pur', created_at: daysAgo(19, 10),
    lines: [{ id: 1, po_line_id: 100, description: 'Geared motor 1.5 kW', qty: 6, rate: 62000 }] })
  pur.bills.push({ id: 'sb2', bill_no: 'SB-2026-0002', supplier_id: 'sp4', po_id: null, supplier_invoice: 'AMT-882', bill_date: day(2), due_date: day(2 - 7), description: 'Transport of motors and belts Karachi to Lahore',
    subtotal: 35000, tax_amount: 0, total: 35000, status: 'pending', created_by: 'u-pur', created_at: daysAgo(2, 15), lines: [{ id: 2, po_line_id: null, description: 'Transport of motors and belts Karachi to Lahore', qty: 1, rate: 35000 }] })
  pur.seq.sp = 1
  pur.payments.push({ id: 'spay1', pay_no: 'SP-2026-0001', supplier_id: 'sp1', bill_id: 'sb1', pay_date: day(10), account_id: 3, amount: 250000, mode: 'bank_transfer', instrument_no: 'IBFT 55102', notes: null, status: 'posted', created_by: 'u-acc', created_at: daysAgo(10, 13) })
  cash.book.push({ id: cash.book.length + 1, account_id: 3, txn_date: day(10), amount: -250000, source_type: 'supplier_payment', source_id: 'spay1', doc_no: 'SP-2026-0001', party: 'SEW-Eurodrive Pakistan', description: 'Payment for SB-2026-0001 (inv SEW/INV/4471)', created_by: 'u-acc', created_at: daysAgo(10, 13) + '' })
  pur.seq.pr = 1
  pur.prs.push({ id: 'pr1', pr_no: 'PR-2026-0001', req_date: day(1), needed_by: day(-7), store_id: 3, purpose: 'AIIAP site — belt replacement', status: 'submitted', created_by: 'u-store', created_at: daysAgo(1, 11),
    lines: [{ id: 1, item_id: 'it1', qty: 120, remarks: '800mm' }, { id: 2, item_id: 'it5', qty: 300, remarks: null }] })
  void po2
  mkQ(4, 0, 5, 'draft', 0, [['it2', 'Photo-eye sensor (SICK)', 4, 'pcs', 12500], [null, 'CCTV camera 4MP with NVR', 16, 'pcs', 18500]], 0)
  return { seeded_on: today(), companies, contacts, leads, acts, seq: L.length, access, items, extraUsers, notifs, moves, ledger, gps, seqs, quotes, qseq: 4, cash, hr, svc, pur, cm: seedCm(), erp: seedErp({ cash, moves, ledger, items, pur, quotes }), settings: { import: { ...IMPORT_DEFAULTS }, tenders: { ...TENDER_DEFAULTS }, quotation: { ...QUOTE_DEFAULTS }, hr: { ...HR_DEFAULTS }, service: { ...SVC_DEFAULTS }, purchase: { ...PUR_DEFAULTS }, cms: { ...CMS_DEFAULTS } } }
}

// demo dates move with the calendar: data seeded days ago is shifted so 'today' stays today
const DATE_RX = /^\d{4}-\d{2}-\d{2}(T|$)/
function shiftDate(v, days) { const t = new Date(v.length === 10 ? v + 'T00:00:00Z' : v); if (isNaN(t)) return v; t.setUTCDate(t.getUTCDate() + days); return v.length === 10 ? t.toISOString().slice(0, 10) : t.toISOString() }
function shiftAll(o, days) {
  if (Array.isArray(o)) return o.map((x) => shiftAll(x, days))
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([k, v]) => [DATE_RX.test(k) ? shiftDate(k, days) : k, shiftAll(v, days)]))
  return typeof o === 'string' && DATE_RX.test(o) ? shiftDate(o, days) : o
}
function moveDates(d) {
  const t = today()
  if (!d.seeded_on) return { ...d, seeded_on: t }
  const days = Math.round((Date.parse(t) - Date.parse(d.seeded_on)) / 864e5)
  if (days <= 0) return d
  return { ...shiftAll(d, days), seeded_on: t }
}

function load() {
  try { const s = localStorage.getItem(KEY); if (s) { const d = JSON.parse(s); if (d.access && d.items && d.notifs && d.moves && d.quotes && d.cash && d.hr && d.svc && d.pur && d.cm && d.cm.v === 3 && d.erp && d.erp.v === 6) return moveDates(d) } } catch { /* storage band */ }
  return seed()
}

export function createDemoApi() {
  let db = load()
  let current = null
  try { current = USERS.find((u) => u.id === sessionStorage.getItem(KEY + '-user')) || null } catch { /* */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)) } catch { /* */ } }
  const accessOf = (u) => {
    const a = {}
    MODULES.forEach((m) => (a[m] = u?.is_master ? 4 : 0))
    if (u && !u.is_master && (u.status || 'approved') === 'approved' && u.active) db.access.filter((r) => r.user_id === u.id).forEach((r) => (a[r.module] = LV[r.level]))
    return a
  }
  const lvl = (m) => accessOf(current)[m] || 0
  const isMgr = () => lvl('crm') >= 3
  const visible = (l) => [1, 3, 4].includes(lvl('crm')) || (lvl('crm') === 2 && (l.assigned_to === current?.id || l.created_by === current?.id))
  const users = () => [...USERS, ...(db.extraUsers || [])].map((u) => ({ status: 'approved', ...u, ...(db.userPatch?.[u.id] || {}) }))
  const notify = (userId, n) => { db.notifs.push({ id: Date.now() + Math.random(), user_id: userId, read_at: null, created_at: now(), ...n }) }
  const listeners = new Set()

  const decorate = (l) => ({
    ...l,
    contact: db.contacts.find((c) => c.id === l.contact_id) || null,
    company: db.companies.find((c) => c.id === l.company_id) || null,
    assignee: USERS.find((u) => u.id === l.assigned_to) || null,
  })
  const syncLead = (lid) => {
    const l = db.leads.find((x) => x.id === lid); if (!l) return
    const pend = db.acts.filter((a) => a.lead_id === lid && !a.done && a.due_at).map((a) => a.due_at).sort()
    l.next_followup_at = pend[0] || null
    if (!l.first_response_at) {
      const r = db.acts.filter((a) => a.lead_id === lid && a.done && ['call', 'whatsapp', 'email', 'meeting', 'site_visit'].includes(a.type))
      if (r.length) l.first_response_at = r.map((a) => a.created_at).sort()[0]
    }
    l.updated_at = now()
  }
  db.leads.forEach((l) => { const u = l.updated_at; syncLead(l.id); l.updated_at = u })
  const qTotals = (q) => {
    const S = db.settings.quotation
    const sub = q.items.reduce((a, i) => a + i.qty * i.rate, 0)
    const disc = Math.round(sub * q.discount_percent) / 100
    const tax = Math.round((sub - disc) * q.tax_percent) / 100
    const total = sub - disc + tax
    return { subtotal: sub, discount_amount: disc, tax_amount: tax, total, needs_approval: q.discount_percent > Number(S.approval_discount_pct) || total > Number(S.approval_amount) }
  }
  const x0 = (id) => db.quotes.find((q) => q.id === id)
  const qDecorate = (q) => {
    const l = db.leads.find((x) => x.id === q.lead_id)
    return { ...q, ...qTotals(q), lead: l && { id: l.id, lead_no: l.lead_no, title: l.title, assigned_to: l.assigned_to, status: l.status },
      company: db.companies.find((c) => c.id === q.company_id) || null, contact: db.contacts.find((c) => c.id === q.contact_id) || null,
      author: users().find((u) => u.id === q.created_by) || null, approver: users().find((u) => u.id === q.approved_by) || null }
  }
  const cashCheck = (acc, d, amt) => {
    const C = db.cash, a = C.accounts.find((x) => x.id === acc)
    if (!a || !a.active) throw new Error('Cash / bank account not found or inactive.')
    if (d > now().slice(0, 10)) throw new Error('Date cannot be in the future.')
    const lc = C.closings.filter((c) => c.account_id === acc).map((c) => c.close_date).sort().pop()
    if (lc && d <= lc) throw new Error(`Day closing for ${a.name} is done up to ${new Date(lc).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}. New entries post from the next day.`)
    if (amt < 0) {
      const bal = C.book.filter((b) => b.account_id === acc).reduce((s, b) => s + b.amount, 0)
      if (bal + amt < 0) throw new Error(`Not enough balance in ${a.name}: available Rs ${bal.toLocaleString('en-US')}, needed Rs ${(-amt).toLocaleString('en-US')}.`)
    }
  }
  const cashPost = (account_id, txn_date, amount, source_type, source_id, doc_no, party, description) => {
    cashCheck(account_id, txn_date, amount)
    db.cash.book.push({ id: Math.max(0, ...db.cash.book.map((b) => b.id)) + 1, account_id, txn_date, amount, source_type, source_id, doc_no, party, description, created_by: current?.id || 'u-acc', created_at: now() })
  }
  // ---- HR payroll engine (same rules as generate_payroll in 09) ----
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const r2 = (n) => Math.round(n * 100) / 100
  const genPayroll = (mon, by) => {
    const H = db.hr, S = db.settings.hr
    let run = H.runs.find((r) => r.month === mon)
    if (run && run.status !== 'draft') throw new Error(`Payroll for ${new Date(mon).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })} is already ${run.status}.`)
    if (!run) { run = { id: uid(), month: mon, status: 'draft' }; H.runs.push(run) }
    Object.assign(run, { generated_by: by, generated_at: now() })
    H.slips = H.slips.filter((x) => x.run_id !== run.id)
    const m0 = new Date(mon + 'T00:00:00'), mend = ymd(new Date(m0.getFullYear(), m0.getMonth() + 1, 0)), dim = new Date(m0.getFullYear(), m0.getMonth() + 1, 0).getDate()
    const wd = Number(S.working_days) || 26, grace = Number(S.late_grace_minutes) || 0, lpa = Number(S.lates_per_absent ?? 3), otm = Number(S.ot_multiplier ?? 1), whd = Number(S.work_hours_per_day) || 8
    const hdf = Number(S.half_day_factor ?? 0.5), dAbs = S.deduct_absent !== false, dLate = S.deduct_late !== false, pOt = S.pay_overtime !== false
    const todayS = now().slice(0, 10)
    H.employees.filter((e) => e.join_date <= mend && (e.status === 'active' || (e.status === 'left' && e.leave_date >= mon))).sort((a, b) => a.emp_code.localeCompare(b.emp_code)).forEach((e) => {
      const from = e.join_date > mon ? e.join_date : mon
      const to = e.status === 'left' && e.leave_date < mend ? e.leave_date : mend
      const span = Math.round((new Date(to) - new Date(from)) / 86400000) + 1
      const A = H.attendance.filter((a) => a.employee_id === e.id && a.att_date >= from && a.att_date <= to)
      const c = (st) => A.filter((a) => a.status === st).length
      const pr = c('present'), ab = c('absent'), lv = c('leave'), hd = c('half_day'), ho = c('holiday') + c('off')
      const lates = A.filter((a) => a.late_minutes > grace && ['present', 'half_day'].includes(a.status)).length
      const ot = A.reduce((x, a) => x + Number(a.ot_hours || 0), 0)
      const allow = e.house_rent + e.conveyance + e.other_allowance
      let gross, perday, absded = 0
      if (e.salary_type === 'daily') { perday = e.daily_rate; gross = r2(e.daily_rate * (pr + hd * (1 - hdf))) } else {
        gross = e.basic_salary + allow; perday = gross / wd
        if (span < dim) gross = r2(gross * span / dim)
        absded = dAbs ? r2(perday * (ab + hd * hdf)) : 0
      }
      const lateded = dLate && lpa > 0 ? r2(perday * Math.floor(lates / lpa)) : 0
      const otamt = pOt ? r2(ot * (e.overtime_rate || perday / whd * otm)) : 0
      let adv = H.advances.filter((a) => a.employee_id === e.id && a.status === 'paid' && a.paid_at.slice(0, 10) <= mend).reduce((x, a) => x + Math.min(a.installment, a.amount - a.recovered), 0)
      let net = gross - absded - lateded + otamt
      adv = Math.min(adv, Math.max(net, 0)); net = r2(net - adv)
      const upto = to < todayS ? to : todayS
      const unmarked = Math.max(0, Math.round((new Date(upto) - new Date(from)) / 86400000) + 1 - A.length)
      H.slips.push({ id: uid(), run_id: run.id, employee_id: e.id, salary_type: e.salary_type, days_in_month: dim, present: pr, absent: ab, leave: lv, half_day: hd, holiday_off: ho, unmarked, late_count: lates, ot_hours: ot,
        basic: e.salary_type === 'daily' ? e.daily_rate : e.basic_salary, allowances: allow, gross, absent_deduction: absded, late_deduction: lateded, ot_amount: otamt, advance_deduction: r2(adv),
        other_deduction: 0, other_addition: 0, adjust_note: null, net: Math.max(net, 0), paid: false })
    })
    runTotals(run)
    return run
  }
  const runTotals = (run) => {
    const S = db.hr.slips.filter((x) => x.run_id === run.id)
    run.total_gross = r2(S.reduce((a, x) => a + x.gross + x.ot_amount + x.other_addition, 0)); run.total_net = r2(S.reduce((a, x) => a + x.net, 0))
  }
  const recoverAdvances = (slip) => {
    let left = slip.advance_deduction
    db.hr.advances.filter((a) => a.employee_id === slip.employee_id && a.status === 'paid').sort((a, b) => a.paid_at.localeCompare(b.paid_at)).forEach((a) => {
      if (left <= 0) return
      const take = Math.min(left, a.amount - a.recovered)
      a.recovered = r2(a.recovered + take); if (a.recovered >= a.amount) a.status = 'recovered'
      left -= take
    })
  }
  const myEmp = () => db.hr.employees.find((e) => e.profile_id === current?.id) || null
  // first load: last month's payroll generated, approved and paid (salary day) so the demo has history
  if (!db.hr.runs.length) {
    const t = new Date(), prev = ymd(new Date(t.getFullYear(), t.getMonth() - 1, 1))
    const run = genPayroll(prev, 'u-hr')
    Object.assign(run, { status: 'paid', approved_by: 'u-owner', approved_at: daysAgo(Math.max(0, t.getDate() - 6)) })
    const payDay = ymd(new Date(t.getFullYear(), t.getMonth(), Math.min(7, t.getDate())))
    db.hr.slips.filter((x) => x.run_id === run.id).forEach((x) => {
      const e = db.hr.employees.find((y) => y.id === x.employee_id)
      db.cash.book.push({ id: Math.max(0, ...db.cash.book.map((b) => b.id)) + 1, account_id: 3, txn_date: payDay, amount: -x.net, source_type: 'salary', source_id: x.id,
        doc_no: `SAL-${prev.slice(0, 7)}-${e.emp_code}`, party: e.full_name, description: 'Salary ' + new Date(prev).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }), created_by: 'u-acc', created_at: payDay + 'T12:00:00.000Z' })
      Object.assign(x, { paid: true, paid_account: 3, paid_at: payDay + 'T12:00:00.000Z' })
      recoverAdvances(x)
    })
    save()
  }
  // ---- service helpers ----
  const svcLog = (ticket_id, action, note) => db.svc.log.push({ id: db.svc.log.length + 1, ticket_id, action, note: note || null, by_user: current?.id, at: now() })
  const amcCovering = (iid, d = now().slice(0, 10)) => db.svc.amc.find((a) => a.status === 'active' && a.equipment.includes(iid) && a.start_date <= d && a.end_date >= d) || null
  const nextVis = () => { db.svc.seq.vis += 1; return 'VIS-' + String(db.svc.seq.vis).padStart(5, '0') }
  const svcDecorate = (t) => ({ ...t, company: db.companies.find((c) => c.id === t.company_id) || null, installation: db.svc.installations.find((i) => i.id === t.installation_id) || null,
    tech: users().find((u) => u.id === t.assigned_to) || null, author: users().find((u) => u.id === t.created_by) || null, amc: db.svc.amc.find((a) => a.id === t.amc_id) || null })
  // ---- purchase helpers ----
  const P = () => db.pur
  const supName = (id) => db.pur.suppliers.find((x) => x.id === id)?.name
  const poTotals = (po) => {
    const sub = po.lines.reduce((a, l) => a + l.qty * l.rate, 0), d = Math.round(sub * po.discount_percent) / 100, t = Math.round((sub - d) * po.tax_percent) / 100
    Object.assign(po, { subtotal: sub, discount_amount: d, tax_amount: t, total: sub - d + t, needs_approval: sub - d + t > Number(db.settings.purchase.po_approval_amount) })
  }
  const billPaid = (id) => db.pur.payments.filter((x) => x.bill_id === id && x.status === 'posted').reduce((a, x) => a + x.amount, 0)
  const notifyMod = (mod, minLvl, n) => users().filter((u) => u.active && u.id !== current?.id && (u.is_master || db.access.some((r) => r.user_id === u.id && r.module === mod && LV[r.level] >= minLvl))).forEach((u) => notify(u.id, n))
  const purView = () => lvl('purchase') >= 1 || lvl('accounts') >= 1 || lvl('store') >= 1
  const delay = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 60))

  const notifyPayers = (title, body, ref) => users().filter((u) => u.active !== false && (u.is_master || (accessOf(u).accounts || 0) >= 2)).forEach((u) => notify(u.id, { type: 'to_pay', title, body, link: '/cash', ref_id: ref }))
  const cmCtx = { get db() { return db }, lvl, current: () => current, users, notifyMod, notify, save, delay }
  const erpCtx = { get db() { return db }, lvl, current: () => current, users, notifyMod, notify, save, delay, cashPost }
  const api = {
    demo: true,
    ...cmDemo(cmCtx),
    ...erpDemo(erpCtx),
    get demoUsers() { return users().filter((u) => u.active && u.status !== 'rejected') },
    async signUp(fullName, email) {
      if (users().some((u) => u.email.toLowerCase() === email.toLowerCase())) throw new Error('An account with this email already exists. Use Login or Forgot password.')
      const id = uid()
      db.extraUsers.push({ id, full_name: fullName, email, role: 'sales', status: 'pending', active: true, requested_at: now() })
      users().filter((u) => u.is_master && u.active).forEach((m) => notify(m.id, { type: 'signup_request', title: 'New account request',
        body: `${fullName} (${email}) created an account and is waiting for approval.`, link: '/users', ref_id: id }))
      save()
      current = users().find((u) => u.id === id)
      try { sessionStorage.setItem(KEY + '-user', id) } catch { /* */ }
      listeners.forEach((f) => f())
      return { needsConfirm: false }
    },
    async decideUser(id, approve) {
      if (!current?.is_master) throw new Error('Only a Master Admin can approve users')
      db.userPatch = { ...(db.userPatch || {}), [id]: { ...(db.userPatch?.[id] || {}), status: approve ? 'approved' : 'rejected', approved_at: now() } }
      if (!approve) db.access = db.access.filter((r) => r.user_id !== id)
      notify(id, { type: approve ? 'approved' : 'rejected', title: approve ? 'Your account was approved' : 'Your account request was not approved',
        body: approve ? 'You can now use the modules the admin gave you.' : 'Please contact the admin.', link: '/' })
      db.notifs.forEach((n) => { if (n.type === 'signup_request' && n.ref_id === id && !n.read_at) n.read_at = now() })
      save()
    },
    async inviteUser({ full_name, email, access }) {
      if (!current?.is_master) throw new Error('Only a Master Admin can invite users')
      if (users().some((u) => u.email.toLowerCase() === email.toLowerCase())) throw new Error('A user with this email already exists')
      const id = uid()
      db.extraUsers.push({ id, full_name, email, role: 'sales', status: 'approved', active: true, requested_at: now() })
      ;(access || []).forEach((a) => db.access.push({ user_id: id, module: a.module, level: a.level }))
      save()
      return { invited: true }
    },
    listNotifications: () => delay(db.notifs.filter((n) => n.user_id === current?.id).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 80).map((n) => ({ ...n, from: n.sender ? users().find((u) => u.id === n.sender) || null : null }))),
    async markNotificationsRead(ids) {
      db.notifs.forEach((n) => { if (n.user_id === current?.id && !n.read_at && (!ids || ids.includes(n.id))) n.read_at = now() })
      save()
    },
    async me() { if (!current) return null; const u = users().find((x) => x.id === current.id); return { ...u, access: accessOf(u), employee_id: db.hr.employees.find((e) => e.profile_id === u.id)?.id || null } },
    async signIn(email) {
      current = users().find((u) => u.email === email) || USERS[0]
      try { sessionStorage.setItem(KEY + '-user', current.id) } catch { /* */ }
      listeners.forEach((f) => f())
      return current
    },
    async signOut() { current = null; try { sessionStorage.removeItem(KEY + '-user') } catch { /* */ } listeners.forEach((f) => f()) },
    onAuthChange(cb) { listeners.add(cb); return () => listeners.delete(cb) },
    resetDemo() { db = seed(); save() },
    async sendPasswordReset() { return delay(true) },
    async setNewPassword(pw) { if (!pw || pw.length < 8) throw new Error('Password must be at least 8 characters'); return delay(true) },

    lookups: () => delay({ stages: STAGES, sources: SOURCES, categories: CATS, users: users().filter((u) => u.active), stores: STORES, itemCats: ICATS }),
    async listUsersAccess() {
      if (!current?.is_master) throw new Error('Master Admin only')
      return delay(users().map((u) => ({ ...u, rows: db.access.filter((r) => r.user_id === u.id) })))
    },
    async setAccess(userId, module, level) {
      if (!current?.is_master) throw new Error('Master Admin only')
      db.access = db.access.filter((r) => !(r.user_id === userId && r.module === module))
      if (level) db.access.push({ user_id: userId, module, level })
      save()
    },
    async updateProfile(id, patch) {
      if (!current?.is_master) throw new Error('Master Admin only')
      const masters = users().filter((u) => u.is_master && u.active && u.id !== id)
      const after = { ...users().find((u) => u.id === id), ...patch }
      if (!masters.length && (!after.is_master || !after.active)) throw new Error('At least one active Master Admin is required')
      db.userPatch = { ...(db.userPatch || {}), [id]: { ...(db.userPatch?.[id] || {}), ...patch } }
      save()
    },
    // ---- Store ----
    listStock: () => {
      if (!lvl('store') && !lvl('crm') && !lvl('sales') && !lvl('service')) return delay({ items: [], balances: [] })
      const bal = {}
      db.ledger.forEach((l) => { const k = l.item_id + '|' + l.store_id; bal[k] = (bal[k] || 0) + l.qty })
      return delay({ items: db.items, balances: Object.entries(bal).map(([k, qty]) => { const [item_id, store_id] = k.split('|'); return { item_id, store_id: Number(store_id), qty } }) })
    },
    itemLedger: (itemId) => delay(db.ledger.filter((l) => l.item_id === itemId).map((l) => {
      const m = db.moves.find((x) => x.id === l.move_id)
      return { ...l, move: m && { id: m.id, move_no: m.move_no, type: m.type, party: m.party, reference: m.reference, move_date: m.move_date, status: m.status } }
    }).sort((a, b) => b.at.localeCompare(a.at))),
    listMoves: () => {
      if (lvl('store') < 1) return delay([])
      return delay([...db.moves].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((m) => ({
        ...m, author: users().find((u) => u.id === m.created_by) || null,
        lines: m.lines.map((l) => ({ ...l, item: db.items.find((i) => i.id === l.item_id) })) })))
    },
    async postMove(p) {
      const t = p.type, sid = Number(p.store_id), tid = p.to_store_id ? Number(p.to_store_id) : null
      if (lvl('store') < (t === 'adjust' ? 3 : 2)) throw new Error('You do not have permission for this stock movement')
      if (!sid) throw new Error('Please choose a store')
      if (t === 'transfer' && (!tid || tid === sid)) throw new Error('Choose a different destination store')
      if (!p.lines?.length) throw new Error('Add at least one item')
      const bal = (it, st) => db.ledger.filter((l) => l.item_id === it && l.store_id === st).reduce((a, l) => a + l.qty, 0)
      const need = {}
      for (const l of p.lines) {
        const q = Number(l.qty)
        if (!q) throw new Error('Quantity cannot be zero')
        if (t !== 'adjust' && q < 0) throw new Error('Quantity must be more than zero')
        if (!l.item_id) throw new Error('Choose an item on every line')
        need[l.item_id] = (need[l.item_id] || 0) + q
      }
      if (t === 'out' || t === 'transfer' || t === 'adjust') {
        for (const [it, q] of Object.entries(need)) {
          const avail = bal(it, sid), after = t === 'adjust' ? avail + q : avail - q
          if (after < 0) throw new Error(`Not enough stock: ${db.items.find((i) => i.id === it)?.name} in ${STORES.find((x) => x.id === sid)?.name} (available ${avail}, needed ${t === 'adjust' ? -q : q})`)
        }
      }
      const pre = { in: 'GRN', out: 'ISS', transfer: 'TRF', adjust: 'ADJ' }
      db.seqs[t] += 1
      const id = uid()
      const m = { id, move_no: `${pre[t]}-${new Date().getFullYear()}-${String(db.seqs[t]).padStart(4, '0')}`, type: t, store_id: sid, to_store_id: tid,
        move_date: p.move_date || now().slice(0, 10), party: p.party || null, reference: p.reference || null, project: p.project || null, notes: p.notes || null,
        status: 'posted', created_by: current.id, created_at: now(),
        lines: p.lines.map((l, k) => ({ id: id + '-' + k, item_id: l.item_id, qty: Number(l.qty), rate: l.rate ? Number(l.rate) : null, remarks: l.remarks || null })) }
      db.moves.push(m)
      m.lines.forEach((l) => {
        const sign = t === 'out' || t === 'transfer' ? -1 : 1
        db.ledger.push({ id: db.ledger.length + 1, move_id: id, item_id: l.item_id, store_id: sid, qty: sign * l.qty, rate: l.rate, reversal: false, at: now() })
        if (t === 'transfer') db.ledger.push({ id: db.ledger.length + 1, move_id: id, item_id: l.item_id, store_id: tid, qty: l.qty, reversal: false, at: now() })
        const it = db.items.find((i) => i.id === l.item_id)
        const tot = db.ledger.filter((x) => x.item_id === l.item_id).reduce((a, x) => a + x.qty, 0)
        if (t !== 'in' && it?.min_level > 0 && tot < it.min_level)
          users().filter((u) => u.is_master).forEach((u) => notify(u.id, { type: 'low_stock', title: 'Low stock: ' + it.name, body: `${it.name} total stock is ${tot} ${it.unit} (minimum ${it.min_level}).`, link: '/stock' }))
      })
      save()
      return id
    },
    async cancelMove(id, reason) {
      if (lvl('store') < 3) throw new Error('Only a Store Manager or Admin can cancel')
      const m = db.moves.find((x) => x.id === id)
      if (!m || m.status === 'cancelled') throw new Error('Already cancelled')
      if (!reason?.trim()) throw new Error('Please give a reason')
      const rev = db.ledger.filter((l) => l.move_id === id && !l.reversal).map((l) => ({ ...l, id: db.ledger.length + 1, qty: -l.qty, reversal: true, at: now() }))
      for (const r of rev) {
        const after = db.ledger.filter((l) => l.item_id === r.item_id && l.store_id === r.store_id).reduce((a, l) => a + l.qty, 0) + r.qty
        if (after < 0) throw new Error(`Not enough stock to cancel: ${db.items.find((i) => i.id === r.item_id)?.name}`)
      }
      const rc = db.pur?.receipts.find((r) => r.move_id === id)
      if (rc) {
        const po = db.pur.pos.find((x) => x.id === rc.po_id)
        for (const l of rc.lines) { const pl = po.lines.find((x) => x.id === l.line_id); if (pl.received_qty - l.qty < pl.billed_qty) throw new Error('This GRN is already billed by the supplier. Cancel the supplier bill first.') }
        rc.lines.forEach((l) => { po.lines.find((x) => x.id === l.line_id).received_qty -= l.qty })
        if (['partial', 'received'].includes(po.status)) po.status = po.lines.some((x) => x.received_qty > 0) ? 'partial' : 'sent'
      }
      rev.forEach((r, k) => db.ledger.push({ ...r, id: db.ledger.length + 1 + k }))
      Object.assign(m, { status: 'cancelled', cancel_reason: reason, cancelled_at: now() })
      save()
    },
    listGatePasses: () => {
      if (lvl('store') < 1) return delay([])
      return delay([...db.gps].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((g) => ({
        ...g, author: users().find((u) => u.id === g.created_by) || null, move: db.moves.find((m) => m.id === g.move_id) || null,
        lines: g.lines.map((l) => ({ ...l, item: db.items.find((i) => i.id === l.item_id) || null })) })))
    },
    async getGatePass(id) {
      const g = db.gps.find((x) => x.id === id)
      if (!g || lvl('store') < 1) throw new Error('Gate pass not found')
      return delay({ ...g, author: users().find((u) => u.id === g.created_by) || null, exiter: users().find((u) => u.id === g.exited_by) || null,
        move: db.moves.find((m) => m.id === g.move_id) || null, lines: g.lines.map((l) => ({ ...l, item: db.items.find((i) => i.id === l.item_id) || null })) })
    },
    async createGatePass(p) {
      if (lvl('store') < 2) throw new Error('You do not have permission to create gate passes')
      if (p.returnable && !p.expected_return) throw new Error('Returnable gate pass needs an expected return date')
      if (!p.lines?.length) throw new Error('Add at least one item')
      db.seqs.gp += 1
      const id = uid()
      db.gps.push({ ...p, id, gp_no: `GP-${new Date().getFullYear()}-${String(db.seqs.gp).padStart(4, '0')}`, status: 'open', created_by: current.id, created_at: now(),
        store_id: p.store_id ? Number(p.store_id) : null, lines: p.lines.map((l, k) => ({ id: Date.now() + k, item_id: l.item_id || null, description: l.description || null, qty: Number(l.qty), returned_qty: 0 })) })
      save()
      return id
    },
    async gatePassExit(id) {
      const g = db.gps.find((x) => x.id === id)
      if (!g || g.status !== 'open') throw new Error('This gate pass is not open (already used or cancelled)')
      Object.assign(g, { status: 'exited', exited_at: now(), exited_by: current.id }); save()
    },
    async gatePassReturn(id, lines) {
      if (lvl('store') < 2) throw new Error('You do not have permission')
      const g = db.gps.find((x) => x.id === id)
      if (!g?.returnable) throw new Error('This gate pass is not returnable')
      const back = []
      lines.forEach(({ line_id, qty }) => {
        const l = g.lines.find((x) => x.id === line_id); const q = Number(qty)
        if (!l || !q) return
        if (l.returned_qty + q > l.qty) throw new Error('Returned quantity is more than sent')
        l.returned_qty += q
        if (l.item_id) back.push({ item_id: l.item_id, qty: q })
      })
      if (g.move_id && g.store_id && back.length) await this.postMove({ type: 'in', store_id: g.store_id, party: g.party, reference: g.gp_no + ' (return)', lines: back })
      if (g.lines.every((l) => l.returned_qty >= l.qty)) Object.assign(g, { status: 'returned', returned_at: now() })
      save()
    },
    async gatePassCancel(id) {
      if (lvl('store') < 3) throw new Error('Only a Store Manager or Admin can cancel')
      const g = db.gps.find((x) => x.id === id)
      if (!g || g.status !== 'open') throw new Error('Only an open (not yet used) gate pass can be cancelled')
      g.status = 'cancelled'; save()
    },
    listItems: () => {
      if (!(lvl('store') || lvl('crm') || lvl('sales') || lvl('purchase') || lvl('service'))) return delay([])
      return delay([...db.items].sort((a, b) => a.name.localeCompare(b.name)))
    },
    async saveItem(item) {
      if (lvl('store') < 3) throw new Error('Store Manager or Admin access is required to add/edit items')
      if (item.id) { Object.assign(db.items.find((x) => x.id === item.id), item, { updated_at: now() }); save(); return item.id }
      const id = uid()
      db.items.push({ ...item, id, item_code: 'ITM-' + String(db.items.length + 1).padStart(5, '0'), created_at: now() })
      save(); return id
    },
    uploadPhoto: (file) => new Promise((res, rej) => {
      if (lvl('store') < 3) return rej(new Error('Store Manager access is required to upload photos'))
      const img = new Image(), r = new FileReader()
      r.onload = () => { img.onload = () => {
        const c = document.createElement('canvas'), k = Math.min(1, 600 / Math.max(img.width, img.height))
        c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
        res(c.toDataURL('image/jpeg', 0.8)) }; img.onerror = () => res(r.result); img.src = r.result }
      r.onerror = rej; r.readAsDataURL(file)
    }),

    // ---- Quotations ----
    async listQuotes(leadId) {
      return delay(db.quotes.filter((q) => { const l = db.leads.find((x) => x.id === q.lead_id); return l && visible(l) && (!leadId || q.lead_id === leadId) })
        .map(qDecorate).map(({ items, ...q }) => q).sort((a, b) => b.created_at.localeCompare(a.created_at)))
    },
    async getQuote(id) {
      const q = db.quotes.find((x) => x.id === id)
      const l = q && db.leads.find((x) => x.id === q.lead_id)
      if (!q || !visible(l)) throw new Error('Quotation not found or you do not have access')
      const d = qDecorate(q)
      d.items = q.items.map((i) => ({ ...i, amount: i.qty * i.rate, item: db.items.find((x) => x.id === i.item_id) || null }))
      d.revisions = db.quotes.filter((x) => x.quote_no === q.quote_no).map(({ id, revision, status, total, created_at }) => ({ id, revision, status, total: qTotals(x0(id)).total, created_at })).sort((a, b) => a.revision - b.revision)
      return delay(d)
    },
    async saveQuote(p) {
      if (lvl('crm') < 2) throw new Error('You do not have permission to create quotations (CRM user level needed).')
      const S = db.settings.quotation
      let q
      if (!p.id) {
        const l = db.leads.find((x) => x.id === p.lead_id)
        if (!l) throw new Error('Select the lead for this quotation.')
        if (!isMgr() && l.assigned_to !== current.id && l.created_by !== current.id) throw new Error('You can only quote on your own leads.')
        db.qseq += 1
        const qd = p.quote_date || now().slice(0, 10)
        const vu = new Date(qd); vu.setDate(vu.getDate() + Number(S.validity_days || 30))
        q = { id: uid(), quote_no: `Q-${new Date().getFullYear()}-${String(db.qseq).padStart(4, '0')}`, revision: 0, lead_id: l.id, company_id: l.company_id, contact_id: l.contact_id,
          quote_date: qd, valid_until: p.valid_until || vu.toISOString().slice(0, 10), tax_percent: p.tax_percent === '' || p.tax_percent == null ? Number(S.tax_percent) : Number(p.tax_percent),
          discount_percent: Number(p.discount_percent || 0), subject: p.subject || l.title, terms: p.terms ?? S.terms, notes: p.notes || null,
          status: 'draft', created_by: current.id, created_at: now(), items: [] }
      } else {
        q = db.quotes.find((x) => x.id === p.id)
        if (!q) throw new Error('Quotation not found.')
        if (!isMgr() && q.created_by !== current.id) throw new Error('Only the person who made this quotation or a CRM manager can edit it.')
        if (!['draft', 'pending_approval', 'approved'].includes(q.status)) throw new Error(`Quotation ${q.quote_no} is ${q.status}. Make a revision to change it.`)
        q = { ...q }
        for (const k of ['quote_date', 'valid_until', 'subject']) if (p[k]) q[k] = p[k]
        for (const k of ['tax_percent', 'discount_percent']) if (p[k] !== '' && p[k] != null) q[k] = Number(p[k])
        if (p.terms != null) q.terms = p.terms
        if (p.notes != null) q.notes = p.notes
        Object.assign(q, { status: 'draft', approved_by: null, approved_at: null })
      }
      if (q.discount_percent < 0 || q.discount_percent > 100) throw new Error('Discount must be between 0 and 100%.')
      if (q.tax_percent < 0 || q.tax_percent > 100) throw new Error('Tax must be between 0 and 100%.')
      if (q.valid_until < q.quote_date) throw new Error('Valid-until date cannot be before the quotation date.')
      if (p.lines) {
        const items = []
        for (const ln of p.lines) {
          const it = ln.item_id ? db.items.find((x) => x.id === ln.item_id) : null
          const desc = (ln.description || '').trim() || it?.name
          if (!desc) continue
          if (!(Number(ln.qty) > 0)) throw new Error(`Quantity must be more than 0 (${desc}).`)
          if (Number(ln.rate) < 0) throw new Error('Rate cannot be negative.')
          items.push({ id: uid(), sort: items.length + 1, item_id: it?.id || null, description: desc, details: ln.details || null, qty: Number(ln.qty), unit: ln.unit || it?.unit || 'pcs', rate: Number(ln.rate || 0) })
        }
        if (!items.length) throw new Error('Add at least one line to the quotation.')
        q.items = items
      }
      const i = db.quotes.findIndex((x) => x.id === q.id)
      if (i >= 0) db.quotes[i] = q; else db.quotes.push(q)
      save()
      return q.id
    },
    async quoteAction(id, action, note) {
      const q = db.quotes.find((x) => x.id === id)
      const l = q && db.leads.find((x) => x.id === q.lead_id)
      if (!q || !visible(l)) throw new Error('Quotation not found.')
      const t = qTotals(q), lbl = q.quote_no + (q.revision ? ' Rev ' + q.revision : '')
      const rs = (n) => 'Rs ' + Math.round(n).toLocaleString('en-US')
      let res
      if (action === 'approve' || action === 'return') {
        if (!isMgr()) throw new Error('Only a CRM manager can approve quotations.')
        if (q.status !== 'pending_approval') throw new Error(`${lbl} is not waiting for approval.`)
        if (action === 'approve') Object.assign(q, { status: 'approved', approved_by: current.id, approved_at: now(), approval_note: note || null })
        else Object.assign(q, { status: 'draft', approval_note: note || 'Returned for changes' })
        if (q.created_by !== current.id) notify(q.created_by, { type: 'quote_' + action, title: lbl + (action === 'approve' ? ' approved' : ' returned for changes'), body: note || null, link: '/quotations/' + q.id, ref_id: q.id })
        res = { id, status: q.status }
      } else {
        if (lvl('crm') < 2 || (!isMgr() && q.created_by !== current.id)) throw new Error('Only the person who made this quotation or a CRM manager can do this.')
        if (action === 'submit') {
          if (q.status !== 'draft') throw new Error(`${lbl} is not a draft.`)
          if (!t.needs_approval) { Object.assign(q, { status: 'approved', approved_at: now() }) } else {
            q.status = 'pending_approval'; q.approval_note = null
            users().filter((u) => u.active && u.id !== current.id && (u.is_master || db.access.some((r) => r.user_id === u.id && r.module === 'crm' && ['manager', 'admin'].includes(r.level))))
              .forEach((u) => notify(u.id, { type: 'quote_approval', title: 'Approval needed: ' + lbl, body: `Total ${rs(t.total)}, discount ${q.discount_percent}%`, link: '/quotations/' + q.id, ref_id: q.id }))
          }
          res = { id, status: q.status }
        } else if (action === 'send') {
          if (q.status === 'draft' && t.needs_approval) throw new Error(`${lbl} needs manager approval before it can be sent.`)
          if (!['draft', 'approved'].includes(q.status)) throw new Error(`${lbl} cannot be sent (status ${q.status}).`)
          Object.assign(q, { status: 'sent', sent_at: now() })
          db.acts.push({ id: uid(), lead_id: l.id, type: 'quotation', summary: `Quotation ${lbl} sent · ${rs(t.total)}`, done: true, created_by: current.id, created_at: now() })
          const cur = STAGES.find((x) => x.id === l.stage_id), qs = STAGES.find((x) => x.name === 'Quotation Sent')
          if (l.status === 'open' && cur.sort < qs.sort) { if (!l.est_value) l.est_value = t.total; await this.updateLead(l.id, { stage_id: qs.id }) }
          res = { id, status: 'sent' }
        } else if (action === 'accept' || action === 'reject') {
          if (q.status !== 'sent') throw new Error(`Only a sent quotation can be marked ${action === 'accept' ? 'accepted' : 'rejected'}.`)
          Object.assign(q, { status: action === 'accept' ? 'accepted' : 'rejected', decided_at: now(), decision_note: note || null })
          db.acts.push({ id: uid(), lead_id: l.id, type: 'quotation', summary: `Client ${action === 'accept' ? 'accepted' : 'rejected'} ${lbl}${note ? ' · ' + note : ''}`, done: true, created_by: current.id, created_at: now() })
          if (action === 'accept' && l.status !== 'won') { l.est_value = t.total; await this.updateLead(l.id, { stage_id: STAGES.find((x) => x.is_won).id }) }
          res = { id, status: q.status }
        } else if (action === 'revise') {
          if (!['approved', 'sent', 'rejected', 'expired'].includes(q.status)) throw new Error(`${lbl} cannot be revised (status ${q.status}). Edit the draft instead.`)
          if (db.quotes.some((x) => x.quote_no === q.quote_no && x.revision > q.revision)) throw new Error(`A newer revision of ${q.quote_no} already exists.`)
          const qd = now().slice(0, 10), vu = new Date(); vu.setDate(vu.getDate() + Number(db.settings.quotation.validity_days || 30))
          const n = { ...structuredClone(q), id: uid(), revision: q.revision + 1, parent_id: q.id, parent_status: q.status, quote_date: qd, valid_until: vu.toISOString().slice(0, 10),
            status: 'draft', created_by: current.id, created_at: now(), sent_at: null, decided_at: null, decision_note: null, approved_by: null, approved_at: null, approval_note: null }
          n.items = n.items.map((i) => ({ ...i, id: uid() }))
          q.status = 'revised'; if (note) q.decision_note = note
          db.quotes.push(n)
          res = { id: n.id, status: 'draft' }
        } else throw new Error('Unknown action ' + action)
      }
      save()
      return res
    },
    async deleteQuote(id) {
      const q = db.quotes.find((x) => x.id === id)
      if (!q) throw new Error('Quotation not found.')
      if (!isMgr() && q.created_by !== current.id) throw new Error('You cannot delete this quotation.')
      if (!['draft', 'pending_approval'].includes(q.status)) throw new Error('Only drafts can be deleted. Sent quotations stay on record.')
      const par = q.parent_id && db.quotes.find((x) => x.id === q.parent_id)
      if (par && par.status === 'revised') par.status = q.parent_status || 'sent'
      db.quotes = db.quotes.filter((x) => x.id !== id)
      save()
    },
    quoteSettings: () => delay(db.settings.quotation),
    async saveQuoteSettings(v) {
      if (!current?.is_master) throw new Error('Only a Master Admin can change quotation settings.')
      db.settings.quotation = { ...v }; save()
    },

    // ---- Cash & Bank ----
    cashAccounts: () => {
      const C = db.cash
      const td = now().slice(0, 10)
      return delay(C.accounts.map((a) => {
        const rows = C.book.filter((b) => b.account_id === a.id)
        return { ...a, balance: rows.reduce((s, b) => s + b.amount, 0), in_today: rows.filter((b) => b.txn_date === td && b.amount > 0).reduce((s, b) => s + b.amount, 0),
          out_today: -rows.filter((b) => b.txn_date === td && b.amount < 0).reduce((s, b) => s + b.amount, 0),
          last_close: C.closings.filter((c) => c.account_id === a.id).map((c) => c.close_date).sort().pop() || null }
      }))
    },
    cashBook: () => { if (lvl('accounts') < 1) return delay([]); return delay(db.cash.book.map((b) => ({ ...b, author: users().find((u) => u.id === b.created_by) || null })).sort((a, b) => a.txn_date.localeCompare(b.txn_date) || a.id - b.id)) },
    listReceipts: () => { if (lvl('accounts') < 1) return delay([]); return delay(db.cash.receipts.map((r) => { const q = db.quotes.find((x) => x.id === r.quotation_id); return { ...r, quote: q && { quote_no: q.quote_no, revision: q.revision }, author: users().find((u) => u.id === r.created_by) || null } }).sort((a, b) => b.created_at.localeCompare(a.created_at))) },
    async recordReceipt(p) {
      if (lvl('accounts') < 2) throw new Error('You do not have permission to record receipts (Accounts user level needed).')
      const amt = Number(p.amount)
      if (!(amt > 0)) throw new Error('Amount must be more than 0.')
      const q = p.quotation_id ? db.quotes.find((x) => x.id === p.quotation_id) : null
      if (p.quotation_id && (!q || q.status !== 'accepted')) throw new Error('Payments can be linked only to an accepted quotation.')
      const tk = p.ticket_id ? db.svc.tickets.find((x) => x.id === p.ticket_id) : null
      if (p.ticket_id) {
        if (!tk) throw new Error('Service ticket not found.')
        if (tk.coverage !== 'chargeable') throw new Error(`This ticket is covered (${tk.coverage}), no payment is due.`)
        if (!['resolved', 'closed'].includes(tk.status)) throw new Error('Service charges can be received after the job is resolved.')
        const bal = tk.charge_amount - db.cash.receipts.filter((r) => r.ticket_id === tk.id && r.status === 'posted').reduce((a, r) => a + r.amount, 0)
        if (amt > bal) throw new Error(`Amount is more than the balance due on ${tk.ticket_no} (Rs ${bal.toLocaleString('en-US')}).`)
      }
      const comp = p.company_id || q?.company_id || tk?.company_id || null
      const party = (p.received_from || '').trim() || db.companies.find((c) => c.id === comp)?.name || db.contacts.find((c) => c.id === q?.contact_id)?.full_name
      if (!party) throw new Error('Enter who the payment is received from.')
      const acc = db.cash.accounts.find((a) => a.id === Number(p.account_id))
      if ((p.mode || 'cash') !== 'cash' && acc?.kind === 'cash') throw new Error('Cheque / bank / online payments must go to a bank account.')
      const d = p.receipt_date || now().slice(0, 10)
      db.cash.seq.rcv += 1
      const no = `RCV-${d.slice(0, 4)}-${String(db.cash.seq.rcv).padStart(4, '0')}`
      const id = uid()
      cashPost(Number(p.account_id), d, amt, 'receipt', id, no, party, (p.purpose || (tk ? 'Service charges' : 'Customer payment')) + (q ? ' · ' + q.quote_no : tk ? ' · ' + tk.ticket_no : ''))
      if (tk) svcLog(tk.id, 'payment', `${no} · Rs ${amt.toLocaleString('en-US')}`)
      db.cash.receipts.push({ id, receipt_no: no, receipt_date: d, account_id: Number(p.account_id), company_id: comp, quotation_id: q?.id || null, ticket_id: tk?.id || null, received_from: party, amount: amt,
        mode: p.mode || 'cash', instrument_no: p.instrument_no || null, purpose: p.purpose || null, notes: p.notes || null, status: 'posted', created_by: current.id, created_at: now() })
      save(); return id
    },
    async cancelReceipt(id, reason) {
      if (lvl('accounts') < 3) throw new Error('Only an Accounts Manager can cancel a receipt.')
      if (!reason?.trim()) throw new Error('Please give a reason.')
      const r = db.cash.receipts.find((x) => x.id === id)
      if (!r || r.status === 'cancelled') throw new Error('Receipt not found or already cancelled.')
      cashPost(r.account_id, now().slice(0, 10), -r.amount, 'reversal', r.id, r.receipt_no, r.received_from, 'Cancelled: ' + reason)
      Object.assign(r, { status: 'cancelled', cancel_reason: reason, cancelled_at: now() })
      save()
    },
    receivables: () => {
      if (lvl('accounts') < 1) return delay([])
      return delay(db.quotes.filter((q) => q.status === 'accepted').map((q) => {
        const t = qTotals(q), rec = db.cash.receipts.filter((r) => r.quotation_id === q.id && r.status === 'posted').reduce((a, r) => a + r.amount, 0)
        return { quotation_id: q.id, quote_no: q.quote_no, revision: q.revision, subject: q.subject, company_id: q.company_id, company: db.companies.find((c) => c.id === q.company_id)?.name || null,
          total: t.total, received: rec, balance: t.total - rec, accepted_at: q.decided_at }
      }))
    },
    listExpenses: () => delay(db.cash.claims.filter((c) => lvl('accounts') >= 1 || c.claimant === current?.id)
      .map((c) => ({ ...c, who: users().find((u) => u.id === c.claimant) || null, decider: users().find((u) => u.id === c.decided_by) || null })).sort((a, b) => b.created_at.localeCompare(a.created_at))),
    async submitExpense(p) {
      const amt = Number(p.amount)
      if (!(amt > 0)) throw new Error('Amount must be more than 0.')
      if (!(p.description || '').trim()) throw new Error('Describe the expense.')
      const d = p.claim_date || now().slice(0, 10)
      if (d > now().slice(0, 10)) throw new Error('Date cannot be in the future.')
      db.cash.seq.exp += 1
      const id = uid(), no = `EXP-${d.slice(0, 4)}-${String(db.cash.seq.exp).padStart(4, '0')}`
      db.cash.claims.push({ id, claim_no: no, claim_date: d, claimant: current.id, category: p.category || 'Other', amount: amt, description: p.description.trim(), project: p.project || null, bill_ref: p.bill_ref || null, pay_to: (p.pay_to || '').trim() || null, status: 'submitted', created_at: now() })
      users().filter((u) => u.active && u.id !== current.id && (u.is_master || db.access.some((r) => r.user_id === u.id && r.module === 'accounts' && ['manager', 'admin'].includes(r.level))))
        .forEach((u) => notify(u.id, { type: 'expense_claim', title: 'Expense claim to approve', body: `${current.full_name} · Rs ${amt.toLocaleString('en-US')} · ${p.description.trim()}`, link: '/expenses', ref_id: id }))
      save(); return id
    },
    async decideExpense(id, approve, note) {
      if (lvl('accounts') < 3) throw new Error('Only an Accounts Manager can approve expense claims.')
      const c = db.cash.claims.find((x) => x.id === id)
      if (!c || c.status !== 'submitted') throw new Error('This claim is not waiting for approval.')
      if (c.claimant === current.id && !current.is_master) throw new Error('You cannot approve your own claim.')
      if (!approve && !(note || '').trim()) throw new Error('Give a reason for rejecting.')
      Object.assign(c, { status: approve ? 'approved' : 'rejected', decided_by: current.id, decided_at: now(), decision_note: note || null })
      notify(c.claimant, { type: 'expense_' + (approve ? 'approved' : 'rejected'), title: c.claim_no + (approve ? ' approved' : ' rejected'), body: note || null, link: '/expenses', ref_id: id })
      if (approve) notifyPayers('Ready to pay: ' + c.claim_no + ' · Rs ' + Number(c.amount).toLocaleString('en-US'), ((c.pay_to || '').trim() || users().find((u) => u.id === c.claimant)?.full_name) + ' · ' + c.description, id)
      save()
    },
    async payExpense(id, acc) {
      if (lvl('accounts') < 2) throw new Error('Only the cashier / accounts can pay claims.')
      const c = db.cash.claims.find((x) => x.id === id)
      if (!c || c.status !== 'approved') throw new Error('Only an approved claim can be paid.')
      cashPost(Number(acc), now().slice(0, 10), -c.amount, 'expense', c.id, c.claim_no, (c.pay_to || '').trim() || users().find((u) => u.id === c.claimant)?.full_name, c.category + ' · ' + c.description)
      Object.assign(c, { status: 'paid', paid_account: Number(acc), paid_by: current.id, paid_at: now() })
      notify(c.claimant, { type: 'expense_paid', title: c.claim_no + ' paid', link: '/expenses', ref_id: id })
      save()
    },
    async cashTransfer(p) {
      if (lvl('accounts') < 3) throw new Error('Only an Accounts Manager can transfer between accounts.')
      const f = Number(p.from_account), t = Number(p.to_account), amt = Number(p.amount)
      if (!f || !t || f === t) throw new Error('Choose two different accounts.')
      if (!(amt > 0)) throw new Error('Amount must be more than 0.')
      const d = p.transfer_date || now().slice(0, 10)
      const A = (i) => db.cash.accounts.find((a) => a.id === i).name
      const id = uid(), no = `CFT-${d.slice(0, 4)}-${String(db.cash.seq.cft + 1).padStart(4, '0')}`
      cashCheck(f, d, -amt); cashCheck(t, d, amt)
      db.cash.seq.cft += 1
      cashPost(f, d, -amt, 'transfer', id, no, A(t), 'Transfer to ' + A(t))
      cashPost(t, d, amt, 'transfer', id, no, A(f), 'Transfer from ' + A(f))
      db.cash.transfers.push({ id, transfer_no: no, transfer_date: d, from_account: f, to_account: t, amount: amt, reference: p.reference || null, notes: p.notes || null, created_by: current.id, created_at: now() })
      save(); return id
    },
    listClosings: () => { if (lvl('accounts') < 1) return delay([]); return delay(db.cash.closings.map((c) => ({ ...c, who: users().find((u) => u.id === c.closed_by) || null })).sort((a, b) => b.close_date.localeCompare(a.close_date))) },
    async closeDay(acc, d, counted, denoms, note) {
      if (lvl('accounts') < 2) throw new Error('Only the cashier / accounts can close the day.')
      acc = Number(acc); counted = Number(counted)
      if (d > now().slice(0, 10)) throw new Error('Cannot close a future date.')
      if (!(counted >= 0)) throw new Error('Enter the counted amount.')
      if (db.cash.closings.some((c) => c.account_id === acc && c.close_date >= d)) throw new Error('This day (or a later one) is already closed for this account.')
      const bal = db.cash.book.filter((b) => b.account_id === acc && b.txn_date <= d).reduce((a, b) => a + b.amount, 0)
      const diff = counted - bal
      if (diff !== 0 && !(note || '').trim()) throw new Error(`Counted cash differs from the book by Rs ${diff.toLocaleString('en-US')}. Explain the difference in the note.`)
      db.cash.closings.push({ id: db.cash.closings.length + 1, account_id: acc, close_date: d, system_balance: bal, counted, difference: diff, denominations: denoms || null, note: note || null, closed_by: current.id, closed_at: now() })
      if (diff !== 0) users().filter((u) => u.is_master).forEach((u) => notify(u.id, { type: 'cash_difference', title: 'Cash difference: ' + db.cash.accounts.find((a) => a.id === acc).name,
        body: `Book Rs ${bal.toLocaleString('en-US')}, counted Rs ${counted.toLocaleString('en-US')} (difference ${diff.toLocaleString('en-US')}). ${note}`, link: '/cash' }))
      save(); return diff
    },
    async saveCashAccount(p) {
      if (lvl('accounts') < 4) throw new Error('Only an Accounts Admin or Master Admin can manage cash / bank accounts.')
      if (!(p.name || '').trim()) throw new Error('Enter the account name.')
      if (p.id) { Object.assign(db.cash.accounts.find((a) => a.id === Number(p.id)), { name: p.name.trim(), bank_name: p.bank_name || null, account_no: p.account_no || null, active: p.active !== false }); save(); return Number(p.id) }
      if (db.cash.accounts.some((a) => a.name.toLowerCase() === p.name.trim().toLowerCase())) throw new Error('An account with this name already exists.')
      const id = Math.max(...db.cash.accounts.map((a) => a.id)) + 1
      db.cash.accounts.push({ id, name: p.name.trim(), kind: p.kind || 'cash', bank_name: p.bank_name || null, account_no: p.account_no || null, active: true })
      if (Number(p.opening) > 0) cashPost(id, now().slice(0, 10), Number(p.opening), 'opening', null, 'OPENING', null, 'Opening balance')
      save(); return id
    },

    // ---- HR & Payroll ----
    hrLookups: () => delay({ departments: db.hr.departments, sites: db.hr.sites, settings: db.settings.hr }),
    async addDept(name) { if (lvl('hr') < 3) throw new Error('HR Manager access needed'); if (db.hr.departments.some((d) => d.name.toLowerCase() === name.trim().toLowerCase())) throw new Error('Already exists'); db.hr.departments.push({ id: db.hr.departments.length + 1, name: name.trim(), active: true }); save() },
    async addSite(name) { if (lvl('hr') < 3) throw new Error('HR Manager access needed'); if (db.hr.sites.some((d) => d.name.toLowerCase() === name.trim().toLowerCase())) throw new Error('Already exists'); db.hr.sites.push({ id: db.hr.sites.length + 1, name: name.trim(), active: true }); save() },
    async saveHrSettings(v) {
      if (!current?.is_master && lvl('hr') < 4) throw new Error('Only an HR Admin or Master Admin can change HR rules.')
      const n = (k) => Number(v[k])
      if (!(n('working_days') >= 1 && n('working_days') <= 31)) throw new Error('Working days must be between 1 and 31.')
      if (!(n('work_hours_per_day') >= 1 && n('work_hours_per_day') <= 24)) throw new Error('Work hours per day must be between 1 and 24.')
      if (!(n('half_day_factor') >= 0 && n('half_day_factor') <= 1)) throw new Error('Half day deduction must be between 0 and 1.')
      if (n('late_grace_minutes') < 0 || n('lates_per_absent') < 0 || n('ot_multiplier') < 0) throw new Error('Values cannot be negative.')
      db.settings.hr = { ...v }; save()
    },
    async updateDept(id, patch) { if (lvl('hr') < 3) throw new Error('HR Manager access needed'); Object.assign(db.hr.departments.find((d) => d.id === id), patch); save() },
    async updateSite(id, patch) { if (lvl('hr') < 3) throw new Error('HR Manager access needed'); Object.assign(db.hr.sites.find((d) => d.id === id), patch); save() },
    listEmployees: () => {
      if (lvl('hr') >= 1 || lvl('payroll') >= 1 || lvl('accounts') >= 2) return delay(db.hr.employees)
      return delay(db.hr.employees.filter((e) => e.profile_id === current?.id))
    },
    async saveEmployee(p) {
      if (lvl('hr') < 2) throw new Error('You do not have permission to add or edit employees (HR user level needed).')
      if (!(p.full_name || '').trim()) throw new Error('Enter the employee name.')
      const cn = (p.cnic || '').replace(/\D/g, '')
      if (cn && db.hr.employees.some((e) => e.id !== p.id && (e.cnic || '').replace(/\D/g, '') === cn)) throw new Error('An employee with this CNIC already exists.')
      if (p.profile_id && db.hr.employees.some((e) => e.id !== p.id && e.profile_id === p.profile_id)) throw new Error('This ERP login is already linked to another employee.')
      let e = p.id ? db.hr.employees.find((x) => x.id === p.id) : null
      const isNew = !e
      if (isNew) { db.hr.seq.emp += 1; e = { id: uid(), emp_code: 'EMP-' + String(db.hr.seq.emp).padStart(4, '0'), created_at: now(), status: 'active', salary_type: 'monthly', employment_type: 'permanent',
        basic_salary: 0, house_rent: 0, conveyance: 0, other_allowance: 0, daily_rate: 0, overtime_rate: null, join_date: now().slice(0, 10) }; db.hr.employees.push(e) }
      const num = (v, old) => (v === '' || v == null ? old : Number(v))
      Object.assign(e, { full_name: p.full_name.trim(), father_name: p.father_name || null, cnic: p.cnic || null, phone: p.phone || null, emergency_phone: p.emergency_phone || null, address: p.address || null,
        department_id: p.department_id ? Number(p.department_id) : null, designation: p.designation || null, site_id: p.site_id ? Number(p.site_id) : null, join_date: p.join_date || e.join_date,
        employment_type: p.employment_type || e.employment_type, bank_name: p.bank_name || null, bank_account: p.bank_account || null, notes: p.notes || null, status: p.status || e.status,
        leave_date: (p.status || e.status) === 'left' ? p.leave_date || e.leave_date || now().slice(0, 10) : null })
      if (lvl('hr') >= 3) e.profile_id = p.profile_id || null
      if (isNew || lvl('payroll') >= 3 || lvl('hr') >= 4) {
        Object.assign(e, { salary_type: p.salary_type || e.salary_type, basic_salary: num(p.basic_salary, e.basic_salary), house_rent: num(p.house_rent, e.house_rent), conveyance: num(p.conveyance, e.conveyance),
          other_allowance: num(p.other_allowance, e.other_allowance), daily_rate: num(p.daily_rate, e.daily_rate), overtime_rate: p.overtime_rate === '' || p.overtime_rate == null ? null : Number(p.overtime_rate) })
      }
      if ([e.basic_salary, e.house_rent, e.conveyance, e.other_allowance, e.daily_rate].some((x) => x < 0)) throw new Error('Salary amounts cannot be negative.')
      save(); return e.id
    },
    attendanceRange: (from, to, employeeId) => {
      const me = myEmp()
      const all = lvl('hr') >= 1 || lvl('payroll') >= 1
      return delay(db.hr.attendance.filter((a) => a.att_date >= from && a.att_date <= to && (!employeeId || a.employee_id === employeeId) && (all || a.employee_id === me?.id)))
    },
    async markAttendance(d, rows) {
      if (lvl('hr') < 2) throw new Error('You do not have permission to mark attendance (HR user level needed).')
      if (d > now().slice(0, 10)) throw new Error('Cannot mark attendance for a future date.')
      const r = db.hr.runs.find((x) => x.month === d.slice(0, 8) + '01')
      if (r && r.status !== 'draft') throw new Error('Payroll for this month is already approved. Attendance for that month is locked.')
      let n = 0
      rows.forEach((x) => {
        db.hr.attendance = db.hr.attendance.filter((a) => !(a.employee_id === x.employee_id && a.att_date === d))
        if (!x.status) return
        db.hr.attendance.push({ id: Date.now() + n, employee_id: x.employee_id, att_date: d, status: x.status, late_minutes: Number(x.late_minutes) || 0, ot_hours: Number(x.ot_hours) || 0,
          site_id: x.site_id ? Number(x.site_id) : null, remarks: x.remarks || null, marked_by: current.id, marked_at: now() })
        n++
      })
      save(); return n
    },
    listAdvances: () => {
      const me = myEmp(), all = lvl('hr') >= 1 || lvl('payroll') >= 1 || lvl('accounts') >= 2
      return delay(db.hr.advances.filter((a) => all || a.employee_id === me?.id).map((a) => { const e = db.hr.employees.find((x) => x.id === a.employee_id); return { ...a, emp: e && { emp_code: e.emp_code, full_name: e.full_name } } })
        .sort((a, b) => b.created_at.localeCompare(a.created_at)))
    },
    async requestAdvance(p) {
      const emp = p.employee_id || myEmp()?.id
      if (!emp) throw new Error('Choose the employee.')
      if (emp !== myEmp()?.id && lvl('hr') < 2) throw new Error('You can request an advance only for yourself.')
      const amt = Number(p.amount), inst = p.installment ? Number(p.installment) : amt
      if (!(amt > 0)) throw new Error('Amount must be more than 0.')
      if (inst > amt) throw new Error('Monthly installment cannot be more than the advance.')
      if (db.hr.advances.some((a) => a.employee_id === emp && ['requested', 'approved'].includes(a.status))) throw new Error('This employee already has an advance waiting for approval or payment.')
      db.hr.seq.adv += 1
      const id = uid(), e = db.hr.employees.find((x) => x.id === emp)
      db.hr.advances.push({ id, adv_no: `ADV-${now().slice(0, 4)}-${String(db.hr.seq.adv).padStart(4, '0')}`, employee_id: emp, req_date: now().slice(0, 10), amount: amt, installment: inst, reason: p.reason || null, status: 'requested', recovered: 0, created_by: current.id, created_at: now() })
      users().filter((u) => u.active && u.id !== current.id && (u.is_master || db.access.some((r) => r.user_id === u.id && r.module === 'hr' && ['manager', 'admin'].includes(r.level))))
        .forEach((u) => notify(u.id, { type: 'advance_request', title: 'Advance request: ' + e.full_name, body: `Rs ${amt.toLocaleString('en-US')}${p.reason ? ' · ' + p.reason : ''}`, link: '/advances', ref_id: id }))
      save(); return id
    },
    async decideAdvance(id, approve, note) {
      if (lvl('hr') < 3) throw new Error('Only an HR Manager can approve advances.')
      const a = db.hr.advances.find((x) => x.id === id)
      if (!a || a.status !== 'requested') throw new Error('This advance is not waiting for approval.')
      if (a.employee_id === myEmp()?.id && !current.is_master) throw new Error('You cannot approve your own advance.')
      if (!approve && !(note || '').trim()) throw new Error('Give a reason for rejecting.')
      Object.assign(a, { status: approve ? 'approved' : 'rejected', decided_by: current.id, decided_at: now(), decision_note: note || null })
      if (approve) notifyPayers('Ready to pay: advance ' + a.adv_no + ' · Rs ' + Number(a.amount).toLocaleString('en-US'), (db.hr.employees.find((e) => e.id === a.employee_id)?.full_name || '') + (a.reason ? ' · ' + a.reason : ''), id)
      save()
    },
    async payAdvance(id, acc) {
      if (lvl('accounts') < 2) throw new Error('Only the cashier / accounts can pay advances.')
      const a = db.hr.advances.find((x) => x.id === id)
      if (!a || a.status !== 'approved') throw new Error('Only an approved advance can be paid.')
      cashPost(Number(acc), now().slice(0, 10), -a.amount, 'advance', a.id, a.adv_no, db.hr.employees.find((e) => e.id === a.employee_id)?.full_name, 'Salary advance · ' + (a.reason || ''))
      Object.assign(a, { status: 'paid', paid_account: Number(acc), paid_at: now() }); save()
    },
    payrollRuns: () => delay((lvl('payroll') >= 1 || lvl('accounts') >= 2 ? db.hr.runs : []).slice().sort((a, b) => b.month.localeCompare(a.month))),
    payrollRun: (month) => {
      if (lvl('payroll') < 1 && lvl('accounts') < 2) return delay(null)
      const run = db.hr.runs.find((r) => r.month === month)
      if (!run) return delay(null)
      return delay({ ...run, slips: db.hr.slips.filter((x) => x.run_id === run.id).map((x) => ({ ...x, emp: db.hr.employees.find((e) => e.id === x.employee_id) })).sort((a, b) => a.emp.emp_code.localeCompare(b.emp.emp_code)) })
    },
    async generatePayroll(month) {
      if (lvl('payroll') < 3) throw new Error('Only a Payroll Manager can generate payroll.')
      if (month > now().slice(0, 8) + '01') throw new Error('Cannot generate payroll for a future month.')
      const r = genPayroll(month, current.id); save(); return r.id
    },
    async adjustPayslip(id, add, ded, note) {
      if (lvl('payroll') < 3) throw new Error('Only a Payroll Manager can adjust payslips.')
      const x = db.hr.slips.find((y) => y.id === id), run = db.hr.runs.find((r) => r.id === x.run_id)
      if (run.status !== 'draft') throw new Error('Payroll is already approved. Adjustments are locked.')
      add = Number(add) || 0; ded = Number(ded) || 0
      if (add < 0 || ded < 0) throw new Error('Amounts cannot be negative.')
      if ((add || ded) && !(note || '').trim()) throw new Error('Write the reason for the adjustment.')
      Object.assign(x, { other_addition: add, other_deduction: ded, adjust_note: note || null, net: Math.max(0, r2(x.gross - x.absent_deduction - x.late_deduction + x.ot_amount + add - ded - x.advance_deduction)) })
      runTotals(run); save()
    },
    async approvePayroll(id) {
      if (lvl('payroll') < 4) throw new Error('Only a Payroll Admin or Master Admin can approve payroll.')
      const run = db.hr.runs.find((r) => r.id === id)
      if (!run || run.status !== 'draft') throw new Error('Only a draft payroll can be approved.')
      if (run.generated_by === current.id && !current.is_master) throw new Error('The person who generated payroll cannot approve it.')
      const m0 = new Date(run.month + 'T00:00:00'), last = ymd(new Date(m0.getFullYear(), m0.getMonth() + 1, 0))
      if (last > now().slice(0, 10)) throw new Error(`${m0.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })} is not over yet. Payroll can be approved from ${new Date(last).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}.`)
      Object.assign(run, { status: 'approved', approved_by: current.id, approved_at: now() })
      db.hr.slips.filter((x) => x.run_id === id).forEach((x) => { const e = db.hr.employees.find((y) => y.id === x.employee_id); if (e?.profile_id) notify(e.profile_id, { type: 'payslip', title: 'Your payslip is ready', link: '/my-hr', ref_id: x.id }) })
      save()
    },
    async paySalaries(id, acc, ids) {
      if (lvl('accounts') < 2) throw new Error('Only the cashier / accounts can pay salaries.')
      const run = db.hr.runs.find((r) => r.id === id)
      if (!run || run.status === 'draft') throw new Error('Payroll must be approved before salaries are paid.')
      const todo = db.hr.slips.filter((x) => x.run_id === id && !x.paid && (!ids || ids.includes(x.id)))
      const total = todo.reduce((a, x) => a + x.net, 0)
      cashCheck(Number(acc), now().slice(0, 10), -total)
      todo.forEach((x) => {
        const e = db.hr.employees.find((y) => y.id === x.employee_id)
        if (x.net > 0) cashPost(Number(acc), now().slice(0, 10), -x.net, 'salary', x.id, `SAL-${run.month.slice(0, 7)}-${e.emp_code}`, e.full_name, 'Salary ' + new Date(run.month).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }))
        recoverAdvances(x)
        Object.assign(x, { paid: true, paid_account: Number(acc), paid_at: now() })
      })
      if (!db.hr.slips.some((x) => x.run_id === id && !x.paid)) run.status = 'paid'
      save(); return todo.length
    },
    mySlips: (employeeId) => delay(db.hr.slips.filter((x) => x.employee_id === employeeId).map((x) => {
      const run = db.hr.runs.find((r) => r.id === x.run_id)
      return { ...x, run: { month: run.month, status: run.status }, emp: db.hr.employees.find((e) => e.id === x.employee_id) }
    }).filter((x) => x.run.status !== 'draft' || lvl('payroll') >= 1)),

    // ---- Service ----
    svcSettings: () => delay(db.settings.service),
    async saveSvcSettings(v) { if (!current?.is_master) throw new Error('Only a Master Admin can change service settings.'); db.settings.service = { ...v }; save() },
    listInstallations: () => {
      if (lvl('service') < 1 && lvl('crm') < 1) return delay([])
      return delay(db.svc.installations.map((i) => ({ ...i, company: db.companies.find((c) => c.id === i.company_id) || null, item: db.items.find((x) => x.id === i.item_id) || null }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at)))
    },
    async saveInstallation(p) {
      if (lvl('service') < 2) throw new Error('You do not have permission to register equipment (Service user level needed).')
      const it = p.item_id ? db.items.find((x) => x.id === p.item_id) : null
      const desc = (p.description || '').trim() || it?.name
      if (!desc) throw new Error('Describe the equipment.')
      const q = p.quotation_id ? db.quotes.find((x) => x.id === p.quotation_id) : null
      const comp = p.company_id || q?.company_id
      if (!comp) throw new Error('Choose the client.')
      const sn = (p.serial_no || '').trim()
      if (sn && db.svc.installations.some((i) => i.id !== p.id && (i.serial_no || '').toLowerCase() === sn.toLowerCase())) throw new Error(`Serial number ${sn} is already registered.`)
      const wm = p.warranty_months === '' || p.warranty_months == null ? Number(db.settings.service.default_warranty_months) : Number(p.warranty_months)
      if (!(wm >= 0 && wm <= 240)) throw new Error('Warranty months must be between 0 and 240.')
      const idate = p.install_date || now().slice(0, 10)
      const end = (() => { const x = new Date(idate + 'T00:00:00'); x.setMonth(x.getMonth() + wm); x.setDate(x.getDate() - 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` })()
      if (p.id) {
        if (lvl('service') < 3) throw new Error('Only a Service Manager can edit registered equipment.')
        Object.assign(db.svc.installations.find((i) => i.id === p.id), { company_id: comp, item_id: it?.id || null, description: desc, serial_no: sn || null, location: p.location || null, install_date: idate, warranty_months: wm, warranty_end: end, status: p.status || 'active', notes: p.notes || null })
        save(); return p.id
      }
      db.svc.seq.ins += 1
      const id = uid()
      db.svc.installations.push({ id, asset_no: 'INS-' + String(db.svc.seq.ins).padStart(5, '0'), company_id: comp, contact_id: q?.contact_id || null, quotation_id: q?.id || null, item_id: it?.id || null,
        description: desc, serial_no: sn || null, location: p.location || null, install_date: idate, warranty_months: wm, warranty_end: end, status: 'active', notes: p.notes || null, created_by: current.id, created_at: now() })
      save(); return id
    },
    listAmc: () => {
      if (lvl('service') < 1 && lvl('crm') < 1 && lvl('accounts') < 1) return delay([])
      return delay(db.svc.amc.map((a) => ({ ...a, company: db.companies.find((c) => c.id === a.company_id) || null, equipment: a.equipment.map((x) => ({ installation_id: x })),
        visits: db.svc.visits.filter((v) => v.amc_id === a.id) })).sort((a, b) => b.start_date.localeCompare(a.start_date)))
    },
    async saveAmc(p) {
      if (lvl('service') < 3) throw new Error('Only a Service Manager can create AMC contracts.')
      if (!p.company_id) throw new Error('Choose the client.')
      if (!p.start_date || !p.end_date) throw new Error('Enter start and end dates.')
      if (p.end_date <= p.start_date) throw new Error('End date must be after the start date.')
      const eq = p.equipment || []
      if (eq.some((x) => db.svc.installations.find((i) => i.id === x)?.company_id !== p.company_id)) throw new Error('All equipment in the AMC must belong to the same client.')
      db.svc.seq.amc += 1
      const a = { id: uid(), contract_no: `AMC-${p.start_date.slice(0, 4)}-${String(db.svc.seq.amc).padStart(4, '0')}`, company_id: p.company_id, start_date: p.start_date, end_date: p.end_date,
        visits_per_year: Number(p.visits_per_year ?? 4), amount: Number(p.amount || 0), billing: p.billing || 'yearly', scope: p.scope || null, status: 'active', renewed_from: p.renewed_from || null, created_by: current.id, created_at: now(), equipment: eq }
      db.svc.amc.push(a)
      const span = (new Date(a.end_date) - new Date(a.start_date)) / 86400000
      const n = Math.round(a.visits_per_year * span / 365)
      for (let i = 1; i <= n; i++) {
        const d = new Date(new Date(a.start_date + 'T00:00:00').getTime() + Math.floor(span * i / (n + 1)) * 86400000)
        db.svc.visits.push({ id: uid(), visit_no: nextVis(), amc_id: a.id, ticket_id: null, company_id: a.company_id, kind: 'preventive', planned_date: ymd(d), technician: null, status: 'planned', report: null })
      }
      save(); return a.id
    },
    async cancelAmc(id, reason) {
      if (lvl('service') < 3) throw new Error('Only a Service Manager can cancel an AMC.')
      if (!(reason || '').trim()) throw new Error('Give a reason.')
      const a = db.svc.amc.find((x) => x.id === id); if (!a || a.status !== 'active') throw new Error('AMC not active.')
      a.status = 'cancelled'; a.scope = (a.scope ? a.scope + '\n' : '') + 'Cancelled: ' + reason
      db.svc.visits.filter((v) => v.amc_id === id && v.status === 'planned' && v.planned_date >= now().slice(0, 10)).forEach((v) => (v.status = 'cancelled'))
      save()
    },
    listVisits: () => {
      if (lvl('service') < 1) return delay([])
      return delay(db.svc.visits.map((v) => ({ ...v, company: db.companies.find((c) => c.id === v.company_id) || null, amc: db.svc.amc.find((a) => a.id === v.amc_id) || null,
        ticket: db.svc.tickets.find((t) => t.id === v.ticket_id) || null })).sort((a, b) => a.planned_date.localeCompare(b.planned_date)))
    },
    async visitAction(id, action, report, tech, d) {
      const v = db.svc.visits.find((x) => x.id === id); if (!v) throw new Error('Visit not found.')
      if (action === 'plan') {
        if (lvl('service') < 3) throw new Error('Only a Service Manager can plan visits.')
        if (v.status !== 'planned') throw new Error('This visit is already ' + v.status + '.')
        if (tech) v.technician = tech
        if (d) v.planned_date = d
        if (tech) notify(tech, { type: 'visit_planned', title: 'Preventive visit ' + v.visit_no, body: 'Planned for ' + v.planned_date, link: '/amc' })
      } else {
        if (v.technician !== current.id && lvl('service') < 3) throw new Error('Only the technician or a Service Manager can update this visit.')
        if (v.status !== 'planned') throw new Error('This visit is already ' + v.status + '.')
        if (action === 'done' && !(report || '').trim()) throw new Error('Write the visit report (what was checked / serviced).')
        const lim = new Date(); lim.setDate(lim.getDate() + 7)
        if (action === 'done' && v.planned_date > ymd(lim)) throw new Error(`This visit is planned for ${v.planned_date}. It cannot be marked done this early.`)
        Object.assign(v, { status: action, report: report || v.report, done_at: now(), done_by: current.id })
      }
      save()
    },
    listTickets: () => delay(db.svc.tickets.filter((t) => lvl('service') >= 1 || lvl('crm') >= 3 || t.created_by === current?.id).map(svcDecorate).sort((a, b) => b.created_at.localeCompare(a.created_at))),
    async getTicket(id) {
      const t = db.svc.tickets.find((x) => x.id === id)
      if (!t || !(lvl('service') >= 1 || lvl('crm') >= 3 || t.created_by === current?.id || (lvl('store') >= 2 && db.svc.parts.some((p) => p.ticket_id === id)))) throw new Error('Ticket not found or you do not have access')
      return delay({ ...svcDecorate(t), log: db.svc.log.filter((l) => l.ticket_id === id).map((l) => ({ ...l, who: users().find((u) => u.id === l.by_user) || null })),
        parts: db.svc.parts.filter((p) => p.ticket_id === id).map((p) => ({ ...p, item: db.items.find((i) => i.id === p.item_id), move: db.moves.find((m) => m.id === p.move_id) || null })),
        visits: db.svc.visits.filter((v) => v.ticket_id === id) })
    },
    async createTicket(p) {
      if (!(p.complaint || '').trim()) throw new Error('Describe the complaint.')
      const ins = p.installation_id ? db.svc.installations.find((i) => i.id === p.installation_id) : null
      const comp = ins?.company_id || p.company_id
      if (!comp) throw new Error('Choose the client or the equipment.')
      const amc = ins ? amcCovering(ins.id) : null
      const today = now().slice(0, 10)
      const coverage = ins && ins.warranty_end >= today ? 'warranty' : amc ? 'amc' : 'chargeable'
      const pr = p.priority || 'normal'
      db.svc.seq.srv += 1
      const id = uid(), no = `SRV-${today.slice(0, 4)}-${String(db.svc.seq.srv).padStart(4, '0')}`
      db.svc.tickets.push({ id, ticket_no: no, company_id: comp, installation_id: ins?.id || null, amc_id: amc?.id || null, caller_name: p.caller_name || null, caller_phone: p.caller_phone || null,
        channel: p.channel || 'phone', complaint: p.complaint.trim(), priority: pr, coverage, status: 'open', sla_due: new Date(Date.now() + Number(db.settings.service['sla_hours_' + pr] || 48) * 3600000).toISOString(),
        assigned_to: null, charge_amount: 0, created_by: current.id, created_at: now() })
      svcLog(id, 'created', coverage + ' · ' + pr + ' priority')
      users().filter((u) => u.active && u.id !== current.id && (u.is_master || db.access.some((r) => r.user_id === u.id && r.module === 'service' && ['manager', 'admin'].includes(r.level))))
        .forEach((u) => notify(u.id, { type: 'service_ticket', title: 'New complaint ' + no + (['urgent', 'high'].includes(pr) ? ` (${pr})` : ''), body: db.companies.find((c) => c.id === comp)?.name + ' · ' + p.complaint.trim().slice(0, 120), link: '/service/' + id, ref_id: id }))
      save(); return id
    },
    async ticketAction(id, action, p = {}) {
      const t = db.svc.tickets.find((x) => x.id === id); if (!t) throw new Error('Ticket not found.')
      const mgr = lvl('service') >= 3, mine = t.assigned_to === current.id
      let note = (p.note || '').trim() || null
      const closed = ['resolved', 'closed', 'cancelled'].includes(t.status)
      if (action === 'assign') {
        if (!mgr) throw new Error('Only a Service Manager can assign tickets.')
        if (!p.technician) throw new Error('Choose the technician.')
        if (closed) throw new Error('This ticket is already ' + t.status + '.')
        Object.assign(t, { assigned_to: p.technician, assigned_at: now(), status: t.status === 'open' ? 'assigned' : t.status })
        db.svc.visits.push({ id: uid(), visit_no: nextVis(), amc_id: null, ticket_id: id, company_id: t.company_id, kind: 'breakdown', planned_date: p.visit_date || now().slice(0, 10), technician: p.technician, status: 'planned', report: null })
        notify(p.technician, { type: 'ticket_assigned', title: 'Job assigned: ' + t.ticket_no, body: t.complaint.slice(0, 140), link: '/service/' + id, ref_id: id })
        note = note || 'Assigned to ' + users().find((u) => u.id === p.technician)?.full_name
      } else if (['start', 'hold', 'resolve'].includes(action)) {
        if (!mine && !mgr) throw new Error('Only the assigned technician or a Service Manager can update this job.')
        if (closed) throw new Error('This ticket is already ' + t.status + '.')
        if (!t.assigned_to) throw new Error('Assign a technician first.')
        if (action === 'start') Object.assign(t, { status: 'in_progress', started_at: t.started_at || now(), hold_reason: null })
        else if (action === 'hold') { if (!note) throw new Error('Why is the job on hold? (e.g. waiting for parts)'); Object.assign(t, { status: 'on_hold', hold_reason: note }) }
        else {
          if (!(p.resolution || '').trim()) throw new Error('Write what was done to fix it.')
          if (db.svc.parts.some((x) => x.ticket_id === id && x.status === 'requested')) throw new Error('Some parts are still waiting to be issued by the store.')
          Object.assign(t, { status: 'resolved', resolved_at: now(), resolution: p.resolution.trim(), root_cause: p.root_cause || null,
            charge_amount: t.coverage === 'chargeable' ? Number(p.charge_amount === '' || p.charge_amount == null ? db.settings.service.visit_charge : p.charge_amount) : 0 })
          db.svc.visits.filter((v) => v.ticket_id === id && v.status === 'planned').forEach((v) => Object.assign(v, { status: 'done', done_at: now(), done_by: current.id, report: t.resolution }))
          note = note || t.resolution
        }
      } else if (action === 'close') {
        if (!mgr) throw new Error('Only a Service Manager can close tickets.')
        if (t.status !== 'resolved') throw new Error('Only a resolved ticket can be closed.')
        Object.assign(t, { status: 'closed', closed_at: now(), feedback_rating: p.rating ? Number(p.rating) : t.feedback_rating })
      } else if (action === 'reopen') {
        if (!mgr) throw new Error('Only a Service Manager can reopen tickets.')
        if (!['resolved', 'closed'].includes(t.status)) throw new Error('Only a resolved or closed ticket can be reopened.')
        if (!note) throw new Error('Why is it being reopened?')
        Object.assign(t, { status: t.assigned_to ? 'assigned' : 'open', resolved_at: null, closed_at: null })
      } else if (action === 'cancel') {
        if (!mgr && t.created_by !== current.id) throw new Error('Only a Service Manager can cancel tickets.')
        if (['closed', 'cancelled'].includes(t.status)) throw new Error('This ticket is already ' + t.status + '.')
        if (!note) throw new Error('Give a reason.')
        t.status = 'cancelled'
        db.svc.visits.filter((v) => v.ticket_id === id && v.status === 'planned').forEach((v) => (v.status = 'cancelled'))
        db.svc.parts.filter((x) => x.ticket_id === id && x.status === 'requested').forEach((x) => (x.status = 'cancelled'))
      } else if (action === 'note') { if (!note) throw new Error('Write the note.') } else throw new Error('Unknown action ' + action)
      svcLog(id, action, note); save()
    },
    async requestParts(id, lines) {
      const t = db.svc.tickets.find((x) => x.id === id); if (!t) throw new Error('Ticket not found.')
      if (t.assigned_to !== current.id && lvl('service') < 3) throw new Error('Only the assigned technician or a Service Manager can request parts.')
      if (['resolved', 'closed', 'cancelled'].includes(t.status)) throw new Error('This ticket is already ' + t.status + '.')
      const ok = (lines || []).filter((l) => l.item_id && Number(l.qty) > 0)
      if (!ok.length) throw new Error('Add at least one part with quantity.')
      ok.forEach((l) => db.svc.parts.push({ id: Date.now() + Math.random(), ticket_id: id, item_id: l.item_id, qty: Number(l.qty), status: 'requested', move_id: null, requested_by: current.id, requested_at: now() }))
      svcLog(id, 'parts_requested', ok.length + ' part line(s)')
      users().filter((u) => u.active && (u.is_master || db.access.some((r) => r.user_id === u.id && r.module === 'store' && ['user', 'manager', 'admin'].includes(r.level))))
        .forEach((u) => notify(u.id, { type: 'parts_request', title: 'Parts needed for ' + t.ticket_no, body: ok.length + ' item(s) to issue', link: '/service/' + id, ref_id: id }))
      save(); return ok.length
    },
    async issueParts(id, store) {
      const t = db.svc.tickets.find((x) => x.id === id)
      const req = db.svc.parts.filter((x) => x.ticket_id === id && x.status === 'requested')
      if (!req.length) throw new Error('No parts waiting to be issued.')
      const mid = await this.postMove({ type: 'out', store_id: store, party: db.companies.find((c) => c.id === t.company_id)?.name, reference: t.ticket_no, project: 'Service', notes: 'Spare parts for ' + t.ticket_no,
        lines: req.map((x) => ({ item_id: x.item_id, qty: x.qty })) })
      req.forEach((x) => Object.assign(x, { status: 'issued', move_id: mid, issued_by: current.id, issued_at: now() }))
      svcLog(id, 'parts_issued', db.moves.find((m) => m.id === mid)?.move_no)
      if (t.assigned_to) notify(t.assigned_to, { type: 'parts_issued', title: 'Parts issued for ' + t.ticket_no, link: '/service/' + id, ref_id: id })
      save(); return mid
    },
    serviceDues: () => {
      if (lvl('accounts') < 1 && lvl('service') < 3) return delay([])
      return delay(db.svc.tickets.filter((t) => t.coverage === 'chargeable' && t.charge_amount > 0 && ['resolved', 'closed'].includes(t.status)).map((t) => {
        const rec = db.cash.receipts.filter((r) => r.ticket_id === t.id && r.status === 'posted').reduce((a, r) => a + r.amount, 0)
        return { ticket_id: t.id, ticket_no: t.ticket_no, company: db.companies.find((c) => c.id === t.company_id)?.name, charge: t.charge_amount, received: rec, balance: t.charge_amount - rec, resolved_at: t.resolved_at }
      }))
    },

    // ---- Purchase ----
    purSettings: () => delay(db.settings.purchase),
    async savePurSettings(v) { if (!current?.is_master) throw new Error('Only a Master Admin can change purchase settings.'); db.settings.purchase = { ...v }; save() },
    listSuppliers: () => delay(purView() || lvl('import') >= 1 ? [...P().suppliers].sort((a, b) => a.name.localeCompare(b.name)) : []),
    async saveSupplier(p) {
      if (lvl('purchase') < 2 && lvl('import') < 2) throw new Error('You do not have permission to add or edit suppliers (Purchase user level needed).')
      const name = (p.name || '').trim()
      if (!name) throw new Error('Enter the supplier name.')
      if (P().suppliers.some((x) => x.id !== p.id && x.name.toLowerCase() === name.toLowerCase())) throw new Error(`A supplier named "${name}" already exists.`)
      let sp = p.id ? P().suppliers.find((x) => x.id === p.id) : null
      if (!sp) { P().seq.sup += 1; sp = { id: uid(), supplier_code: 'SUP-' + String(P().seq.sup).padStart(4, '0'), active: true, created_at: now(), country: 'Pakistan', payment_days: 30, kind: 'local' }; P().suppliers.push(sp) }
      Object.assign(sp, { name, kind: p.kind || sp.kind, contact_person: p.contact_person || null, phone: p.phone || null, email: p.email || null, address: p.address || null, city: p.city || null,
        country: p.country || sp.country, ntn: p.ntn || null, strn: p.strn || null, payment_days: p.payment_days === '' || p.payment_days == null ? sp.payment_days : Number(p.payment_days),
        bank_details: p.bank_details || null, categories: p.categories || null, active: p.active ?? sp.active, notes: p.notes || null })
      save(); return sp.id
    },
    listPRs: () => delay(P().prs.filter((r) => purView() || r.created_by === current?.id).map((r) => ({ ...r, lines: r.lines.map((l) => ({ ...l, item: db.items.find((i) => i.id === l.item_id) })),
      author: users().find((u) => u.id === r.created_by) || null })).sort((a, b) => b.created_at.localeCompare(a.created_at))),
    async submitPR(p) {
      if (lvl('store') < 2 && lvl('purchase') < 2 && lvl('projects') < 2 && lvl('service') < 3) throw new Error('You do not have permission to request purchases.')
      const lines = (p.lines || []).filter((l) => l.item_id && Number(l.qty) > 0).map((l, k) => ({ id: k + 1, item_id: l.item_id, qty: Number(l.qty), remarks: l.remarks || null }))
      if (!lines.length) throw new Error('Add at least one item with quantity.')
      P().seq.pr += 1
      const r = { id: uid(), pr_no: `PR-${now().slice(0, 4)}-${String(P().seq.pr).padStart(4, '0')}`, req_date: now().slice(0, 10), needed_by: p.needed_by || null, store_id: p.store_id ? Number(p.store_id) : null,
        purpose: p.purpose || null, status: 'submitted', created_by: current.id, created_at: now(), lines }
      P().prs.push(r)
      notifyMod('purchase', 3, { type: 'purchase_request', title: 'Purchase request ' + r.pr_no, body: lines.length + ' item(s)' + (r.purpose ? ' · ' + r.purpose : ''), link: '/purchase', ref_id: r.id })
      save(); return r.id
    },
    async decidePR(id, approve, note) {
      if (lvl('purchase') < 3) throw new Error('Only a Purchase Manager can approve purchase requests.')
      const r = P().prs.find((x) => x.id === id)
      if (!r || r.status !== 'submitted') throw new Error('This request is not waiting for approval.')
      if (!approve && !(note || '').trim()) throw new Error('Give a reason for rejecting.')
      Object.assign(r, { status: approve ? 'approved' : 'rejected', decided_by: current.id, decided_at: now(), decision_note: note || null })
      notify(r.created_by, { type: 'pr_' + (approve ? 'approved' : 'rejected'), title: r.pr_no + (approve ? ' approved' : ' rejected'), body: note || null, link: '/purchase', ref_id: id })
      save()
    },
    listPOs: () => delay(purView() ? P().pos.map((po) => ({ ...po, supplier: P().suppliers.find((x) => x.id === po.supplier_id), author: users().find((u) => u.id === po.created_by) || null }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at)) : []),
    async getPO(id) {
      const po = P().pos.find((x) => x.id === id)
      if (!po || !purView()) throw new Error('Purchase order not found or you do not have access')
      return delay({ ...po, supplier: P().suppliers.find((x) => x.id === po.supplier_id), lines: po.lines.map((l) => ({ ...l, amount: l.qty * l.rate, item: db.items.find((i) => i.id === l.item_id) })),
        author: users().find((u) => u.id === po.created_by) || null, approver: users().find((u) => u.id === po.approved_by) || null,
        receipts: P().receipts.filter((r) => r.po_id === id).map((r) => ({ ...r, move: db.moves.find((m) => m.id === r.move_id) })),
        bills: P().bills.filter((b) => b.po_id === id).map(({ id, bill_no, supplier_invoice, bill_date, total, status }) => ({ id, bill_no, supplier_invoice, bill_date, total, status })) })
    },
    async savePO(p) {
      if (lvl('purchase') < 2) throw new Error('You do not have permission to make purchase orders (Purchase user level needed).')
      if (!p.supplier_id) throw new Error('Choose the supplier.')
      if (!p.store_id) throw new Error('Choose the store where goods will be delivered.')
      if (!P().suppliers.some((x) => x.id === p.supplier_id && x.active)) throw new Error('Supplier not found or inactive.')
      let po
      if (!p.id) {
        let pr = null
        if (p.pr_id) { pr = P().prs.find((x) => x.id === p.pr_id); if (pr?.status !== 'approved') throw new Error(`Purchase request ${pr?.pr_no} is not approved.`) }
        P().seq.po += 1
        po = { id: uid(), po_no: `PO-${(p.po_date || now()).slice(0, 4)}-${String(P().seq.po).padStart(4, '0')}`, status: 'draft', created_by: current.id, created_at: now(), pr_id: pr?.id || null, lines: [],
          terms: p.terms ?? db.settings.purchase.po_terms }
        if (pr) Object.assign(pr, { status: 'ordered', po_id: po.id })
        P().pos.push(po)
      } else {
        po = P().pos.find((x) => x.id === p.id)
        if (!['draft', 'pending_approval', 'approved'].includes(po.status)) throw new Error(`PO ${po.po_no} is already ${po.status} and cannot be edited.`)
        if (lvl('purchase') < 3 && po.created_by !== current.id) throw new Error('Only the person who made this PO or a Purchase Manager can edit it.')
        Object.assign(po, { status: 'draft', approved_by: null, approved_at: null })
        if (p.terms != null) po.terms = p.terms
      }
      Object.assign(po, { supplier_id: p.supplier_id, po_date: p.po_date || po.po_date || now().slice(0, 10), expected_date: p.expected_date || null, store_id: Number(p.store_id),
        tax_percent: p.tax_percent === '' || p.tax_percent == null ? po.tax_percent ?? Number(db.settings.purchase.default_tax_percent) : Number(p.tax_percent),
        discount_percent: p.discount_percent === '' || p.discount_percent == null ? po.discount_percent ?? 0 : Number(p.discount_percent), notes: p.notes ?? po.notes ?? null })
      if (p.lines) {
        const ls = []
        for (const l of p.lines) {
          if (!l.item_id) continue
          if (!(Number(l.qty) > 0)) throw new Error('Quantity must be more than 0.')
          if (l.rate === '' || Number(l.rate) < 0) throw new Error('Enter the rate for every line.')
          ls.push({ id: Date.now() + ls.length, sort: ls.length + 1, item_id: l.item_id, description: l.description || null, qty: Number(l.qty), rate: Number(l.rate), received_qty: 0, billed_qty: 0 })
        }
        if (!ls.length) throw new Error('Add at least one item to the PO.')
        po.lines = ls
      }
      poTotals(po); save(); return po.id
    },
    async poAction(id, action, note) {
      const po = P().pos.find((x) => x.id === id); if (!po) throw new Error('Purchase order not found.')
      const mgr = lvl('purchase') >= 3
      if (action === 'submit') {
        if (po.status !== 'draft') throw new Error(`PO ${po.po_no} is not a draft.`)
        if (!po.needs_approval) { Object.assign(po, { status: 'approved', approved_at: now() }) } else {
          Object.assign(po, { status: 'pending_approval', approval_note: null })
          notifyMod('purchase', 3, { type: 'po_approval', title: 'PO approval needed: ' + po.po_no, body: supName(po.supplier_id) + ' · Rs ' + Math.round(po.total).toLocaleString('en-US'), link: '/purchase/' + id, ref_id: id })
        }
      } else if (action === 'approve' || action === 'return') {
        if (!mgr) throw new Error('Only a Purchase Manager can approve purchase orders.')
        if (po.status !== 'pending_approval') throw new Error(`PO ${po.po_no} is not waiting for approval.`)
        if (po.created_by === current.id && !current.is_master) throw new Error('You cannot approve your own purchase order.')
        if (action === 'approve') Object.assign(po, { status: 'approved', approved_by: current.id, approved_at: now(), approval_note: note || null })
        else Object.assign(po, { status: 'draft', approval_note: note || 'Returned for changes' })
        notify(po.created_by, { type: 'po_' + action, title: po.po_no + (action === 'approve' ? ' approved' : ' returned for changes'), body: note || null, link: '/purchase/' + id, ref_id: id })
      } else if (action === 'send') {
        if (po.status === 'draft' && po.needs_approval) throw new Error(`PO ${po.po_no} needs approval before it can be sent.`)
        if (!['draft', 'approved'].includes(po.status)) throw new Error(`PO ${po.po_no} cannot be sent (status ${po.status}).`)
        Object.assign(po, { status: 'sent', approved_at: po.approved_at || now() })
        notifyMod('store', 2, { type: 'po_sent', title: 'Goods expected: ' + po.po_no, body: supName(po.supplier_id) + (po.expected_date ? ' · by ' + po.expected_date : ''), link: '/purchase/' + id, ref_id: id })
      } else if (action === 'cancel') {
        if (!mgr && po.created_by !== current.id) throw new Error('Only a Purchase Manager can cancel this PO.')
        if (po.lines.some((l) => l.received_qty > 0)) throw new Error('Goods have been received on this PO. Close it instead of cancelling.')
        if (!(note || '').trim()) throw new Error('Give a reason.')
        Object.assign(po, { status: 'cancelled', approval_note: note })
        P().prs.filter((r) => r.po_id === id).forEach((r) => Object.assign(r, { status: 'approved', po_id: null }))
      } else if (action === 'close') {
        if (!mgr) throw new Error('Only a Purchase Manager can close a PO.')
        if (!['partial', 'sent', 'approved'].includes(po.status)) throw new Error(`PO ${po.po_no} cannot be closed (status ${po.status}).`)
        if (!(note || '').trim()) throw new Error('Why is the rest not needed?')
        Object.assign(po, { status: 'closed', approval_note: note })
      } else throw new Error('Unknown action ' + action)
      save(); return po.status
    },
    async receivePO(id, lines, notes) {
      if (lvl('store') < 2) throw new Error('Only a store user can receive goods.')
      const po = P().pos.find((x) => x.id === id); if (!po) throw new Error('Purchase order not found.')
      if (!['sent', 'approved', 'partial'].includes(po.status)) throw new Error(`Goods can be received only on an approved or sent PO (this one is ${po.status}).`)
      const got = []
      for (const l of lines) {
        const q = Number(l.qty) || 0; if (q <= 0) continue
        const pl = po.lines.find((x) => x.id === l.line_id); if (!pl) throw new Error('Line not found on this PO.')
        if (pl.received_qty + q > pl.qty) throw new Error(`Cannot receive more than ordered for ${db.items.find((i) => i.id === pl.item_id)?.name} (ordered ${pl.qty}, already received ${pl.received_qty}).`)
        got.push({ pl, q })
      }
      if (!got.length) throw new Error('Enter the quantity received.')
      const mid = await this.postMove({ type: 'in', store_id: po.store_id, party: supName(po.supplier_id), reference: po.po_no, notes: notes || 'Received against ' + po.po_no,
        lines: got.map(({ pl, q }) => ({ item_id: pl.item_id, qty: q, rate: pl.rate })) })
      got.forEach(({ pl, q }) => { pl.received_qty += q; const it = db.items.find((i) => i.id === pl.item_id); if (it) it.purchase_rate = pl.rate })
      P().receipts.push({ id: P().receipts.length + 1, po_id: id, move_id: mid, lines: got.map(({ pl, q }) => ({ line_id: pl.id, qty: q })), received_by: current.id, received_at: now() })
      po.status = po.lines.some((l) => l.received_qty < l.qty) ? 'partial' : 'received'
      notifyMod('purchase', 2, { type: 'po_received', title: 'Goods received: ' + po.po_no, body: db.moves.find((m) => m.id === mid)?.move_no, link: '/purchase/' + id, ref_id: id })
      save(); return mid
    },
    listBills: () => {
      if (lvl('purchase') < 1 && lvl('accounts') < 1) return delay([])
      return delay(P().bills.map((b) => ({ ...b, supplier: P().suppliers.find((x) => x.id === b.supplier_id), po: P().pos.find((x) => x.id === b.po_id) || null,
        payments: P().payments.filter((x) => x.bill_id === b.id), author: users().find((u) => u.id === b.created_by) || null })).sort((a, b) => b.created_at.localeCompare(a.created_at)))
    },
    async createBill(p) {
      if (lvl('purchase') < 2 && lvl('accounts') < 2) throw new Error('You do not have permission to enter supplier bills.')
      const sp = P().suppliers.find((x) => x.id === p.supplier_id); if (!sp) throw new Error('Choose the supplier.')
      const d = p.bill_date || now().slice(0, 10)
      if (d > now().slice(0, 10)) throw new Error('Bill date cannot be in the future.')
      const inv = (p.supplier_invoice || '').trim()
      if (inv && P().bills.some((b) => b.supplier_id === sp.id && (b.supplier_invoice || '').toLowerCase() === inv.toLowerCase() && b.status !== 'cancelled')) throw new Error(`Supplier invoice ${inv} is already entered for this supplier.`)
      let lines = [], sub, tax, po = null
      if (p.po_id) {
        po = P().pos.find((x) => x.id === p.po_id)
        if (!po || po.supplier_id !== sp.id) throw new Error('This PO does not belong to the supplier.')
        for (const l of p.lines || []) {
          const q = Number(l.qty) || 0; if (q <= 0) continue
          const pl = po.lines.find((x) => x.id === l.po_line_id); if (!pl) throw new Error('Line not on this PO.')
          if (pl.billed_qty + q > pl.received_qty) throw new Error(`Bill quantity for ${db.items.find((i) => i.id === pl.item_id)?.name} is more than received (received ${pl.received_qty}, already billed ${pl.billed_qty}). Receive the goods first.`)
          lines.push({ pl, q })
        }
        if (!lines.length) throw new Error('Enter the quantity being billed.')
        sub = lines.reduce((a, { pl, q }) => a + Math.round(q * pl.rate * 100) / 100, 0)
        sub = Math.round(sub * (1 - po.discount_percent / 100) * 100) / 100
        tax = Math.round(sub * po.tax_percent) / 100
      } else {
        sub = Number(p.amount) || 0; tax = Number(p.tax_amount) || 0
        if (sub <= 0) throw new Error('Enter the bill amount.')
        if (tax < 0) throw new Error('Tax cannot be negative.')
        if (!(p.description || '').trim()) throw new Error('Describe what this bill is for.')
      }
      P().seq.sb += 1
      const due = p.due_date || (() => { const x = new Date(d); x.setDate(x.getDate() + sp.payment_days); return ymd(x) })()
      const b = { id: uid(), bill_no: `SB-${d.slice(0, 4)}-${String(P().seq.sb).padStart(4, '0')}`, supplier_id: sp.id, po_id: po?.id || null, supplier_invoice: inv || null, bill_date: d, due_date: due,
        description: p.description || null, subtotal: sub, tax_amount: tax, total: sub + tax, status: 'pending', created_by: current.id, created_at: now(),
        lines: po ? lines.map(({ pl, q }, k) => ({ id: k + 1, po_line_id: pl.id, description: db.items.find((i) => i.id === pl.item_id)?.name, qty: q, rate: pl.rate })) : [{ id: 1, po_line_id: null, description: p.description.trim(), qty: 1, rate: sub }] }
      lines.forEach(({ pl, q }) => (pl.billed_qty += q))
      P().bills.push(b)
      notifyMod('accounts', 3, { type: 'supplier_bill', title: 'Supplier bill to approve', body: sp.name + ' · Rs ' + Math.round(b.total).toLocaleString('en-US'), link: '/payables', ref_id: b.id })
      save(); return b.id
    },
    async billAction(id, action, note) {
      const b = P().bills.find((x) => x.id === id); if (!b) throw new Error('Bill not found.')
      const unbill = () => { const po = P().pos.find((x) => x.id === b.po_id); if (po) b.lines.forEach((l) => { const pl = po.lines.find((x) => x.id === l.po_line_id); if (pl) pl.billed_qty -= l.qty }) }
      if (action === 'approve' || action === 'reject') {
        if (lvl('accounts') < 3) throw new Error('Only an Accounts Manager can approve supplier bills.')
        if (b.status !== 'pending') throw new Error(`Bill ${b.bill_no} is not waiting for approval.`)
        if (b.created_by === current.id && !current.is_master) throw new Error('You cannot approve a bill you entered.')
        if (action === 'reject' && !(note || '').trim()) throw new Error('Give a reason for rejecting.')
        Object.assign(b, { status: action === 'approve' ? 'approved' : 'rejected', approved_by: current.id, approved_at: now(), decision_note: note || null })
        if (action === 'reject') unbill()
      } else if (action === 'cancel') {
        if (lvl('accounts') < 3) throw new Error('Only an Accounts Manager can cancel a bill.')
        if (billPaid(id) > 0) throw new Error('This bill has payments. Cancel the payments first.')
        if (['cancelled', 'rejected'].includes(b.status)) throw new Error('Bill is already ' + b.status + '.')
        if (!(note || '').trim()) throw new Error('Give a reason.')
        Object.assign(b, { status: 'cancelled', decision_note: note }); unbill()
      } else throw new Error('Unknown action ' + action)
      save()
    },
    async paySupplier(p) {
      if (lvl('accounts') < 2) throw new Error('Only the cashier / accounts can pay suppliers.')
      const b = P().bills.find((x) => x.id === p.bill_id); if (!b) throw new Error('Bill not found.')
      if (!['approved', 'partial'].includes(b.status)) throw new Error(`Bill ${b.bill_no} must be approved before payment (status ${b.status}).`)
      const amt = Number(p.amount)
      if (!(amt > 0)) throw new Error('Amount must be more than 0.')
      const bal = b.total - billPaid(b.id)
      if (amt > bal + 0.001) throw new Error(`Amount is more than the balance of ${b.bill_no} (Rs ${bal.toLocaleString('en-US')}).`)
      const acc = db.cash.accounts.find((a) => a.id === Number(p.account_id))
      if ((p.mode || 'bank_transfer') !== 'cash' && acc?.kind === 'cash') throw new Error('Cheque / bank / online payments must go from a bank account.')
      const d = p.pay_date || now().slice(0, 10)
      P().seq.sp += 1
      const id = uid(), no = `SP-${d.slice(0, 4)}-${String(P().seq.sp).padStart(4, '0')}`
      cashPost(Number(p.account_id), d, -amt, 'supplier_payment', id, no, supName(b.supplier_id), 'Payment for ' + b.bill_no + (b.supplier_invoice ? ` (inv ${b.supplier_invoice})` : ''))
      P().payments.push({ id, pay_no: no, supplier_id: b.supplier_id, bill_id: b.id, pay_date: d, account_id: Number(p.account_id), amount: amt, mode: p.mode || 'bank_transfer', instrument_no: p.instrument_no || null,
        notes: p.notes || null, status: 'posted', created_by: current.id, created_at: now() })
      b.status = billPaid(b.id) >= b.total - 0.001 ? 'paid' : 'partial'
      save(); return id
    },
    async cancelSupplierPayment(id, reason) {
      if (lvl('accounts') < 3) throw new Error('Only an Accounts Manager can cancel a payment.')
      if (!(reason || '').trim()) throw new Error('Give a reason.')
      const sp = P().payments.find((x) => x.id === id); if (!sp || sp.status === 'cancelled') throw new Error('Payment not found or already cancelled.')
      cashPost(sp.account_id, now().slice(0, 10), sp.amount, 'reversal', sp.id, sp.pay_no, supName(sp.supplier_id), 'Cancelled: ' + reason)
      Object.assign(sp, { status: 'cancelled', cancel_reason: reason })
      const b = P().bills.find((x) => x.id === sp.bill_id); b.status = billPaid(b.id) === 0 ? 'approved' : 'partial'
      save()
    },
    payables: () => {
      if (lvl('accounts') < 1 && lvl('purchase') < 1) return delay([])
      const t = now().slice(0, 10)
      return delay(P().bills.filter((b) => ['pending', 'approved', 'partial'].includes(b.status)).map((b) => {
        const paid = billPaid(b.id)
        return { bill_id: b.id, bill_no: b.bill_no, supplier_id: b.supplier_id, supplier: supName(b.supplier_id), supplier_invoice: b.supplier_invoice, bill_date: b.bill_date, due_date: b.due_date,
          total: b.total, paid, balance: b.total - paid, status: b.status, days_overdue: Math.max(0, Math.round((new Date(t) - new Date(b.due_date)) / 86400000)) }
      }).sort((a, b) => a.due_date.localeCompare(b.due_date)))
    },
    listLeads: () => delay(db.leads.filter(visible).map(decorate).sort((a, b) => b.created_at.localeCompare(a.created_at))),
    async getLead(id) {
      const l = db.leads.find((x) => x.id === id)
      if (!l || !visible(l)) throw new Error('Lead not found or you do not have access')
      const activities = db.acts.filter((a) => a.lead_id === id)
        .map((a) => ({ ...a, author: USERS.find((u) => u.id === a.created_by) || null }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
      const d = decorate(l)
      return delay({ ...d, company_full: d.company, activities })
    },
    async findContactByPhone(phone) {
      const n = normPhone(phone); if (n.length < 10) return null
      const c = db.contacts.find((x) => x.mobile_norm === n)
      return delay(c ? { ...c, company: db.companies.find((x) => x.id === c.company_id) || null } : null)
    },
    async createLead({ contact, company, lead, firstFollowup }) {
      let companyId = company?.id || null
      if (!companyId && company?.name) {
        companyId = uid()
        db.companies.push({ id: companyId, name: company.name, type: company.type || null, city: contact.city, area: contact.area,
          house_no: contact.house_no, street: contact.street, is_client: false, created_by: current.id, created_at: now(), updated_at: now() })
      }
      let contactId = contact?.id || null
      if (!contactId && contact?.full_name) {
        const n = normPhone(contact.mobile)
        if (n && db.contacts.some((c) => c.mobile_norm === n)) throw new Error('This mobile number already belongs to a contact')
        contactId = uid()
        db.contacts.push({ ...contact, id: contactId, company_id: companyId, mobile_norm: n, created_by: current.id, created_at: now() })
      }
      db.seq += 1
      const id = uid()
      db.leads.push({ status: 'open', priority: 'normal', stage_id: 1, assigned_to: current.id, ...lead, id,
        lead_no: `L-${new Date().getFullYear()}-${String(db.seq).padStart(4, '0')}`, company_id: companyId, contact_id: contactId,
        created_by: current.id, created_at: now(), updated_at: now() })
      if (firstFollowup) db.acts.push({ id: uid(), lead_id: id, type: 'followup', summary: 'First follow-up', due_at: firstFollowup, done: false, created_by: current.id, created_at: now() })
      syncLead(id); save()
      return id
    },
    async updateLead(id, patch) {
      const l = db.leads.find((x) => x.id === id)
      if (!l || !visible(l)) throw new Error('No access')
      const oldStage = l.stage_id
      Object.assign(l, patch, { updated_at: now() })
      if (patch.stage_id && patch.stage_id !== oldStage) {
        const s = STAGES.find((x) => x.id === patch.stage_id)
        l.status = s.is_won ? 'won' : s.is_lost ? 'lost' : 'open'
        if (s.is_won || s.is_lost) db.acts.filter((a) => a.lead_id === id && !a.done).forEach((a) => Object.assign(a, { done: true, done_at: now(), outcome: 'Auto-closed (' + l.status + ')' }))
        syncLead(id)
        if (s.is_won && l.company_id) { const c = db.companies.find((x) => x.id === l.company_id); if (c) c.is_client = true }
        db.acts.push({ id: uid(), lead_id: id, type: 'stage_change', summary: 'Stage changed to ' + s.name, done: true, created_by: current.id, created_at: now() })
      }
      save()
    },
    async addActivity(leadId, a) {
      db.acts.push({ id: uid(), lead_id: leadId, ...a, done_at: a.done ? now() : null, created_by: current.id, created_at: now() })
      syncLead(leadId); save()
    },
    async completeActivity(id, outcome) {
      const a = db.acts.find((x) => x.id === id); if (!a) return
      Object.assign(a, { done: true, done_at: now(), outcome: outcome || a.outcome || null })
      syncLead(a.lead_id); save()
    },
    listFollowups: () => delay(db.acts.filter((a) => !a.done && a.due_at).map((a) => {
      const l = db.leads.find((x) => x.id === a.lead_id)
      return l && visible(l) && l.status === 'open' ? { ...a, lead: decorate(l) } : null
    }).filter(Boolean).sort((a, b) => a.due_at.localeCompare(b.due_at))),
    listCompanies: () => delay(db.companies.map((c) => ({
      ...c, contacts: [{ count: db.contacts.filter((x) => x.company_id === c.id).length }],
      leads: db.leads.filter((l) => l.company_id === c.id && visible(l)).map(({ id, status, est_value }) => ({ id, status, est_value })),
    })).sort((a, b) => a.name.localeCompare(b.name))),
    async getCompany(id) {
      const c = db.companies.find((x) => x.id === id)
      return delay({ ...c, contacts: db.contacts.filter((x) => x.company_id === id),
        leads: db.leads.filter((l) => l.company_id === id && visible(l)).map(decorate) })
    },
   }
  return withActivity(api, { get db() { return db }, current: () => current, users, notify, save })
}

// ---- activity notifications (demo copy of database/20): every action → Master Admins (+ the person it is about) ----
const ACT_RX = /^(save|create|post|record|pay|cancel|approve|decide|submit|add|receive|bill|close|generate|adjust|apply|link|verify|transfer|issue|import(Action)?|so(Action|FromQuote)|project(Action)|tender(Action)|asset(Action)|quote(Action)|milestoneDone|exitGatePass|returnGatePass|markAttendance|setAccess|inviteUser|cm(Save|Record|Add|Cancel|Complaint|Cash|Close|Generate|Import))/
const ACT_ROUTE = [[/CmComplaint|cmComplaint/, 'cms', '/cm-complaints'], [/CmClient|cmClient/, 'cms', '/cm-clients'], [/CmPayment|CmBill|cmPayment|cmBill/, 'cms', '/cm-billing'], [/CmCash|cmCash/, 'cms', '/cm-cash'], [/Cm|^cm/, 'cms', '/cm'], [/import/i, 'import', '/import'], [/^(so|createDC|cancelDC|createInvoice|cancelInvoice|receiveInvoice|applyReceipt)/, 'sales', '/sales'], [/project|milestone|diary|guarantee/i, 'projects', '/projects'],
  [/tender/i, 'crm', '/tenders'], [/asset/i, 'assets', '/assets'], [/saveDocument/, 'documents', '/documents'], [/employeeDoc|Employee/i, 'hr', '/employees'], [/attendance/i, 'hr', '/attendance'], [/advance/i, 'hr', '/advances'],
  [/payroll|payslip|salar/i, 'payroll', '/payroll'], [/expense/i, 'accounts', '/expenses'], [/manualJV|glAccount|bank|accountsSettings/i, 'accounts', '/accounts'], [/receipt|cash|transfer|closeDay/i, 'accounts', '/cash'],
  [/supplierBill|bill|paySupplier|Payable/i, 'purchase', '/payables'], [/supplier/i, 'purchase', '/suppliers'], [/PO|purchase|request/i, 'purchase', '/purchase'], [/gate/i, 'store', '/gatepasses'],
  [/move|stock|item/i, 'store', '/moves'], [/quot/i, 'crm', '/quotations'], [/lead|activity|company|contact/i, 'crm', '/leads'], [/^cm/, 'cms', '/cm'], [/access|invite|user/i, 'admin', '/users']]
const human = (n) => n.replace(/^cm/, 'Client Management ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\b(So|Dc|Po|Jv|Gl)\b/g, (x) => x.toUpperCase()).replace(/^./, (c) => c.toUpperCase())
function withActivity(api, c) {
  const out = {}
  for (const [k, fn] of Object.entries(api)) {
    if (typeof fn !== 'function' || !ACT_RX.test(k) || /Url$|Notification/.test(k)) { out[k] = fn; continue }
    out[k] = async function (...a) {
      c.depth = (c.depth || 0) + 1
      let r
      try { r = await fn.apply(out, a) } finally { c.depth -= 1 }
      if (c.depth > 0) return r   // inner call of another action: one notification for the whole action
      try {
        const me = c.current(), S = { masters: true, people: true, modules: {}, ...(c.db.settings.notify || {}) }
        const [, mod, link] = ACT_ROUTE.find(([rx]) => rx.test(k)) || [null, 'admin', null]
        if (me && S.modules[mod] !== false) {
          const p = a.find((x) => x && typeof x === 'object' && !Array.isArray(x)) || {}
          const who = new Set(S.masters ? c.users().filter((u) => u.is_master && u.active !== false).map((u) => u.id) : [])
          if (S.people) ['assigned_to', 'pm_id', 'owner_id', 'claimant', 'user_id'].forEach((f) => p[f] && who.add(p[f]))
          const isNew = /^(create|add|record|post|submit)/.test(k) || (/^save/.test(k) && !p.id)
          if (isNew && S.team !== false && !['admin', 'documents'].includes(mod)) {
            const LVN = { view: 1, user: 2, manager: 3, admin: 4 }
            c.users().filter((u) => u.active !== false && c.db.access.some((x) => x.user_id === u.id && ((x.module === mod && LVN[x.level] >= 2) || (mod === 'cms' && x.module === 'accounts' && LVN[x.level] >= 3)))).forEach((u) => who.add(u.id))
          }
          if (S.people && p.staff_id) { const st = (c.db.cm?.staff || []).find((x) => x.id === Number(p.staff_id)); if (st?.profile_id) who.add(st.profile_id) }
          if (S.people && p.employee_id) { const e = c.db.hr.employees.find((x) => x.id === p.employee_id); if (e?.profile_id) who.add(e.profile_id) }
          const t = new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
          const act = /Action$/.test(k) && typeof a[1] === 'string' ? a[1].replace(/_/g, ' ') : null
          const what = p.title || p.name || p.full_name || p.code || p.description || p.doc_type || null
          const title = human(k).replace(/ Action$/, '').replace(/\bCm /, '').replace(/^Create |^Add /, 'New ').replace(/^Save (.*)/, isNew ? 'New $1' : '$1 updated') + (act ? ' · ' + act : '') + (what ? ': ' + String(what).slice(0, 60) : '')
          who.forEach((u) => { if (u !== me.id) c.notify(u, { type: 'activity', title, body: `By ${me.full_name} · ${t}`, link, sender: me.id }) })
          c.save()
        }
      } catch { /* notifications never break the action */ }
      return r
    }
  }
  return out
}
