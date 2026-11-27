import { cmHolding } from './demoCm'
// Demo data + demo functions for the later ERP modules (same rules as database/14..19).
// Import · Sales · Accounts (GL) · Projects · Tenders · Assets · Documents · CEO dashboard

export const TENDER_DEFAULTS = { checklist: ['Tender documents purchased', 'Pre-bid meeting / site visit', 'Technical proposal', 'Financial proposal (BOQ priced)', 'Bid security (pay order / CDR / bank guarantee)', 'Company registration, NTN, STRN, PEC', 'Affidavit / undertaking on stamp paper', 'Past experience and client letters', 'Audited accounts / bank statement', 'Bid sealed, signed and stamped'], alert_days: [7, 3, 1] }
export const IMPORT_DEFAULTS = { lc_alert_days: 15, lc_alert_days2: 7, eta_alert_days: 5, default_free_days: 7, default_currency: 'USD', landing_charge_percent: 1 }
export const IMP_HEADS = [
  ['supplier_payment', 'Supplier payment (TT / LC)'], ['lc_charges', 'LC charges'], ['bank_charges', 'Bank charges'], ['freight', 'Freight'], ['insurance', 'Insurance'],
  ['customs_duty', 'Customs duty'], ['acd', 'Additional customs duty'], ['rd', 'Regulatory duty'], ['sales_tax', 'Sales tax (import)'], ['income_tax', 'Income tax (import)'],
  ['excise', 'Excise'], ['port_charges', 'Port / terminal charges'], ['agent_fee', 'Clearing agent fee'], ['transport', 'Transport'], ['other', 'Other'],
]
export const impHead = (h) => IMP_HEADS.find((x) => x[0] === h)?.[1] || h
const GKIND_L = { bid_security: 'Bid security', performance: 'Performance guarantee', advance_payment: 'Advance payment guarantee', retention: 'Retention guarantee', other: 'Guarantee' }
const DUTY_HEADS = ['customs_duty', 'acd', 'rd', 'sales_tax', 'income_tax', 'excise']

export const GL_CHART = [
  ['1190', 'Cash in transit (transfers between accounts)', 'asset', 'Cash and bank', 'cash_clear'], ['1200', 'Accounts receivable (customers)', 'asset', 'Current assets', 'ar'],
  ['1250', 'Staff salary advances', 'asset', 'Current assets', 'staff_adv'], ['1260', 'Input sales tax (claimable)', 'asset', 'Current assets', 'input_tax'],
  ['1265', 'Advance income tax (paid at import)', 'asset', 'Current assets', 'wht_adv'], ['1300', 'Stock in store (inventory)', 'asset', 'Current assets', 'inventory'],
  ['1310', 'Goods in transit (imports)', 'asset', 'Current assets', 'git'], ['1350', 'Client cash box (Client Management)', 'asset', 'Cash and bank', 'cm_box'],
  ['1355', 'Staff floats (Client Management)', 'asset', 'Current assets', 'cm_float'], ['1360', 'Client payments received online (to match)', 'asset', 'Cash and bank', 'cm_online'],
  ['1500', 'Fixed assets (tools, machines, vehicles)', 'asset', 'Fixed assets', 'fixed_assets'], ['2000', 'Accounts payable (suppliers)', 'liability', 'Current liabilities', 'ap'],
  ['2050', 'Goods received, bill not received', 'liability', 'Current liabilities', 'grni'], ['2100', 'Output sales tax payable', 'liability', 'Current liabilities', 'output_tax'],
  ['2900', 'Suspense (to be checked)', 'liability', 'Current liabilities', 'suspense'], ['3000', 'Opening balances / owner capital', 'equity', 'Equity', 'opening'],
  ['3100', 'Retained earnings', 'equity', 'Equity', 'retained'], ['4000', 'Sales', 'income', 'Revenue', 'sales'], ['4100', 'Service income (Client Management)', 'income', 'Revenue', 'service_income'],
  ['4900', 'Other income', 'income', 'Other income', 'other_income'], ['5000', 'Cost of goods sold', 'expense', 'Cost of sales', 'cogs'],
  ['5100', 'Material used on sites / projects', 'expense', 'Cost of sales', 'material_used'], ['5200', 'Stock adjustments (loss / gain)', 'expense', 'Cost of sales', 'stock_adj'],
  ['6000', 'Salaries and wages', 'expense', 'Operating expenses', 'salaries'], ['6100', 'General expenses (expense claims)', 'expense', 'Operating expenses', 'expenses'],
  ['6150', 'Field expenses (Client Management)', 'expense', 'Operating expenses', 'cm_expenses'], ['6200', 'Purchases and services (non-stock bills)', 'expense', 'Operating expenses', 'purchase_exp'],
].map(([code, name, type, grp, sys_key], i) => ({ id: i + 1, code, name, type, grp, sys_key, cash_account_id: null, active: true }))

const iso = (d) => d.toISOString().slice(0, 10)
const dAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d) }
const r2 = (n) => Math.round(n * 100) / 100
const fmtD = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
const nf = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 })
const diffDays = (a, b) => Math.round((new Date(a + 'T00:00:00') - new Date(b + 'T00:00:00')) / 86400000)

// ---------------------------------------------------------------- seed
export function seedErp({ cash, moves, ledger, items, pur, quotes }) {
  const post = (account_id, txn_date, amount, source_type, source_id, doc_no, party, description) =>
    cash.book.push({ id: cash.book.length + 1, account_id, txn_date, amount, source_type, source_id, doc_no, party, description, created_by: 'u-acc', created_at: txn_date + 'T11:00:00.000Z' })
  // ---- import ----
  const hs = [['8501.52', 'Electric motors, AC multi-phase 750 W to 75 kW', 20, 2, 0, 18, 6], ['8428.33', 'Belt type conveyors', 11, 2, 0, 18, 6],
    ['8536.50', 'Switches, relays, contactors', 20, 6, 0, 18, 6], ['8537.10', 'Control panels / PLC boards', 20, 6, 0, 18, 6],
    ['9031.80', 'Sensors / measuring instruments', 3, 2, 0, 18, 6], ['4010.12', 'Conveyor belts of rubber', 20, 6, 0, 18, 6], ['8525.89', 'CCTV cameras', 20, 6, 0, 18, 6]]
    .map(([code, description, cd, acd, rd, st, wht], i) => ({ id: i + 1, code, description, cd, acd, rd, st, wht, note: 'Check current tariff', active: true }))
  const itemHs = { it0: 1, it1: 6, it2: 5, it3: 4, it4: 3, it5: 3 }
  items.forEach((it) => (it.hs_code_id = itemHs[it.id] || null))
  const agents = [
    { id: 1, name: 'Karachi Clearing House', license_no: 'CHAL-2231', contact_person: 'Mr. Junaid', phone: '0321-2211334', email: null, rate_per_gd: 25000, rate_per_container: 18000, notes: 'Sea cargo, KICT / PICT', active: true },
    { id: 2, name: 'Lahore Dry Port Agents', license_no: 'CHAL-4410', contact_person: 'Mr. Akram', phone: '0300-4455112', email: null, rate_per_gd: 18000, rate_per_container: 15000, notes: 'Dry port + air cargo', active: true },
  ]
  const imp = { hs, agents, files: [], lines: [], costs: [], log: [], receipts: [], seq: 0 }
  const mk = (sup, cur, fx, status, ago, lines, extra = {}) => {
    imp.seq += 1
    const id = 'imp' + imp.seq
    const f = { id, imp_no: 'IMP-2026-' + String(imp.seq).padStart(4, '0'), supplier_id: sup, po_id: null, currency: cur, fx_rate: fx, incoterm: 'FOB', pi_no: 'PI-' + (5100 + imp.seq), pi_date: dAgo(ago),
      ready_date: dAgo(ago - 20), pay_mode: 'tt', lc_no: null, lc_bank: null, lc_open_date: null, lc_expiry: null, tt_date: null, ship_mode: 'sea', vessel: null, bl_no: null, container_no: null, etd: null, eta: null,
      arrival_date: null, free_days: null, agent_id: null, gd_no: null, gd_date: null, cleared_date: null, store_id: 1, status, notes: null, cancel_reason: null, created_by: 'u-pur', created_at: dAgo(ago) + 'T10:00:00.000Z', ...extra }
    imp.files.push(f)
    lines.forEach(([item_id, qty, rate], k) => imp.lines.push({ id: imp.lines.length + 1, import_id: id, sort: k + 1, item_id, description: null, hs_code_id: itemHs[item_id] || null, qty, fc_rate: rate, received_qty: 0, landed_rate: null }))
    imp.log.push({ id: imp.log.length + 1, import_id: id, action: 'created', note: 'PI ' + f.pi_no, by_user: 'u-pur', at: f.created_at })
    return f
  }
  const cost = (f, head, amount, ago, paid, extra = {}) => {
    const c = { id: 'ic' + (imp.costs.length + 1), import_id: f.id, head, amount, fc_amount: extra.fc || null, claimable: ['sales_tax', 'income_tax'].includes(head), paid_to: extra.to || null, ref_no: extra.ref || null,
      cost_date: dAgo(ago), account_id: paid ? 3 : null, status: paid ? 'paid' : 'unpaid', paid_by: paid ? 'u-acc' : null, paid_at: paid ? dAgo(ago) + 'T12:00:00.000Z' : null, notes: null, created_by: 'u-pur', created_at: dAgo(ago) + 'T09:00:00.000Z' }
    imp.costs.push(c)
    if (paid) post(3, dAgo(ago), -amount, 'import_cost', c.id, f.imp_no, c.paid_to || 'Import cost', impHead(head) + (c.ref_no ? ' · ' + c.ref_no : ''))
    return c
  }
  // 1: shipped, ETA in 3 days, LC expiring soon
  const f1 = mk('sp5', 'EUR', 305, 'shipped', 40, [['it0', 20, 180], ['it2', 50, 38]], { pay_mode: 'lc', lc_no: 'LC/MZN/2026/118', lc_bank: 'Meezan Bank', lc_open_date: dAgo(30), lc_expiry: dAgo(-10),
    bl_no: 'MSKU7781230', vessel: 'Maersk Kalmar', container_no: 'MSKU 778123-0', etd: dAgo(18), eta: dAgo(-3) })
  cost(f1, 'lc_charges', 42000, 30, true, { to: 'Meezan Bank' })
  cost(f1, 'freight', 185000, 18, true, { to: 'Maersk Pakistan' })
  // 2: arrived at port, free days running, duty assessed (unpaid)
  const f2 = mk('sp5', 'EUR', 302, 'arrived', 55, [['it1', 600, 9.5]], { tt_date: dAgo(45), bl_no: 'HLCU4410022', vessel: 'Hapag Bremen', etd: dAgo(30), eta: dAgo(3), arrival_date: dAgo(2), free_days: 7, agent_id: 1 })
  cost(f2, 'supplier_payment', r2(600 * 9.5 * 302), 45, true, { fc: 5700, ref: 'TT 2290' })
  cost(f2, 'freight', 96000, 30, true, { to: 'Hapag-Lloyd' })
  cost(f2, 'customs_duty', 380000, 1, false, { ref: 'PSID 3210-7781' })
  cost(f2, 'sales_tax', 365000, 1, false, { ref: 'PSID 3210-7781' })
  // 3: closed earlier — received into store at landed cost
  const f3 = mk('sp5', 'EUR', 298, 'closed', 90, [['it3', 4, 420]], { tt_date: dAgo(85), bl_no: 'CMAU5523311', etd: dAgo(70), eta: dAgo(45), arrival_date: dAgo(44), free_days: 7, agent_id: 2,
    gd_no: 'LPAF-HC-22871', gd_date: dAgo(40), cleared_date: dAgo(39), store_id: 1 })
  cost(f3, 'supplier_payment', r2(4 * 420 * 298), 85, true, { fc: 1680 })
  cost(f3, 'freight', 60000, 70, true); cost(f3, 'customs_duty', 110000, 40, true, { to: 'Pakistan Customs' }); cost(f3, 'agent_fee', 18000, 39, true, { to: 'Lahore Dry Port Agents' }); cost(f3, 'transport', 22000, 38, true)
  const l3 = imp.lines.find((l) => l.import_id === f3.id), land3 = r2((4 * 420 * 298 + 60000 + 110000 + 18000 + 22000) / 4)
  Object.assign(l3, { received_qty: 4, landed_rate: land3 })
  const mv = { id: 'mv-imp3', move_no: 'GRN-2026-0080', type: 'in', store_id: 1, to_store_id: null, move_date: dAgo(37), party: 'ULMA Handling Systems', reference: f3.imp_no + ' / GD ' + f3.gd_no, project: null,
    notes: 'Import received at landed cost', status: 'posted', created_by: 'u-store', created_at: dAgo(37) + 'T12:00:00.000Z', lines: [{ id: 'mv-imp3-0', item_id: 'it3', qty: 4, rate: land3, remarks: null }] }
  moves.push(mv); ledger.push({ id: ledger.length + 1, move_id: mv.id, item_id: 'it3', store_id: 1, qty: 4, rate: land3, reversal: false, at: mv.created_at })
  imp.receipts.push({ id: 1, import_id: f3.id, move_id: mv.id, lines: [{ line_id: l3.id, qty: 4, rate: land3 }], received_by: 'u-store', received_at: mv.created_at })
  // 4: new PI waiting for payment
  mk('sp5', 'USD', 281, 'pi', 4, [['it4', 10, 210]], { ready_date: dAgo(-25) })
  void pur
  // ---- sales: order from the accepted quotation, part delivered + invoiced; one paid service invoice ----
  const sales = { orders: [], dcs: [], invoices: [], seq: { so: 0, dc: 0, si: 0 } }
  const q2 = quotes.find((q) => q.status === 'accepted')
  if (q2) {
    sales.seq.so = 1
    const so = { id: 'so1', so_no: 'SO-2026-0001', company_id: q2.company_id, contact_id: q2.contact_id, quotation_id: q2.id, so_date: dAgo(5), customer_po: 'ML/PO/2211', delivery_date: dAgo(-10), store_id: 1,
      site_address: 'Metro Logistics warehouse, Kot Lakhpat', tax_percent: q2.tax_percent, discount_percent: q2.discount_percent, status: 'partial', notes: 'From ' + q2.quote_no + ' Rev ' + q2.revision, created_by: 'u-sales1', created_at: dAgo(5) + 'T10:00:00.000Z',
      lines: q2.items.map((i, k) => ({ id: 100 + k, sort: k + 1, item_id: i.item_id, description: i.description, unit: i.unit, qty: i.qty, rate: i.rate, delivered_qty: k === 0 ? 6 : 0, invoiced_qty: k === 0 ? 6 : 0 })) }
    sales.orders.push(so)
    const mv = { id: 'mv-dc1', move_no: 'ISS-2026-0050', type: 'out', store_id: 1, to_store_id: null, move_date: dAgo(3), party: 'Metro Logistics', reference: 'DC-2026-0001 / SO-2026-0001', project: null,
      notes: 'Delivery against SO-2026-0001', status: 'posted', created_by: 'u-store', created_at: dAgo(3) + 'T12:00:00.000Z', lines: [{ id: 'mv-dc1-0', item_id: 'it0', qty: 6, rate: null, remarks: null }] }
    moves.push(mv); ledger.push({ id: ledger.length + 1, move_id: mv.id, item_id: 'it0', store_id: 1, qty: -6, rate: null, reversal: false, at: mv.created_at })
    sales.seq.dc = 1
    sales.dcs.push({ id: 'dc1', dc_no: 'DC-2026-0001', so_id: 'so1', store_id: 1, dc_date: dAgo(3), vehicle_no: 'LES-4471', driver: 'Aslam', received_by: 'Tariq Javed', move_id: mv.id, status: 'posted', notes: null,
      created_by: 'u-store', created_at: mv.created_at, lines: [{ id: 1, so_line_id: 100, qty: 6 }] })
    sales.seq.si = 1
    const sub = 6 * q2.items[0].rate, da = r2(sub * q2.discount_percent / 100), ta = r2((sub - da) * q2.tax_percent / 100)
    sales.invoices.push({ id: 'si1', inv_no: 'SI-2026-0001', so_id: 'so1', company_id: q2.company_id, inv_date: dAgo(2), due_date: dAgo(-28), tax_percent: q2.tax_percent, discount_percent: q2.discount_percent,
      subtotal: sub, discount_amount: da, tax_amount: ta, total: r2(sub - da + ta), status: 'unpaid', notes: null, created_by: 'u-acc', created_at: dAgo(2) + 'T15:00:00.000Z',
      lines: [{ id: 1, sort: 1, so_line_id: 100, item_id: 'it0', description: q2.items[0].description, unit: 'pcs', qty: 6, rate: q2.items[0].rate }] })
  }
  sales.seq.si += 1
  const t2 = 85000, tx2 = r2(t2 * 0.18)
  sales.invoices.push({ id: 'si2', inv_no: 'SI-2026-' + String(sales.seq.si).padStart(4, '0'), so_id: null, company_id: 'c0', inv_date: dAgo(9), due_date: dAgo(-21), tax_percent: 18, discount_percent: 0,
    subtotal: t2, discount_amount: 0, tax_amount: tx2, total: t2 + tx2, status: 'paid', notes: 'Display board maintenance visit', created_by: 'u-acc', created_at: dAgo(9) + 'T11:00:00.000Z',
    lines: [{ id: 2, sort: 1, so_line_id: null, item_id: null, description: 'Parking display boards: service and recalibration', unit: 'job', qty: 1, rate: t2 }] })
  cash.seq.rcv += 1
  const rn = 'RCV-2026-' + String(cash.seq.rcv).padStart(4, '0')
  cash.receipts.push({ id: 'rc-si2', receipt_no: rn, receipt_date: dAgo(7), account_id: 3, company_id: 'c0', quotation_id: null, invoice_id: 'si2', received_from: 'City Centre Mall', amount: t2 + tx2,
    mode: 'cheque', instrument_no: 'CHQ 118822', purpose: 'Invoice payment', status: 'posted', created_by: 'u-acc', created_at: dAgo(7) + 'T12:00:00.000Z' })
  post(3, dAgo(7), t2 + tx2, 'receipt', 'rc-si2', rn, 'City Centre Mall', 'Payment for SI-2026-0002')
  // service and project invoices through the year, so the demo profit and loss looks like a working company
  ;[[1, 'c4', 900000, 'BHS commissioning: milestone 3 (testing and handover)'], [3, 'c7', 650000, 'BHS annual maintenance: quarter 4'], [12, 'c0', 480000, 'Parking guidance system: sensors and display upgrade'],
    [40, 'c7', 720000, 'BHS annual maintenance: quarter 3 and spare parts fitting'], [70, 'c4', 560000, 'Conveyor belt replacement works'], [100, 'c0', 610000, 'Access control and CCTV installation'], [130, 'c7', 400000, 'BHS annual maintenance: quarter 2']]
    .forEach(([ago, cid, amt, desc], k) => {
      sales.seq.si += 1; const tx = r2(amt * 0.18)
      sales.invoices.push({ id: 'si-s' + k, inv_no: 'SI-2026-' + String(sales.seq.si).padStart(4, '0'), so_id: null, company_id: cid, inv_date: dAgo(ago), due_date: dAgo(ago - 30), tax_percent: 18, discount_percent: 0,
        subtotal: amt, discount_amount: 0, tax_amount: tx, total: amt + tx, status: 'unpaid', notes: null, created_by: 'u-acc', created_at: dAgo(ago) + 'T11:00:00.000Z',
        lines: [{ id: 100 + k, sort: 1, so_line_id: null, item_id: null, description: desc, unit: 'job', qty: 1, rate: amt }] })
    })
  // ---- projects ----
  const proj = { projects: [], bom: [], milestones: [], costs: [], diary: [], guarantees: [], seq: { b: 0, m: 0, c: 0, d: 0 } }
  const P1 = { id: 'pj1', code: 'AIIAP BHS', name: 'Lahore Airport BHS conveyor upgrade', company_id: 'c7', so_id: null, quotation_id: null, value: 18500000, start_date: dAgo(45), end_date: dAgo(-75), pm_id: 'u-pm',
    site_address: 'Allama Iqbal International Airport, Terminal 1', store_id: 4, retention_percent: 10, warranty_months: 12, handover_date: null, budget_material: 0, budget_labour: 1800000, budget_expense: 600000,
    status: 'active', notes: null, created_by: 'u-owner', created_at: dAgo(50) + 'T10:00:00.000Z' }
  const P2 = { id: 'pj2', code: 'CCM PGS', name: 'City Centre Mall parking guidance (3 floors)', company_id: 'c0', so_id: null, quotation_id: null, value: 1850000, start_date: dAgo(-10), end_date: dAgo(-60), pm_id: 'u-pm',
    site_address: 'City Centre Mall, Gulberg', store_id: 1, retention_percent: 5, warranty_months: 12, handover_date: null, budget_material: 950000, budget_labour: 220000, budget_expense: 80000,
    status: 'planning', notes: null, created_by: 'u-owner', created_at: dAgo(3) + 'T10:00:00.000Z' }
  proj.projects.push(P1, P2)
  ;[['it0', 'Geared motor 1.5 kW', 'pcs', 30, 62000], ['it1', 'Conveyor belt PVC 800mm', 'meter', 400, 4800], ['it2', 'Photo-eye sensor', 'pcs', 40, 12500], [null, 'Steel structure fabrication', 'job', 1, 1500000]]
    .forEach(([item_id, description, unit, qty, rate], k) => { proj.seq.b += 1; proj.bom.push({ id: proj.seq.b, project_id: 'pj1', sort: k + 1, item_id, description, unit, qty, rate }) })
  P1.budget_material = proj.bom.reduce((a, b) => a + b.qty * b.rate, 0)
  ;[['Mobilisation and site survey', 10, 1850000, 40, true], ['Structure and conveyor installation', 50, 9250000, 5, false], ['Controls, sensors and testing', 25, 4625000, -30, false], ['Commissioning and handover', 15, 2775000, -70, false]]
    .forEach(([name, weight, amount, due, done], k) => { proj.seq.m += 1; proj.milestones.push({ id: proj.seq.m, project_id: 'pj1', sort: k + 1, name, weight, amount, due_date: dAgo(due), done_at: done ? dAgo(38) + 'T12:00:00.000Z' : null, done_by: done ? 'u-pm' : null, invoice_id: null }) })
  ;[['Survey and drawings', 10, 185000, -12], ['Sensors and boards installation', 60, 1110000, -40], ['Software and handover', 30, 555000, -60]]
    .forEach(([name, weight, amount, due], k) => { proj.seq.m += 1; proj.milestones.push({ id: proj.seq.m, project_id: 'pj2', sort: k + 1, name, weight, amount, due_date: dAgo(due), done_at: null, done_by: null, invoice_id: null }) })
  ;[[30, 'labour', 'Fitters and helpers, structure work (6 x 8h x 4 days)', 192, 450], [20, 'labour', 'Electricians, cable laying (3 x 8h x 3 days)', 72, 600], [12, 'subcontract', 'Crane hire for motor lifting', null, null, 65000], [6, 'transport', 'Site transport and loading', null, null, 18000]]
    .forEach(([ago, kind, description, hours, rate, amount]) => { proj.seq.c += 1; proj.costs.push({ id: proj.seq.c, project_id: 'pj1', cost_date: dAgo(ago), kind, description, employee_id: null, hours, rate, amount: amount || hours * rate, status: 'posted', created_by: 'u-pm', created_at: dAgo(ago) + 'T17:00:00.000Z' }) })
  ;[[6, 'Clear', 14, 'Motors for line 3 issued from store, alignment started', null], [3, 'Hot', 12, 'Belt joints vulcanised on line 3, 60 m done', 'Need 2 more photo-eye sensors'], [1, 'Clear', 10, 'Testing of line 3 at low speed', null]]
    .forEach(([ago, weather, manpower, work_done, issues]) => { proj.seq.d += 1; proj.diary.push({ id: proj.seq.d, project_id: 'pj1', entry_date: dAgo(ago), weather, manpower, work_done, issues, photo_path: null, created_by: 'u-pm', created_at: dAgo(ago) + 'T18:00:00.000Z' }) })
  proj.guarantees.push({ id: 'g1', project_id: 'pj1', tender_ref: null, kind: 'performance', party: 'Airport Authority', bank: 'Meezan Bank', instrument_no: 'PG/MZN/2026/44', amount: 1850000, issue_date: dAgo(45), expiry_date: dAgo(-20), status: 'active', notes: '10% of contract value', created_at: dAgo(45) + 'T10:00:00.000Z' })
  proj.guarantees.push({ id: 'g2', project_id: null, tender_ref: 'NAA BHS AMC tender', kind: 'bid_security', party: 'Northern Airport Authority', bank: 'HBL', instrument_no: 'CDR 77812', amount: 275000, issue_date: dAgo(10), expiry_date: dAgo(-80), status: 'active', notes: null, created_at: dAgo(10) + 'T10:00:00.000Z' })
  // ---- tenders, assets, documents ----
  const at = (n, h = 12) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, 0, 0, 0); return d.toISOString() }
  const cl = (n) => TENDER_DEFAULTS.checklist.map((item, k) => ({ item, done: k < n }))
  const tend = { tenders: [
    { id: 't1', tender_no: 'TND-2026-001', title: 'BHS preventive maintenance (AMC) 12 months', organization: 'Northern Airport Authority', company_id: 'c7', source: 'ppra', ref_no: 'NAA/ENG/2026/118', category: 'Baggage Handling System', publish_date: dAgo(18), deadline: at(3, 11), opening_at: at(3, 11.5), est_value: 6000000, doc_fee: 15000, bid_security_amount: 275000, bid_security_form: 'CDR', bid_amount: null, status: 'preparing', checklist: cl(6), competitors: [], owner_id: 'u-tender', notes: null, created_by: 'u-tender', created_at: dAgo(17) + 'T10:00:00.000Z' },
    { id: 't2', tender_no: 'TND-2026-002', title: 'Electric fence for boundary wall (2.4 km)', organization: 'DHA Lahore', company_id: null, source: 'newspaper', ref_no: 'Daily Jang 02 Nov', category: 'Electric Fence', publish_date: dAgo(11), deadline: at(9, 12), opening_at: null, est_value: 3500000, doc_fee: 2000, bid_security_amount: 70000, bid_security_form: 'Pay order', bid_amount: null, status: 'identified', checklist: cl(0), competitors: [], owner_id: 'u-tender', notes: null, created_by: 'u-tender', created_at: dAgo(10) + 'T10:00:00.000Z' },
    { id: 't3', tender_no: 'TND-2026-003', title: 'Boom barriers and RFID for 6 gates', organization: 'Punjab Safe Cities Authority', company_id: null, source: 'portal', ref_no: 'EPADS 22871', category: 'Boom Barrier / Access Control', publish_date: dAgo(40), deadline: at(-12, 11), opening_at: at(-12, 11.5), est_value: 4200000, doc_fee: 0, bid_security_amount: 84000, bid_security_form: 'Bank guarantee', bid_amount: 3980000, submitted_at: at(-12, 10), status: 'submitted', checklist: cl(10), competitors: [], owner_id: 'u-tender', notes: null, created_by: 'u-tender', created_at: dAgo(39) + 'T10:00:00.000Z' },
    { id: 't4', tender_no: 'TND-2026-004', title: 'Parking guidance system, civic centre', organization: 'LDA', company_id: null, source: 'ppra', ref_no: 'LDA/2026/77', category: 'Parking Guidance System', publish_date: dAgo(80), deadline: at(-50, 11), est_value: 2500000, doc_fee: 3000, bid_security_amount: 50000, bid_security_form: 'CDR', bid_amount: 2450000, submitted_at: at(-50, 9), status: 'lost', result_date: dAgo(30), winner: 'Smart Parking Pvt Ltd', winning_amount: 2190000, our_rank: 3,
      competitors: [{ name: 'Smart Parking Pvt Ltd', amount: 2190000 }, { name: 'TechnoGate', amount: 2310000 }, { name: 'ASG Systems', amount: 2450000 }], checklist: cl(10), owner_id: 'u-tender', notes: null, created_by: 'u-tender', created_at: dAgo(79) + 'T10:00:00.000Z' },
    { id: 't5', tender_no: 'TND-2026-005', title: 'Boom barrier for society main gate', organization: 'Model Heights Society', company_id: 'c6', source: 'direct', ref_no: null, category: 'Boom Barrier / Access Control', publish_date: dAgo(60), deadline: at(-40, 12), est_value: 300000, bid_security_amount: null, bid_amount: 280000, submitted_at: at(-41, 12), status: 'won', result_date: dAgo(35), winner: 'ASG Systems', winning_amount: 280000, our_rank: 1, competitors: [], checklist: cl(10), owner_id: 'u-sales1', notes: null, created_by: 'u-sales1', created_at: dAgo(59) + 'T10:00:00.000Z' },
  ], seq: 5 }
  const asset = (n, name, category, extra) => ({ id: 'as' + n, asset_code: 'AST-' + String(n).padStart(4, '0'), name, category, make_model: null, serial_no: null, purchase_date: null, cost: null, supplier: null, holder_employee_id: null, holder_site_id: null,
    location: 'Head Office', status: 'in_store', condition: 'Good', reg_no: null, insurance_expiry: null, token_tax_expiry: null, fitness_expiry: null, warranty_expiry: null, notes: null, created_at: dAgo(200 - n) + 'T10:00:00.000Z', ...extra })
  const assets = { list: [
    asset(1, 'Toyota Hilux (site pickup)', 'vehicle', { make_model: 'Hilux Revo 2.8 2022', reg_no: 'LEA-4512', purchase_date: '2022-08-10', cost: 9800000, status: 'in_use', holder_employee_id: 'em5', location: 'AIIAP site', insurance_expiry: dAgo(-10), token_tax_expiry: dAgo(-160), fitness_expiry: dAgo(-90) }),
    asset(2, 'Honda CD70 (service bike)', 'vehicle', { make_model: 'CD70 2024', reg_no: 'LEX-22-7781', purchase_date: '2024-02-01', cost: 165000, status: 'in_use', holder_employee_id: 'em10', insurance_expiry: dAgo(-200), token_tax_expiry: dAgo(4) }),
    asset(3, 'Dell Latitude 5440 laptop', 'laptop', { make_model: 'Latitude 5440 i5', serial_no: 'DL5440-88123', purchase_date: '2025-06-01', cost: 235000, status: 'in_use', holder_employee_id: 'em3', warranty_expiry: dAgo(-200) }),
    asset(4, 'Welding machine 400A', 'machine', { make_model: 'Lincoln 400A', purchase_date: '2023-01-15', cost: 145000, status: 'in_use', holder_site_id: 2, location: 'AIIAP site' }),
    asset(5, 'Belt vulcanizing press', 'machine', { make_model: 'Almex 800mm', purchase_date: '2021-09-20', cost: 1250000, status: 'repair', condition: 'Heater element faulty', location: 'Workshop' }),
    asset(6, 'Hilti drill set', 'tool', { make_model: 'TE 30', purchase_date: '2024-11-11', cost: 98000, status: 'in_store', location: 'Store 1' }),
  ], log: [], seq: 6 }
  assets.log.push({ id: 1, asset_id: 'as5', action: 'maintenance', note: 'Sent to workshop, heater element to replace', cost: 18000, by_user: 'u-store', at: dAgo(4) + 'T15:00:00.000Z' })
  assets.log.push({ id: 2, asset_id: 'as1', action: 'assign', employee_id: 'em5', note: 'Rashid Mehmood · for AIIAP site', by_user: 'u-store', at: dAgo(45) + 'T09:00:00.000Z' })
  const doc = (n, title, category, module, extra) => ({ id: 'dc' + n, title, category, module, party: null, ref_no: null, issue_date: null, expiry_date: null, remind_days: 30, confidential: false, file_path: null, file_name: null, notes: null, status: 'active', uploaded_by: 'u-owner', created_at: dAgo(60 - n) + 'T10:00:00.000Z', ...extra })
  const docs = { list: [
    doc(1, 'PEC registration certificate (C-4)', 'license', 'any', { ref_no: 'PEC-C4-77123', issue_date: '2025-12-15', expiry_date: dAgo(-20), file_name: 'PEC-certificate.pdf' }),
    doc(2, 'NTN and sales tax registration', 'tax', 'accounts', { ref_no: 'NTN 4471123-5', file_name: 'NTN-STRN.pdf' }),
    doc(3, 'AIIAP BHS contract (signed)', 'contract', 'projects', { party: 'Airport Authority', issue_date: dAgo(50), expiry_date: dAgo(-320), file_name: 'AIIAP-contract.pdf' }),
    doc(4, 'SEW-Eurodrive dealership agreement', 'agreement', 'purchase', { party: 'SEW-Eurodrive Pakistan', expiry_date: dAgo(-25), remind_days: 45, file_name: 'SEW-agreement.pdf' }),
    doc(5, 'Partnership deed', 'contract', 'any', { confidential: true, file_name: 'deed.pdf' }),
    doc(6, 'Vehicle insurance, LEA-4512', 'insurance', 'assets', { party: 'EFU General', expiry_date: dAgo(-10), remind_days: 15, file_name: 'insurance-LEA4512.pdf' }),
  ], files: {} }
  const gl = { extra: [], manual: [], seq: 0 }
  // ---- employee documents ----
  const empDocs = [
    { id: 'ed1', employee_id: 'em5', doc_type: 'CNIC (ID card) copy', title: null, doc_no: '35202-1112223-5', issue_date: '2017-03-10', expiry_date: dAgo(-22), file_path: null, file_name: 'cnic-rashid.pdf', notes: null, verified: true, verified_by: 'u-hr', status: 'active', uploaded_by: 'u-hr', created_at: dAgo(90) + 'T10:00:00.000Z' },
    { id: 'ed2', employee_id: 'em5', doc_type: 'Police verification / character certificate', title: null, doc_no: 'PV-LHR-7781', issue_date: '2025-02-01', expiry_date: dAgo(5), file_path: null, file_name: 'police-rashid.pdf', notes: 'Renewal applied', verified: true, verified_by: 'u-hr', status: 'active', uploaded_by: 'u-hr', created_at: dAgo(90) + 'T10:00:00.000Z' },
    { id: 'ed3', employee_id: 'em3', doc_type: 'CNIC (ID card) copy', title: null, doc_no: '35201-9876543-2', issue_date: '2020-01-01', expiry_date: '2030-01-01', file_path: null, file_name: 'cnic-hina.pdf', notes: null, verified: false, status: 'active', uploaded_by: 'u-hr', created_at: dAgo(30) + 'T10:00:00.000Z' },
  ]
  return { v: 6, imp, sales, gl, proj, tend, assets, docs, empDocs, textile: { jobs: [], batches: [], qc: [], seq: 1 } }
}

// ---------------------------------------------------------------- functions
export function erpDemo(ctx) {
  const db = () => ctx.db
  const E = () => ctx.db.erp
  const today = () => iso(new Date())
  const need = (cond, msg) => { if (!cond) throw new Error(msg) }
  const who = (id) => ctx.users().find((u) => u.id === id) || null
  const sup = (id) => db().pur.suppliers.find((s) => s.id === id) || null
  const item = (id) => db().items.find((i) => i.id === id) || null
  const S = () => ({ ...IMPORT_DEFAULTS, ...(db().settings.import || {}) })
  const canImp = () => ctx.lvl('import') >= 1 || ctx.lvl('accounts') >= 1 || ctx.lvl('purchase') >= 1
  const I = () => E().imp
  const ilog = (import_id, action, note) => I().log.push({ id: I().log.length + 1, import_id, action, note: note || null, by_user: ctx.current()?.id, at: new Date().toISOString() })
  const landed = (iid) => {
    const f = I().files.find((x) => x.id === iid)
    const ls = I().lines.filter((l) => l.import_id === iid).sort((a, b) => a.sort - b.sort)
    const v = ls.map((l) => ({ l, val: r2(l.qty * l.fc_rate * f.fx_rate) }))
    const tot = v.reduce((a, x) => a + x.val, 0)
    const c = I().costs.filter((x) => x.import_id === iid && x.status !== 'cancelled' && !x.claimable && x.head !== 'supplier_payment').reduce((a, x) => a + x.amount, 0)
    return v.map(({ l, val }) => {
      const share = r2(tot > 0 ? (c * val) / tot : c / Math.max(ls.length, 1))
      return { line_id: l.id, item_id: l.item_id, item: item(l.item_id)?.name, qty: l.qty, fc_rate: l.fc_rate, value_pkr: val, cost_share: share, landed_total: r2(val + share), landed_rate: r2((val + share) / l.qty) }
    })
  }
  const alerts = () => {
    if (!canImp()) return []
    const s = S(), t = today(), out = []
    I().files.forEach((f) => {
      if (f.status === 'pi' && f.pi_date) out.push({ kind: 'pi_payment', import_id: f.id, imp_no: f.imp_no, title: 'PI received, payment / LC pending', due: f.pi_date, days: diffDays(t, f.pi_date) })
      if (f.pay_mode === 'lc' && f.lc_expiry && ['payment', 'shipped'].includes(f.status) && diffDays(f.lc_expiry, t) <= Number(s.lc_alert_days))
        out.push({ kind: 'lc_expiry', import_id: f.id, imp_no: f.imp_no, title: `LC ${f.lc_no || ''} expires`, due: f.lc_expiry, days: diffDays(f.lc_expiry, t) })
      if (['pi', 'payment'].includes(f.status) && f.ready_date && f.ready_date < t) out.push({ kind: 'ready_date', import_id: f.id, imp_no: f.imp_no, title: 'Supplier ready date passed, follow up', due: f.ready_date, days: diffDays(t, f.ready_date) })
      if (f.status === 'shipped' && f.eta && diffDays(f.eta, t) <= Number(s.eta_alert_days)) out.push({ kind: 'eta', import_id: f.id, imp_no: f.imp_no, title: 'Shipment arriving, send documents to the agent', due: f.eta, days: diffDays(f.eta, t) })
      if (f.status === 'arrived') { const due = iso(new Date(new Date(f.arrival_date + 'T00:00:00Z').getTime() + (f.free_days || 0) * 86400000)); out.push({ kind: 'free_days', import_id: f.id, imp_no: f.imp_no, title: 'Port free days left (avoid demurrage)', due, days: diffDays(due, t) }) }
      const duty = I().costs.filter((c) => c.import_id === f.id && c.status === 'unpaid' && DUTY_HEADS.includes(c.head))
      if (duty.length && !['cancelled', 'closed'].includes(f.status)) { const due = duty.map((c) => c.cost_date).sort()[0]; out.push({ kind: 'duty_due', import_id: f.id, imp_no: f.imp_no, title: 'Duty / taxes unpaid: Rs ' + nf(duty.reduce((a, c) => a + c.amount, 0)), due, days: diffDays(t, due) }) }
    })
    return out
  }
  const decorate = (f) => {
    const ls = I().lines.filter((l) => l.import_id === f.id)
    const cs = I().costs.filter((c) => c.import_id === f.id && c.status !== 'cancelled')
    return { ...f, supplier: sup(f.supplier_id), agent: I().agents.find((a) => a.id === f.agent_id) || null, store: db().stores?.find?.((s) => s.id === f.store_id) || null,
      fc_total: r2(ls.reduce((a, l) => a + l.qty * l.fc_rate, 0)), cost_total: r2(cs.reduce((a, c) => a + c.amount, 0)), unpaid: r2(cs.filter((c) => c.status === 'unpaid').reduce((a, c) => a + c.amount, 0)),
      lines_count: ls.length, author: who(f.created_by) }
  }
  const payCost = (c, acc, d, instr) => {
    need(ctx.lvl('accounts') >= 2, 'Only the cashier / accounts can pay import costs.')
    need(c && c.status === 'unpaid', 'Cost not found or already paid.')
    const f = I().files.find((x) => x.id === c.import_id)
    need(f.status !== 'cancelled', 'This import file is cancelled.')
    const pty = c.paid_to || (c.head === 'supplier_payment' ? sup(f.supplier_id)?.name : DUTY_HEADS.includes(c.head) ? 'Pakistan Customs' : c.head === 'agent_fee' ? I().agents.find((a) => a.id === f.agent_id)?.name : null) || 'Import cost'
    const dd = d || today()
    ctx.cashPost(Number(acc), dd, -c.amount, 'import_cost', c.id, f.imp_no, pty, impHead(c.head) + (c.ref_no ? ' · ' + c.ref_no : '') + (instr ? ' · ' + instr : ''))
    Object.assign(c, { status: 'paid', account_id: Number(acc), cost_date: dd, paid_by: ctx.current()?.id, paid_at: new Date().toISOString(), paid_to: pty })
    ilog(f.id, 'paid', impHead(c.head) + ' Rs ' + nf(c.amount))
  }

  // ---- sales helpers ----
  const SL = () => E().sales
  const comp = (id) => db().companies.find((c) => c.id === id) || null
  const canSell = () => ctx.lvl('sales') >= 2 || ctx.lvl('crm') >= 2
  const canSeeSales = () => ctx.lvl('sales') >= 1 || ctx.lvl('crm') >= 3 || ctx.lvl('accounts') >= 1 || ctx.lvl('store') >= 1
  const canSeeInv = () => ctx.lvl('sales') >= 1 || ctx.lvl('crm') >= 3 || ctx.lvl('accounts') >= 1
  const totals = (lines, disc, tax) => { const sub = r2(lines.reduce((a, l) => a + r2(l.qty * l.rate), 0)), da = r2(sub * disc / 100), ta = r2((sub - da) * tax / 100); return { subtotal: sub, discount_amount: da, tax_amount: ta, total: r2(sub - da + ta) } }
  const soRefresh = (o) => {
    if (['cancelled', 'closed'].includes(o.status)) return
    const il = o.lines.filter((l) => l.item_id)
    o.status = il.length && il.every((l) => l.delivered_qty >= l.qty) ? 'delivered' : o.lines.some((l) => l.delivered_qty > 0 || l.invoiced_qty > 0) ? 'partial' : 'open'
  }
  const invPaid = (iid) => r2(db().cash.receipts.filter((r) => r.invoice_id === iid && r.status === 'posted').reduce((a, r) => a + r.amount, 0))
  const invState = (i) => (i.status === 'cancelled' ? 'cancelled' : invPaid(i.id) >= i.total ? 'paid' : invPaid(i.id) > 0 ? 'partial' : 'unpaid')
  const SS = () => ({ tax_percent: 18, due_days: 30, invoice_terms: '', ...(db().settings.sales || {}) })
  const soDec = (o) => ({ ...o, ...totals(o.lines, o.discount_percent, o.tax_percent), company: comp(o.company_id), contact: db().contacts.find((c) => c.id === o.contact_id) || null,
    quotation: db().quotes.find((q) => q.id === o.quotation_id) ? { id: o.quotation_id, quote_no: db().quotes.find((q) => q.id === o.quotation_id).quote_no, revision: db().quotes.find((q) => q.id === o.quotation_id).revision } : null,
    author: who(o.created_by), lines: o.lines.map((l) => ({ ...l, item: item(l.item_id) })) })
  const invDec = (i) => ({ ...i, status: invState(i), paid: invPaid(i.id), balance: i.status === 'cancelled' ? 0 : r2(i.total - invPaid(i.id)), company: comp(i.company_id),
    so: SL().orders.find((o) => o.id === i.so_id) ? { id: i.so_id, so_no: SL().orders.find((o) => o.id === i.so_id).so_no, customer_po: SL().orders.find((o) => o.id === i.so_id).customer_po } : null, author: who(i.created_by) })

  // ---- general ledger (derived from the documents, same rules as 16_accounts.sql) ----
  const GL = () => E().gl
  const glAccounts = () => {
    const cash = db().cash.accounts.map((a) => ({ id: 1000 + a.id, code: '11' + String(a.id).padStart(2, '0'), name: a.name, type: 'asset', grp: 'Cash and bank', sys_key: 'cash:' + a.id, cash_account_id: a.id, active: true }))
    return [...GL_CHART.map((a) => ({ ...a, ...(GL().patch?.[a.id] || {}) })), ...cash, ...GL().extra].sort((a, b) => a.code.localeCompare(b.code))
  }
  const accId = (k) => glAccounts().find((a) => a.sys_key === k)?.id
  const avgCost = (iid) => {
    const r = db().ledger.filter((l) => l.item_id === iid && l.qty > 0 && !l.reversal && l.rate)
    const q = r.reduce((a, l) => a + l.qty, 0)
    return q ? r2(r.reduce((a, l) => a + l.qty * l.rate, 0) / q) : Number(item(iid)?.purchase_rate || 0)
  }
  const journal = () => {
    const J = [], L = (acc, dr, cr, party, memo) => ({ account_id: typeof acc === 'number' ? acc : accId(acc) || accId('suspense'), dr: r2(dr || 0), cr: r2(cr || 0), party: party || null, memo: memo || null })
    const add = (d, src, sid, narr, lines, at) => {
      const ls = lines.map((l) => (l.dr < 0 || l.cr < 0 ? { ...l, dr: Math.max(l.dr, 0) + Math.max(-l.cr, 0), cr: Math.max(l.cr, 0) + Math.max(-l.dr, 0) } : l)).filter((l) => l.dr || l.cr)
      if (ls.length) J.push({ id: src + ':' + sid, jv_date: d, kind: 'auto', source: src, source_id: sid, narration: narr, status: 'posted', at: at || d, lines: ls })
    }
    const rev = (src, sid, d, why) => { const o = J.find((j) => j.id === src + ':' + sid); if (o) J.push({ ...o, id: src + '_rev:' + sid, jv_date: d, source: src + '_rev', narration: 'Reversal: ' + why, at: d + 'T23', lines: o.lines.map((l) => ({ ...l, dr: l.cr, cr: l.dr })) }) }
    const cashContra = {}
    db().cash.book.forEach((cb) => {
      const cash = 'cash:' + cb.account_id, amt = Math.abs(cb.amount), inn = cb.amount > 0
      if (cb.source_type === 'salary') {
        const adv = Number(db().hr.slips.find((x) => x.id === cb.source_id)?.advance_deduction || 0)
        return add(cb.txn_date, 'cash_book', cb.id, (cb.description || 'Salary') + (cb.party ? ' · ' + cb.party : ''), [L('salaries', amt + adv, 0, cb.party), L('staff_adv', 0, adv, cb.party, 'Advance recovered'), L(cash, 0, amt, cb.party)], cb.created_at)
      }
      let contra
      if (cb.source_type === 'reversal') contra = cashContra[cb.source_id] || 'suspense'
      else if (cb.source_type === 'import_cost') { const c = I().costs.find((x) => x.id === cb.source_id); contra = c?.claimable && c.head === 'sales_tax' ? 'input_tax' : c?.claimable && c.head === 'income_tax' ? 'wht_adv' : 'git' }
      else contra = { opening: 'opening', receipt: 'ar', expense: 'expenses', transfer: 'cash_clear', supplier_payment: 'ap', advance: 'staff_adv' }[cb.source_type] || 'suspense'
      if (cb.source_type !== 'reversal' && cb.source_id && !cashContra[cb.source_id]) cashContra[cb.source_id] = contra
      add(cb.txn_date, 'cash_book', cb.id, (cb.description || cb.source_type) + (cb.doc_no ? ' · ' + cb.doc_no : ''), [L(cash, inn ? amt : 0, inn ? 0 : amt, cb.party), L(contra, inn ? 0 : amt, inn ? amt : 0, cb.party)], cb.created_at)
    })
    SL().invoices.forEach((i) => {
      const pty = comp(i.company_id)?.name
      add(i.inv_date, 'sales_invoice', i.id, `Invoice ${i.inv_no} · ${pty}`, [L('ar', i.total, 0, pty), L('sales', 0, i.subtotal - i.discount_amount, pty), L('output_tax', 0, i.tax_amount, pty)], i.created_at)
      if (i.status === 'cancelled') rev('sales_invoice', i.id, i.inv_date, `Invoice ${i.inv_no} cancelled`)
    })
    db().pur.bills.forEach((b) => {
      if (!['approved', 'partial', 'paid', 'cancelled'].includes(b.status) || !b.approved_at) return
      const pty = sup(b.supplier_id)?.name
      add((b.approved_at || b.bill_date).slice(0, 10), 'supplier_bill', b.id, `Supplier bill ${b.bill_no} · ${pty}`, [L(b.po_id ? 'grni' : 'purchase_exp', b.subtotal, 0, pty), L('input_tax', b.tax_amount, 0, pty), L('ap', 0, b.total, pty)], b.approved_at)
      if (b.status === 'cancelled') rev('supplier_bill', b.id, b.bill_date, `Bill ${b.bill_no} cancelled`)
    })
    db().moves.forEach((m) => {
      if (m.type === 'transfer') return
      let v, lines
      if (m.type === 'adjust') { v = m.lines.reduce((a, l) => a + l.qty * (l.rate || avgCost(l.item_id)), 0); lines = [L('inventory', v, 0), L('stock_adj', 0, v)]; add(m.move_date, 'stock_move', m.id, 'Stock adjustment ' + m.move_no, lines, m.created_at) }
      else if (m.type === 'in') {
        v = m.lines.reduce((a, l) => a + l.qty * (l.rate || avgCost(l.item_id)), 0)
        const cr = db().pur.receipts.some((r) => r.move_id === m.id) ? ['grni', 'Goods received against PO'] : I().receipts.some((r) => r.move_id === m.id) ? ['git', 'Import received at landed cost'] : ['opening', 'Stock received without PO']
        add(m.move_date, 'stock_move', m.id, `${cr[1]} · ${m.move_no}${m.party ? ' · ' + m.party : ''}`, [L('inventory', v, 0, m.party), L(cr[0], 0, v, m.party)], m.created_at)
      } else {
        v = m.lines.reduce((a, l) => a + l.qty * avgCost(l.item_id), 0)
        const dc = SL().dcs.some((d) => d.move_id === m.id)
        add(m.move_date, 'stock_move', m.id, `${dc ? 'Cost of goods delivered' : 'Material issued' + (m.project ? ' · project ' + m.project : '')} · ${m.move_no}${m.party ? ' · ' + m.party : ''}`, [L(dc ? 'cogs' : 'material_used', v, 0, m.party, m.project), L('inventory', 0, v, m.party)], m.created_at)
      }
      if (m.status === 'cancelled') rev('stock_move', m.id, (m.cancelled_at || m.created_at).slice(0, 10), `Movement ${m.move_no} cancelled`)
    })
    const cm = db().cm
    if (cm) {
      cm.cash.filter((c) => ['posted', 'cancelled'].includes(c.status)).forEach((c) => {
        const dr = { in: 'cm_box', out: 'cm_expenses', handover: 'cm_float', staff_expense: 'cm_expenses', staff_return: 'cm_box', collection: 'cm_float' }[c.kind]
        const cr = { in: c.payment_id ? 'service_income' : 'other_income', out: 'cm_box', handover: 'cm_box', staff_expense: 'cm_float', staff_return: 'cm_float', collection: 'service_income' }[c.kind]
        if (!dr) return
        add(c.entry_date, 'cm_cash', c.id, `Client cash ${c.entry_no} · ${c.description}`, [L(dr, c.amount, 0, c.party, c.head), L(cr, 0, c.amount, c.party)], c.created_at)
        if (c.status === 'cancelled') rev('cm_cash', c.id, c.entry_date, `Client cash ${c.entry_no} cancelled`)
      })
      cm.payments.filter((p) => p.mode === 'online').forEach((p) => {
        add(p.pay_date, 'cm_payment', p.id, `Client payment online ${p.receipt_no}${p.channel ? ' · ' + p.channel : ''}`, [L('cm_online', p.amount, 0, null, p.reference), L('service_income', 0, p.amount)], p.created_at)
        if (p.status === 'cancelled') rev('cm_payment', p.id, p.pay_date, `Client payment ${p.receipt_no} cancelled`)
      })
    }
    GL().manual.forEach((j) => J.push(j))
    J.sort((a, b) => a.jv_date.localeCompare(b.jv_date) || String(a.at).localeCompare(String(b.at)))
    let n = 0
    J.forEach((j) => { if (!j.jv_no) { n += 1; j.jv_no = 'AJ-' + j.jv_date.slice(0, 4) + '-' + String(n).padStart(6, '0') } })
    return J
  }
  const canGL = () => ctx.lvl('accounts') >= 1 || ctx.lvl('reports') >= 1
  const balances = (from, to) => {
    const J = journal(), m = {}
    glAccounts().forEach((a) => (m[a.id] = { account_id: a.id, code: a.code, name: a.name, type: a.type, grp: a.grp, sys_key: a.sys_key, opening: 0, debit: 0, credit: 0, closing: 0 }))
    J.forEach((j) => j.lines.forEach((l) => {
      const x = m[l.account_id]; if (!x) return
      if (j.jv_date < from) x.opening += l.dr - l.cr
      else if (j.jv_date <= to) { x.debit += l.dr; x.credit += l.cr }
      if (j.jv_date <= to) x.closing += l.dr - l.cr
    }))
    return Object.values(m).map((x) => ({ ...x, opening: r2(x.opening), debit: r2(x.debit), credit: r2(x.credit), closing: r2(x.closing) })).sort((a, b) => a.code.localeCompare(b.code))
  }

  // ---- projects helpers ----
  const PJ = () => E().proj
  const pjMatch = (pr, t) => [pr.code, pr.name].map((x) => x.trim().toLowerCase()).includes(String(t || '').trim().toLowerCase())
  const canSeePj = (pr) => ctx.lvl('projects') >= 3 || ctx.lvl('accounts') >= 1 || ctx.lvl('reports') >= 1 || (ctx.lvl('projects') >= 1 && (pr.pm_id === ctx.current()?.id || !pr.pm_id))
  const canEditPj = (pr) => ctx.lvl('projects') >= 3 || (ctx.lvl('projects') >= 2 && pr.pm_id === ctx.current()?.id)
  const pjSummary = (pr) => {
    const mv = db().moves.filter((m) => m.status === 'posted' && pjMatch(pr, m.project))
    const mat = mv.filter((m) => m.type === 'out').reduce((a, m) => a + m.lines.reduce((x, l) => x + l.qty * avgCost(l.item_id), 0), 0)
    const ret = mv.filter((m) => m.type === 'in').reduce((a, m) => a + m.lines.reduce((x, l) => x + l.qty * (l.rate || avgCost(l.item_id)), 0), 0)
    const ec = db().cash.claims.filter((c) => c.status === 'paid' && pjMatch(pr, c.project)).reduce((a, c) => a + c.amount, 0)
    const bills = db().pur.bills.filter((b) => b.project_id === pr.id && ['approved', 'partial', 'paid'].includes(b.status)).reduce((a, b) => a + b.subtotal, 0)
    const C = PJ().costs.filter((c) => c.project_id === pr.id && c.status === 'posted'), lab = C.filter((c) => c.kind === 'labour').reduce((a, c) => a + c.amount, 0), oth = C.filter((c) => c.kind !== 'labour').reduce((a, c) => a + c.amount, 0)
    const inv = SL().invoices.filter((i) => i.status !== 'cancelled' && (i.project_id === pr.id || (pr.so_id && i.so_id === pr.so_id)))
    const invd = inv.reduce((a, i) => a + i.subtotal - i.discount_amount, 0), rec = inv.reduce((a, i) => a + invPaid(i.id), 0)
    const M = PJ().milestones.filter((m) => m.project_id === pr.id), ws = M.reduce((a, m) => a + Number(m.weight), 0), wd = M.filter((m) => m.done_at).reduce((a, m) => a + Number(m.weight), 0)
    const cost = mat - ret + ec + bills + lab + oth
    const we = pr.handover_date ? (() => { const d = new Date(pr.handover_date + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + Number(pr.warranty_months || 0)); return iso(d) })() : null
    return { value: pr.value, invoiced: r2(invd), received: r2(rec), retention: r2(invd * pr.retention_percent / 100), material: r2(mat - ret), material_issued: r2(mat), material_returned: r2(ret), expenses: r2(ec + bills), expense_claims: ec, supplier_bills: bills,
      labour: lab, other: oth, cost: r2(cost), profit_now: r2(invd - cost), profit_expected: r2(pr.value - cost), budget: pr.budget_material + pr.budget_labour + pr.budget_expense, progress: ws ? Math.round((1000 * wd) / ws) / 10 : 0, warranty_end: we }
  }

  return {
    // ================= MESSAGES, NOTIFY SETTINGS, EMPLOYEE DOCUMENTS =================
    userNames() { return ctx.delay(ctx.users().filter((u) => u.active !== false && !u.pending).map((u) => ({ id: u.id, full_name: u.full_name, is_master: !!u.is_master }))) },
    async sendMessage(to, title, msg, link) {
      need((title || '').trim(), 'Write a subject.')
      const me = ctx.current(), U = ctx.users()
      need(me.is_master || to.every((id) => U.find((u) => u.id === id)?.is_master), 'You can send messages only to the Master Admins.')
      const list = to.filter((id) => id !== me.id); need(list.length, 'Choose at least one person.')
      list.forEach((id) => ctx.notify(id, { type: 'message', title: title.trim(), body: 'From ' + me.full_name + (msg?.trim() ? ': ' + msg.trim() : ''), link: link || null, sender: me.id }))
      ctx.save(); return list.length
    },
    notifySettings() { return ctx.delay({ masters: true, people: true, modules: {}, ...(db().settings.notify || {}) }) },
    async saveNotifySettings(v) { need(ctx.current()?.is_master, 'Only a Master Admin can change notification settings.'); db().settings.notify = { ...v }; ctx.save() },
    employeeDocs(eid) {
      const mine = db().hr.employees.find((e) => e.id === eid)?.profile_id === ctx.current()?.id
      if (!(ctx.lvl('hr') >= 1 || mine)) return ctx.delay([])
      return ctx.delay(E().empDocs.filter((d) => d.employee_id === eid).map((d) => ({ ...d, uploader: who(d.uploaded_by), verifier: who(d.verified_by) })))
    },
    async saveEmployeeDoc(p) {
      const mine = db().hr.employees.find((e) => e.id === p.employee_id)?.profile_id === ctx.current()?.id
      need(ctx.lvl('hr') >= 2 || mine, 'Only HR (or the employee himself) can add documents.')
      need((p.doc_type || '').trim(), 'Choose the document type.'); need(!(p.doc_type === 'Other' && !(p.title || '').trim()), 'Write the name of the document.')
      const row = { doc_no: p.doc_no || null, title: (p.title || '').trim() || null, issue_date: p.issue_date || null, expiry_date: p.expiry_date || null, notes: p.notes || null, ...(p.file_path ? { file_path: p.file_path, file_name: p.file_name } : {}) }
      if (p.id) {
        const d = E().empDocs.find((x) => x.id === p.id); need(d, 'Document not found.'); need(!(d.verified && ctx.lvl('hr') < 2), 'A verified document can be changed only by HR.')
        if (p.file_path && p.file_path !== d.file_path) row.verified = false
        Object.assign(d, row, p.status ? { status: p.status } : {})
      } else E().empDocs.push({ id: 'ed' + Date.now(), employee_id: p.employee_id, doc_type: p.doc_type.trim(), verified: false, verified_by: null, status: 'active', uploaded_by: ctx.current().id, created_at: new Date().toISOString(), file_path: null, file_name: null, ...row })
      ctx.save()
    },
    async verifyEmployeeDoc(id, ok) { need(ctx.lvl('hr') >= 3, 'Only an HR Manager can verify documents.'); Object.assign(E().empDocs.find((d) => d.id === id), { verified: ok, verified_by: ok ? ctx.current().id : null }); ctx.save() },
    async uploadHrDoc(file) { return this.uploadDoc(file) },
    async hrDocUrl(path) { return this.docUrl(path) },
    employeeDocStatus() {
      const types = (db().settings.hr?.doc_types || []).filter((t) => t.required).map((t) => t.name), t = today(), in30 = iso(new Date(Date.now() + 30 * 86400000))
      return ctx.delay(db().hr.employees.filter((e) => e.status === 'active' && (ctx.lvl('hr') >= 1 || ctx.lvl('assets') >= 1 || e.profile_id === ctx.current()?.id)).map((e) => {
        const D = E().empDocs.filter((d) => d.employee_id === e.id && d.status === 'active')
        return { employee_id: e.id, missing: types.filter((n) => !D.some((d) => d.doc_type === n && (d.file_path || d.file_name))), expired: D.filter((d) => d.expiry_date && d.expiry_date < t).map((d) => d.title || d.doc_type),
          expiring: D.filter((d) => d.expiry_date && d.expiry_date >= t && d.expiry_date <= in30).map((d) => d.title || d.doc_type), verified: D.filter((d) => d.verified).length, total: D.length }
      }))
    },
    // ================= CEO DASHBOARD / REPORTS =================
    stockValuation() {
      if (!(ctx.lvl('store') >= 3 || ctx.lvl('accounts') >= 1 || ctx.lvl('reports') >= 1)) return ctx.delay([])
      const bal = {}
      db().ledger.forEach((l) => { const k = l.item_id + '|' + l.store_id; bal[k] = (bal[k] || 0) + l.qty })
      const stores = ['Store 1 (Main)', 'Store 2', 'Store 3', 'Site Store']
      return ctx.delay(Object.entries(bal).filter(([, q]) => q !== 0).map(([k, qty]) => { const [iid, sid] = k.split('|'); const it = item(iid), c = avgCost(iid)
        return { item_id: iid, item_code: it?.item_code, item: it?.name, unit: it?.unit, store_id: Number(sid), store: stores[Number(sid) - 1], qty, avg_cost: c, value: r2(qty * c) } }).sort((a, b) => a.store.localeCompare(b.store) || a.item.localeCompare(b.item)))
    },
    async ceoDashboard() {
      need(ctx.lvl('reports') >= 1, 'The CEO dashboard needs Reports access.')
      const D = db(), t = today(), m0 = t.slice(0, 8) + '01'
      const lm = new Date(m0 + 'T00:00:00Z'); lm.setUTCMonth(lm.getUTCMonth() - 1); const lm0 = iso(lm)
      const fy0 = (Number(t.slice(5, 7)) >= 7 ? t.slice(0, 4) : String(Number(t.slice(0, 4)) - 1)) + '-07-01'
      const cash = D.cash.accounts.filter((a) => a.active).map((a) => ({ name: a.name, kind: a.kind, balance: r2(D.cash.book.filter((b) => b.account_id === a.id).reduce((x, b) => x + b.amount, 0)) }))
      const cmc = (D.cm?.cash || []).filter((c) => c.status === 'posted')
      const recv = SL().invoices.map(invDec).filter((i) => ['unpaid', 'partial'].includes(i.status))
      const pay = D.pur.bills.filter((b) => ['pending', 'approved', 'partial'].includes(b.status)).map((b) => ({ ...b, bal: b.total - D.pur.payments.filter((x) => x.bill_id === b.id && x.status === 'posted').reduce((a, x) => a + x.amount, 0) }))
      const cmBilled = {}; (D.cm?.bills || []).filter((b) => b.status === 'open').forEach((b) => (cmBilled[b.client_id] = (cmBilled[b.client_id] || 0) + b.amount))
      ;(D.cm?.payments || []).filter((x) => x.status === 'posted').forEach((x) => (cmBilled[x.client_id] = (cmBilled[x.client_id] || 0) - x.amount))
      const months = [...Array(12)].map((_, k) => { const d = new Date(m0 + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 11 + k); return iso(d).slice(0, 7) })
      const trend = months.map((mo) => ({ month: mo,
        sales: r2(SL().invoices.filter((i) => i.status !== 'cancelled' && i.inv_date.startsWith(mo)).reduce((a, i) => a + i.subtotal - i.discount_amount, 0)),
        purchases: r2(D.pur.bills.filter((b) => ['approved', 'partial', 'paid'].includes(b.status) && b.bill_date.startsWith(mo)).reduce((a, b) => a + b.subtotal, 0) + I().costs.filter((c) => c.status === 'paid' && !c.claimable && c.cost_date.startsWith(mo)).reduce((a, c) => a + c.amount, 0)),
        cm: r2((D.cm?.payments || []).filter((x) => x.status === 'posted' && x.pay_date.startsWith(mo)).reduce((a, x) => a + x.amount, 0)) }))
      const pl = (from) => -balances(from, t).filter((b) => ['income', 'expense'].includes(b.type)).reduce((a, b) => a + b.closing - b.opening, 0)
      const sv = await this.stockValuation(), byStore = {}
      sv.forEach((x) => { if (x.qty > 0) byStore[x.store] = (byStore[x.store] || 0) + x.value })
      const stock = Object.entries(byStore).map(([store, value]) => ({ store, value: r2(value) })).sort((a, b) => b.value - a.value)
      const add = (d, m) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + m); return iso(x) }
      const T2 = E().tend.tenders, dec = T2.filter((x) => ['won', 'lost'].includes(x.status))
      return ctx.delay({
        cash, cash_total: r2(cash.reduce((a, c) => a + c.balance, 0)),
        client_box: r2(cmc.reduce((a, c) => a + ({ in: 1, staff_return: 1, out: -1, handover: -1 }[c.kind] || 0) * c.amount, 0)),
        staff_floats: r2(cmc.reduce((a, c) => a + ({ handover: 1, collection: 1, staff_expense: -1, staff_return: -1 }[c.kind] || 0) * c.amount, 0)),
        receivable: r2(recv.reduce((a, i) => a + i.balance, 0)), receivable_overdue: r2(recv.filter((i) => i.due_date < t).reduce((a, i) => a + i.balance, 0)), receivable_overdue_count: recv.filter((i) => i.due_date < t).length,
        cm_dues: r2(Object.values(cmBilled).reduce((a, v) => a + Math.max(v, 0), 0)),
        advances_unapplied: r2(D.cash.receipts.filter((r) => r.status === 'posted' && !r.invoice_id && !r.ticket_id && r.company_id).reduce((a, r) => a + r.amount, 0)),
        payable: r2(pay.reduce((a, b) => a + b.bal, 0)), payable_overdue: r2(pay.filter((b) => b.due_date < t).reduce((a, b) => a + b.bal, 0)),
        trend, sales_month: trend[11].sales, sales_last_month: trend[10].sales, cm_collected_month: trend[11].cm,
        profit_month: r2(pl(m0)), profit_fy: r2(pl(fy0)), revenue_fy: r2(balances(fy0, t).filter((b) => b.type === 'income').reduce((a, b) => a + b.credit - b.debit, 0)), fy_start: fy0,
        stock, stock_value: r2(stock.reduce((a, x) => a + x.value, 0)),
        low_stock: D.items.filter((i) => i.active && i.min_level > 0 && D.ledger.filter((l) => l.item_id === i.id).reduce((a, l) => a + l.qty, 0) < i.min_level).length,
        gate_pass_overdue: D.gps.filter((g) => g.returnable && g.status === 'exited' && g.expected_return < t).length,
        projects: PJ().projects.filter((p) => ['planning', 'active', 'on_hold'].includes(p.status)).map((p) => { const sm = pjSummary(p); return { id: p.id, code: p.code, name: p.name, status: p.status, end_date: p.end_date, value: p.value, progress: sm.progress, cost: sm.cost, profit_expected: sm.profit_expected } }),
        open_complaints: (D.cm?.complaints || []).filter((c) => ['new', 'in_progress'].includes(c.status)).length + D.svc.tickets.filter((x) => ['open', 'assigned', 'in_progress', 'on_hold'].includes(x.status)).length,
        complaints_today: (D.cm?.complaints || []).filter((c) => (c.created_at || '').slice(0, 10) === t).length,
        warranty_expiring: (D.cm?.systems || []).filter((x) => x.active !== false && x.install_date && add(x.install_date, x.warranty_months ?? 12) >= t && add(x.install_date, x.warranty_months ?? 12) <= iso(new Date(Date.now() + 30 * 86400000))).length,
        clients_in_service: (D.cm?.clients || []).filter((c) => c.status === 'active').length,
        tenders_due: T2.filter((x) => ['identified', 'preparing'].includes(x.status) && diffDays(x.deadline.slice(0, 10), t) >= 0 && diffDays(x.deadline.slice(0, 10), t) <= 7).length,
        tenders_open: T2.filter((x) => ['identified', 'preparing', 'submitted'].includes(x.status)).length,
        tender_win_rate: dec.length ? Math.round((100 * dec.filter((x) => x.status === 'won').length) / dec.length) : null,
        imports_transit: I().files.filter((f) => f.status === 'shipped').length, imports_port: I().files.filter((f) => f.status === 'arrived').length,
        employees: D.hr.employees.filter((e) => e.status === 'active').length, present_today: D.hr.attendance.filter((a) => a.att_date === t && ['present', 'half_day'].includes(a.status)).length,
        payroll_last: [...D.hr.runs].filter((r) => ['approved', 'paid'].includes(r.status)).sort((a, b) => b.month.localeCompare(a.month))[0]?.total_net || 0,
        leads_open: D.leads.filter((l) => l.status === 'open').length, pipeline_value: D.leads.filter((l) => l.status === 'open').reduce((a, l) => a + Number(l.est_value || 0), 0),
        hot_leads: D.leads.filter((l) => l.status === 'open' && ['hot', 'high'].includes(l.priority)).length, quotes_pending: D.quotes.filter((q) => q.status === 'sent').length,
        claims_to_pay: D.cash.claims.filter((c) => c.status === 'approved').reduce((a, c) => a + c.amount, 0),
        alerts: (await this.upcomingAlerts(14)).slice(0, 12), as_of: new Date().toISOString() })
    },
    // ================= TENDERS =================
    tenderSettings() { return ctx.delay({ ...TENDER_DEFAULTS, ...(db().settings.tenders || {}) }) },
    async saveTenderSettings(v) { need(ctx.lvl('crm') >= 4, 'Only a CRM Admin or Master Admin can change tender settings.'); db().settings.tenders = { ...v }; ctx.save() },
    listTenders() {
      if (!(ctx.lvl('crm') >= 1 || ctx.lvl('projects') >= 3 || ctx.lvl('reports') >= 1)) return ctx.delay([])
      return ctx.delay(E().tend.tenders.map((t) => ({ ...t, owner: who(t.owner_id), company: comp(t.company_id), guarantee: E().proj.guarantees.find((g) => g.tender_ref && t.title && g.tender_ref.toLowerCase().includes((t.organization || '').split(' ')[0].toLowerCase())) || null })).sort((a, b) => a.deadline.localeCompare(b.deadline)))
    },
    async saveTender(p) {
      need(ctx.lvl('crm') >= 2, 'Only the tender team (CRM user or above) can edit tenders.')
      need((p.title || '').trim() && (p.organization || '').trim(), 'Enter the tender title and the organization.'); need(p.deadline, 'Enter the submission deadline.')
      const n = (k) => (p[k] === '' || p[k] == null ? null : Number(p[k]))
      const row = { title: p.title.trim(), organization: p.organization.trim(), company_id: p.company_id || null, source: p.source || 'ppra', ref_no: p.ref_no || null, category: p.category || null, publish_date: p.publish_date || null,
        deadline: new Date(p.deadline).toISOString(), opening_at: p.opening_at ? new Date(p.opening_at).toISOString() : null, est_value: n('est_value'), doc_fee: n('doc_fee'), bid_security_amount: n('bid_security_amount'), bid_security_form: p.bid_security_form || null, owner_id: p.owner_id || ctx.current().id, notes: p.notes || null }
      if (p.id) { const t = E().tend.tenders.find((x) => x.id === p.id); need(!['won', 'lost', 'cancelled', 'not_bidding'].includes(t.status), `Tender ${t.tender_no} is closed (${t.status}).`); Object.assign(t, row); ctx.save(); return t.id }
      E().tend.seq += 1
      const S2 = { ...TENDER_DEFAULTS, ...(db().settings.tenders || {}) }
      const t = { id: 't' + Date.now(), tender_no: `TND-${today().slice(0, 4)}-${String(E().tend.seq).padStart(3, '0')}`, status: 'identified', bid_amount: null, competitors: [], checklist: S2.checklist.map((item) => ({ item, done: false })), created_by: ctx.current().id, created_at: new Date().toISOString(), ...row }
      E().tend.tenders.push(t); ctx.save(); return t.id
    },
    async tenderAction(id, action, p = {}) {
      need(ctx.lvl('crm') >= 2, 'Only the tender team can update tenders.')
      const t = E().tend.tenders.find((x) => x.id === id); need(t, 'Tender not found.')
      let nxt
      if (action === 'checklist') { t.checklist = p.checklist || t.checklist; if (t.status === 'identified') t.status = 'preparing'; ctx.save(); return t.status }
      if (action === 'prepare') { need(t.status === 'identified', `Tender is already ${t.status}.`); nxt = 'preparing' }
      else if (action === 'submit') { need(['identified', 'preparing'].includes(t.status), `Tender is already ${t.status}.`); need(Number(p.bid_amount) > 0, 'Enter our bid amount.'); Object.assign(t, { bid_amount: Number(p.bid_amount), submitted_at: new Date().toISOString() }); nxt = 'submitted' }
      else if (['won', 'lost'].includes(action)) {
        need(t.status === 'submitted', 'Submit the bid first.')
        Object.assign(t, { result_date: p.result_date || today(), winner: action === 'won' ? 'ASG Systems' : p.winner || null, winning_amount: Number(p.winning_amount) || (action === 'won' ? t.bid_amount : null), our_rank: p.our_rank ? Number(p.our_rank) : null, competitors: p.competitors || t.competitors })
        nxt = action
      } else if (['cancel', 'not_bidding'].includes(action)) { need(!['won', 'lost'].includes(t.status), 'Result is already recorded.'); need((p.note || '').trim(), 'Give a reason.'); nxt = action === 'cancel' ? 'cancelled' : 'not_bidding' }
      else throw new Error('Unknown action ' + action)
      t.status = nxt; if (p.note) t.notes = (t.notes ? t.notes + '\n' : '') + action + ': ' + p.note
      if (nxt === 'won') ctx.notifyMod('projects', 3, { type: 'tender_won', title: 'Tender won: ' + t.title, body: `${t.organization} · Rs ${nf(t.bid_amount || 0)}. Register the project.`, link: '/tenders', ref_id: id })
      ctx.save(); return nxt
    },
    // ================= ASSETS =================
    employeeNames() { return ctx.delay(db().hr.employees.filter((e) => e.status === 'active').map((e) => ({ id: e.id, emp_code: e.emp_code, full_name: e.full_name, designation: e.designation }))) },
    siteNames() { return ctx.delay(db().hr.sites.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name }))) },
    listAssets() {
      const me = db().hr.employees.find((e) => e.profile_id === ctx.current()?.id)
      return ctx.delay(E().assets.list.filter((a) => ctx.lvl('assets') >= 1 || ctx.lvl('reports') >= 1 || (me && a.holder_employee_id === me.id)).map((a) => ({ ...a, holder: db().hr.employees.find((e) => e.id === a.holder_employee_id) || null, site: db().hr.sites.find((x) => x.id === a.holder_site_id) || null })).sort((a, b) => a.asset_code.localeCompare(b.asset_code)))
    },
    assetLog(id) { return ctx.delay(ctx.lvl('assets') >= 1 ? E().assets.log.filter((l) => l.asset_id === id).map((l) => ({ ...l, who: who(l.by_user) })).sort((a, b) => b.at.localeCompare(a.at)) : []) },
    async saveAsset(p) {
      need(ctx.lvl('assets') >= 2, 'Only an assets user can add or edit assets.'); need((p.name || '').trim(), 'Enter the asset name.')
      const row = Object.fromEntries(['name', 'category', 'make_model', 'serial_no', 'purchase_date', 'cost', 'supplier', 'location', 'condition', 'reg_no', 'insurance_expiry', 'token_tax_expiry', 'fitness_expiry', 'warranty_expiry', 'notes'].map((k) => [k, p[k] === '' || p[k] == null ? null : k === 'cost' ? Number(p[k]) : String(p[k]).trim()]))
      row.category = row.category || 'tool'
      if (p.id) { Object.assign(E().assets.list.find((a) => a.id === p.id), row); ctx.save(); return p.id }
      E().assets.seq += 1
      const a = { id: 'as' + Date.now(), asset_code: 'AST-' + String(E().assets.seq).padStart(4, '0'), holder_employee_id: null, holder_site_id: null, status: 'in_store', created_at: new Date().toISOString(), ...row }
      E().assets.list.push(a); E().assets.log.push({ id: Date.now(), asset_id: a.id, action: 'created', note: null, by_user: ctx.current().id, at: new Date().toISOString() }); ctx.save(); return a.id
    },
    async assetAction(id, action, p = {}) {
      need(ctx.lvl('assets') >= 2, 'Only an assets user can update assets.')
      const a = E().assets.list.find((x) => x.id === id); need(a, 'Asset not found.'); need(a.status !== 'disposed' || action === 'note', 'This asset is disposed.')
      const log = (act, note, extra = {}) => E().assets.log.push({ id: Date.now(), asset_id: id, action: act, note, by_user: ctx.current().id, at: new Date().toISOString(), ...extra })
      if (action === 'assign') {
        need(p.employee_id || p.site_id, 'Choose the employee or the site.')
        Object.assign(a, { holder_employee_id: p.employee_id || null, holder_site_id: p.site_id ? Number(p.site_id) : null, location: p.location || a.location, status: 'in_use' })
        log('assign', (db().hr.employees.find((e) => e.id === p.employee_id)?.full_name || db().hr.sites.find((x) => x.id === Number(p.site_id))?.name) + (p.note ? ' · ' + p.note : ''), { employee_id: p.employee_id || null })
      } else if (action === 'return') { log('return', (p.note || 'Returned to store') + (p.condition ? ' · condition ' + p.condition : ''), { employee_id: a.holder_employee_id }); Object.assign(a, { holder_employee_id: null, holder_site_id: null, status: 'in_store', location: p.location || 'Store', condition: p.condition || a.condition }) }
      else if (action === 'maintenance') { need((p.note || '').trim(), 'Describe the maintenance.'); log('maintenance', p.note.trim(), { cost: p.cost ? Number(p.cost) : null }); if (p.in_repair) a.status = 'repair' }
      else if (action === 'status') { need(['in_use', 'in_store', 'repair', 'lost'].includes(p.status), 'Choose a status.'); a.status = p.status; log('status', p.status.replace('_', ' ') + (p.note ? ' · ' + p.note : '')) }
      else if (action === 'dispose') { need(ctx.lvl('assets') >= 3, 'Only an Assets Manager can dispose of an asset.'); need((p.note || '').trim(), 'Give the reason (sold, scrapped, …).'); Object.assign(a, { status: 'disposed', holder_employee_id: null, holder_site_id: null }); log('dispose', p.note.trim(), { cost: p.value ? Number(p.value) : null }) }
      else if (action === 'note') log('note', p.note)
      else throw new Error('Unknown action ' + action)
      ctx.save()
    },
    // ================= DOCUMENTS =================
    listDocuments() {
      const me = ctx.current()
      return ctx.delay(E().docs.list.filter((d) => me?.is_master || d.uploaded_by === me?.id || (!d.confidential && (d.module === 'any' || ctx.lvl(d.module) >= 1))).map((d) => ({ ...d, uploader: who(d.uploaded_by) })).sort((a, b) => b.created_at.localeCompare(a.created_at)))
    },
    async saveDocument(p) {
      need((p.title || '').trim(), 'Enter the document title.')
      const m = p.module || 'any'; need(m === 'any' || ctx.lvl(m) >= 2 || ctx.current()?.is_master, 'You can file documents only in modules where you are a user or above.')
      const row = { title: p.title.trim(), category: p.category || 'other', module: m, party: p.party || null, ref_no: p.ref_no || null, issue_date: p.issue_date || null, expiry_date: p.expiry_date || null, remind_days: Number(p.remind_days) || 30,
        confidential: !!p.confidential, notes: p.notes || null, ...(p.file_path ? { file_path: p.file_path, file_name: p.file_name } : {}) }
      if (p.id) { const d = E().docs.list.find((x) => x.id === p.id); need(d.uploaded_by === ctx.current().id || ctx.current().is_master || ctx.lvl(d.module) >= 3, 'Only the uploader or a manager can edit this document.'); Object.assign(d, row, p.status ? { status: p.status } : {}); ctx.save(); return d.id }
      const d = { id: 'dc' + Date.now(), status: 'active', uploaded_by: ctx.current().id, created_at: new Date().toISOString(), file_path: null, file_name: null, ...row }
      E().docs.list.push(d); ctx.save(); return d.id
    },
    async uploadDoc(file) {
      need(file.size < 400000, 'In the test environment files must be under 400 KB.')
      const data = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file) })
      const path = 'demo/' + Date.now() + '-' + file.name.replace(/[^\w.-]/g, '_'); E().docs.files[path] = data; ctx.save(); return path
    },
    async docUrl(path) { const u = E().docs.files[path]; if (!u) throw new Error('This is sample data: no real file is attached.'); return u },
    // ================= ALERTS =================
    upcomingAlerts(h = 30) {
      const t = today(), out = [], days = (d) => diffDays(d, t)
      const me = ctx.current()
      E().docs.list.filter((d) => d.status === 'active' && d.expiry_date && days(d.expiry_date) <= d.remind_days && (me?.is_master || d.uploaded_by === me?.id || (!d.confidential && (d.module === 'any' || ctx.lvl(d.module) >= 1))))
        .forEach((d) => out.push({ kind: 'document', title: 'Document expiry: ' + d.title, detail: d.party || d.category, due: d.expiry_date, days: days(d.expiry_date), link: '/documents', ref: d.id }))
      if (ctx.lvl('assets') >= 1) E().assets.list.filter((a) => a.status !== 'disposed').forEach((a) => [['Insurance', a.insurance_expiry], ['Token tax', a.token_tax_expiry], ['Fitness', a.fitness_expiry], ['Warranty', a.warranty_expiry]].forEach(([w, d]) => { if (d && days(d) <= 15) out.push({ kind: 'asset', title: `${w}: ${a.name}${a.reg_no ? ' (' + a.reg_no + ')' : ''}`, detail: a.asset_code, due: d, days: days(d), link: '/assets', ref: a.id }) }))
      if (ctx.lvl('accounts') >= 1 || ctx.lvl('projects') >= 3) E().proj.guarantees.filter((g) => g.status === 'active' && g.expiry_date && days(g.expiry_date) <= 15).forEach((g) => out.push({ kind: 'guarantee', title: GKIND_L[g.kind] + ' expiry' + (g.instrument_no ? ' · ' + g.instrument_no : ''), detail: E().proj.projects.find((p) => p.id === g.project_id)?.code || g.tender_ref, due: g.expiry_date, days: days(g.expiry_date), link: '/projects', ref: g.id }))
      if (ctx.lvl('crm') >= 1) E().tend.tenders.filter((x) => ['identified', 'preparing'].includes(x.status) && days(x.deadline.slice(0, 10)) <= 7).forEach((x) => out.push({ kind: 'tender', title: 'Tender deadline: ' + x.title, detail: x.organization, due: x.deadline.slice(0, 10), days: days(x.deadline.slice(0, 10)), link: '/tenders', ref: x.id }))
      E().proj.milestones.forEach((m) => { const p = E().proj.projects.find((x) => x.id === m.project_id); if (!m.done_at && m.due_date && days(m.due_date) <= 7 && ['active', 'on_hold'].includes(p.status) && canSeePj(p)) out.push({ kind: 'milestone', title: 'Milestone due: ' + m.name, detail: p.code, due: m.due_date, days: days(m.due_date), link: '/projects/' + p.id, ref: p.id }) })
      alerts().forEach((a) => out.push({ kind: 'import', title: a.imp_no + ': ' + a.title, detail: null, due: a.due, days: a.days, link: '/import/' + a.import_id, ref: a.import_id }))
      E().empDocs.forEach((d) => { const e = db().hr.employees.find((x) => x.id === d.employee_id); if (d.status === 'active' && e?.status === 'active' && d.expiry_date && days(d.expiry_date) <= 30 && (ctx.lvl('hr') >= 1 || e.profile_id === me?.id)) out.push({ kind: 'employee_doc', title: 'Employee document expiry: ' + (d.title || d.doc_type), detail: e.full_name, due: d.expiry_date, days: days(d.expiry_date), link: '/employees', ref: e.id }) })
      const lim = Number(db().settings.cms?.cash_hold_hours ?? 24), cmL = Math.max(ctx.lvl('cms'), ctx.lvl('accounts') >= 3 ? 3 : 0)
      cmHolding(db()).filter((h) => h.hours > lim && (cmL >= 1 || h.profile_id === me?.id)).forEach((h) => out.push({ kind: 'cash_hold', title: `Cash with ${h.staff} for ${Math.floor(h.hours)} hours: Rs ${nf(h.balance)}`, detail: 'Day Book · hand it in', due: h.since.slice(0, 10), days: diffDays(h.since.slice(0, 10), t), link: '/cm-cash', ref: null }))
      if (ctx.lvl('store') >= 1) db().gps.filter((g) => g.returnable && g.status === 'exited' && g.expected_return < t).forEach((g) => out.push({ kind: 'gate_pass', title: 'Returnable gate pass overdue: ' + g.gp_no, detail: g.party, due: g.expected_return, days: days(g.expected_return), link: '/gatepasses/' + g.id, ref: g.id }))
      return ctx.delay(out.filter((x) => x.days <= h).sort((a, b) => a.due.localeCompare(b.due)))
    },
    async runDailyAlerts() {
      const sent = (E().alertSent ||= {}), t = today(); let n = await this.notifyImportAlerts()
      const list = await this.upcomingAlerts(30)
      const lim = Number(db().settings.cms?.cash_hold_hours ?? 24)
      cmHolding(db()).filter((h) => h.hours > lim).forEach((h) => {
        const k = `cashhold:${h.staff_id}:${t}`; if (sent[k]) return; sent[k] = 1; n += 1
        const nt = { type: 'cash_hold', title: `Cash not handed in: ${h.staff} · Rs ${nf(h.balance)}`, body: `In hand for ${Math.floor(h.hours)} hours.`, link: '/cm-cash' }
        ctx.notifyMod('cms', 3, nt); ctx.users().filter((u) => db().access.some((x) => x.user_id === u.id && x.module === 'accounts' && ['manager', 'admin'].includes(x.level))).forEach((u) => ctx.notify(u.id, nt))
        if (ctx.current()) ctx.notify(ctx.current().id, nt)
        if (h.profile_id) ctx.notify(h.profile_id, { ...nt, title: `Please hand in Rs ${nf(h.balance)}`, body: nt.body + ' Give it to the office today.' })
      })
      list.filter((a) => !['import', 'cash_hold'].includes(a.kind)).forEach((a) => {
        const k = `${a.kind}:${a.ref}:${a.title}:${t}`; if (sent[k]) return; sent[k] = 1; n += 1
        const mod = { employee_doc: 'hr', document: null, asset: 'assets', guarantee: 'accounts', tender: 'crm', milestone: 'projects', gate_pass: 'store' }[a.kind]
        const nt = { type: a.kind + '_alert', title: a.title, body: (a.days < 0 ? `${-a.days} day(s) over` : `${a.days} day(s) left`) + ' · ' + fmtD(a.due), link: a.link, ref_id: a.ref }
        if (mod) ctx.notifyMod(mod, mod === 'crm' ? 2 : 3, nt)
        if (ctx.current()) ctx.notify(ctx.current().id, nt)
      })
      ctx.save(); return n
    },
    // ================= PROJECTS =================
    listProjects() {
      return ctx.delay(PJ().projects.filter((p) => canSeePj(p) || ctx.lvl('store') >= 1 || ctx.lvl('crm') >= 3).map((p) => ({ ...p, company: comp(p.company_id), pm: who(p.pm_id), summary: canSeePj(p) ? pjSummary(p) : null }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at)))
    },
    projectCodes() { return ctx.delay(PJ().projects.filter((p) => !['closed', 'cancelled'].includes(p.status)).map((p) => ({ id: p.id, code: p.code, name: p.name }))) },
    getProject(id) {
      const pr = PJ().projects.find((x) => x.id === id); if (!pr || !canSeePj(pr)) return Promise.reject(new Error('Project not found'))
      const mat = []
      db().moves.filter((m) => m.status === 'posted' && ['out', 'in'].includes(m.type) && pjMatch(pr, m.project)).forEach((m) => m.lines.forEach((l) => mat.push({ move_id: m.id, move_no: m.move_no, move_date: m.move_date, type: m.type, item_id: l.item_id, item: item(l.item_id)?.name, unit: item(l.item_id)?.unit, qty: l.qty, value: r2(l.qty * (m.type === 'in' && l.rate ? l.rate : avgCost(l.item_id))) })))
      return ctx.delay({ ...pr, company: comp(pr.company_id), pm: who(pr.pm_id), summary: pjSummary(pr), can_edit: canEditPj(pr),
        bom: PJ().bom.filter((b) => b.project_id === id).sort((a, b) => a.sort - b.sort).map((b) => ({ ...b, item: item(b.item_id) })),
        milestones: PJ().milestones.filter((m) => m.project_id === id).sort((a, b) => a.sort - b.sort).map((m) => ({ ...m, invoice: SL().invoices.find((i) => i.id === m.invoice_id && i.status !== 'cancelled') ? invDec(SL().invoices.find((i) => i.id === m.invoice_id)) : null })),
        costs: PJ().costs.filter((c) => c.project_id === id).sort((a, b) => b.cost_date.localeCompare(a.cost_date)).map((c) => ({ ...c, author: who(c.created_by) })),
        diary: PJ().diary.filter((d) => d.project_id === id).sort((a, b) => b.entry_date.localeCompare(a.entry_date)).map((d) => ({ ...d, author: who(d.created_by) })),
        guarantees: PJ().guarantees.filter((g) => g.project_id === id), material: mat.sort((a, b) => a.move_date.localeCompare(b.move_date)),
        claims: db().cash.claims.filter((c) => pjMatch(pr, c.project)).map((c) => ({ ...c, who: who(c.claimant) })),
        invoices: SL().invoices.filter((i) => i.project_id === id || (pr.so_id && i.so_id === pr.so_id)).map(invDec) })
    },
    async saveProject(p) {
      let pr = p.id ? PJ().projects.find((x) => x.id === p.id) : null
      if (!pr) need(ctx.lvl('projects') >= 3, 'Only a Projects Manager can register a project.'); else need(canEditPj(pr), 'You can edit only your own projects.')
      need((p.code || '').trim() && (p.name || '').trim(), 'Enter the project code and name.')
      need(!(p.end_date && p.start_date && p.end_date < p.start_date), 'End date is before the start date.')
      need(!PJ().projects.some((x) => x.code.toLowerCase() === p.code.trim().toLowerCase() && x.id !== p.id), 'This project code is already used.')
      const n = (k) => Number(p[k]) || 0
      const row = { code: p.code.trim(), name: p.name.trim(), company_id: p.company_id || null, so_id: p.so_id || null, value: n('value'), start_date: p.start_date || null, end_date: p.end_date || null,
        site_address: p.site_address || null, store_id: p.store_id ? Number(p.store_id) : null, retention_percent: n('retention_percent'), warranty_months: Number(p.warranty_months) || 12,
        budget_material: n('budget_material'), budget_labour: n('budget_labour'), budget_expense: n('budget_expense'), notes: p.notes || null }
      if (!pr) { pr = { id: 'pj' + Date.now(), status: 'planning', handover_date: null, quotation_id: null, pm_id: p.pm_id || null, created_by: ctx.current().id, created_at: new Date().toISOString(), ...row }; PJ().projects.push(pr) }
      else { need(!['closed', 'cancelled'].includes(pr.status), `Project ${pr.code} is ${pr.status} and cannot be edited.`); Object.assign(pr, row); if (ctx.lvl('projects') >= 3) pr.pm_id = p.pm_id || null }
      if (p.pm_id && p.pm_id !== ctx.current()?.id) ctx.notify(p.pm_id, { type: 'project', title: 'Project assigned: ' + pr.code, body: pr.name, link: '/projects/' + pr.id, ref_id: pr.id })
      ctx.save(); return pr.id
    },
    async projectAction(id, action, p = {}) {
      const pr = PJ().projects.find((x) => x.id === id); need(pr, 'Project not found.'); need(canEditPj(pr), 'You can update only your own projects.')
      const nxt = { start: 'active', hold: 'on_hold', resume: 'active', complete: 'completed', close: 'closed', cancel: 'cancelled' }[action]; need(nxt, 'Unknown action ' + action)
      if (action === 'start') need(pr.status === 'planning', 'Only a planned project can start.')
      if (action === 'hold') need(pr.status === 'active', 'Only an active project can be put on hold.')
      if (action === 'resume') need(pr.status === 'on_hold', 'Project is not on hold.')
      if (action === 'complete') need(['active', 'on_hold'].includes(pr.status), 'Only an active project can be completed.')
      if (['close', 'cancel'].includes(action)) need(ctx.lvl('projects') >= 3, 'Only a Projects Manager can close or cancel a project.')
      if (action === 'close') need(pr.status === 'completed', 'Complete (hand over) the project first.')
      if (action === 'cancel') need((p.note || '').trim(), 'Give a reason.')
      pr.status = nxt
      if (action === 'start') pr.start_date = pr.start_date || today()
      if (action === 'complete') { pr.handover_date = p.handover_date || today(); ctx.notifyMod('projects', 3, { type: 'project', title: 'Project handed over: ' + pr.code, body: `Warranty starts ${fmtD(pr.handover_date)} for ${pr.warranty_months} months.`, link: '/projects/' + id, ref_id: id }) }
      if (p.note) pr.notes = (pr.notes ? pr.notes + '\n' : '') + action[0].toUpperCase() + action.slice(1) + ': ' + p.note
      ctx.save(); return nxt
    },
    async saveProjectBom(id, lines) {
      const pr = PJ().projects.find((x) => x.id === id); need(pr && canEditPj(pr), 'You can edit only your own projects.')
      const L = lines.filter((l) => Number(l.qty) > 0).map((l, k) => { const it = item(l.item_id), d = (l.description || '').trim() || it?.name; need(d, 'Every BOM line needs an item or a description.')
        return { id: Date.now() + k, project_id: id, sort: k + 1, item_id: it?.id || null, description: d, unit: l.unit || it?.unit || 'pcs', qty: Number(l.qty), rate: l.rate === '' || l.rate == null ? (it ? avgCost(it.id) : 0) : Number(l.rate) } })
      PJ().bom = PJ().bom.filter((b) => b.project_id !== id).concat(L)
      if (L.length) pr.budget_material = r2(L.reduce((a, b) => a + b.qty * b.rate, 0))
      ctx.save()
    },
    async saveMilestones(id, lines) {
      const pr = PJ().projects.find((x) => x.id === id); need(pr && canEditPj(pr), 'You can edit only your own projects.')
      const L = lines.filter((l) => (l.name || '').trim())
      need(L.reduce((a, l) => a + (Number(l.weight) || 0), 0) <= 100, 'Milestone weights add up to more than 100%.')
      const old = PJ().milestones.filter((m) => m.project_id === id), keep = L.filter((l) => l.id).map((l) => l.id)
      need(!old.some((m) => !keep.includes(m.id) && (m.invoice_id || m.done_at)), 'A milestone that is done or billed cannot be removed.')
      const rows = L.map((l, k) => { const o = old.find((m) => m.id === l.id); return { ...(o || { id: Date.now() + k, project_id: id, done_at: null, done_by: null, invoice_id: null }), sort: k + 1, name: l.name.trim(), weight: Number(l.weight) || 0, amount: o?.invoice_id ? o.amount : Number(l.amount) || 0, due_date: l.due_date || null } })
      PJ().milestones = PJ().milestones.filter((m) => m.project_id !== id).concat(rows); ctx.save()
    },
    async milestoneDone(mid, done) {
      const m = PJ().milestones.find((x) => x.id === mid); need(m, 'Milestone not found.')
      const pr = PJ().projects.find((x) => x.id === m.project_id); need(canEditPj(pr), 'You can update only your own projects.')
      need(done || !m.invoice_id, 'This milestone is already billed.')
      Object.assign(m, { done_at: done ? new Date().toISOString() : null, done_by: done ? ctx.current().id : null })
      if (done && m.amount > 0) ctx.notifyMod('accounts', 2, { type: 'milestone', title: 'Milestone ready to bill: ' + pr.code, body: `${m.name} · Rs ${nf(m.amount)}`, link: '/projects/' + pr.id, ref_id: pr.id })
      ctx.save()
    },
    async billMilestone(mid, d) {
      const m = PJ().milestones.find((x) => x.id === mid); need(m, 'Milestone not found.')
      need(!(m.invoice_id && SL().invoices.find((i) => i.id === m.invoice_id)?.status !== 'cancelled'), 'This milestone is already billed.')
      need(m.done_at, 'Mark the milestone as done first.'); need(m.amount > 0, 'The milestone has no billing amount.')
      const pr = PJ().projects.find((x) => x.id === m.project_id); need(pr.company_id, 'Set the client of the project first.')
      const iid = await this.createInvoice({ company_id: pr.company_id, inv_date: d || today(), notes: `Project ${pr.code} · milestone billing`, project_id: pr.id, milestone_id: m.id,
        lines: [{ description: pr.name + ' — ' + m.name, qty: 1, rate: m.amount, unit: 'milestone' }] })
      m.invoice_id = iid; ctx.save(); return iid
    },
    async addProjectCost(p) {
      const pr = PJ().projects.find((x) => x.id === p.project_id); need(pr && canEditPj(pr), 'You can add costs only on your own projects.')
      need((p.description || '').trim(), 'Describe the cost.')
      const a = Number(p.amount) || (Number(p.hours) || 0) * (Number(p.rate) || 0); need(a > 0, 'Enter the amount (or hours and rate).')
      PJ().seq.c += 1
      PJ().costs.push({ id: PJ().seq.c, project_id: pr.id, cost_date: p.cost_date || today(), kind: p.kind || 'labour', description: p.description.trim(), employee_id: p.employee_id || null, hours: p.hours ? Number(p.hours) : null, rate: p.rate ? Number(p.rate) : null,
        amount: r2(a), status: 'posted', created_by: ctx.current().id, created_at: new Date().toISOString() })
      ctx.save()
    },
    async cancelProjectCost(id, reason) {
      const c = PJ().costs.find((x) => x.id === id); need(c && c.status !== 'cancelled', 'Cost not found or already cancelled.')
      need(canEditPj(PJ().projects.find((x) => x.id === c.project_id)), 'You can update only your own projects.'); need((reason || '').trim(), 'Give a reason.')
      Object.assign(c, { status: 'cancelled', cancel_reason: reason }); ctx.save()
    },
    async addDiary(p) {
      const pr = PJ().projects.find((x) => x.id === p.project_id); need(pr && (canEditPj(pr) || ctx.lvl('projects') >= 2), 'You cannot write in this site diary.')
      need((p.work_done || '').trim(), 'Write the work done today.')
      PJ().seq.d += 1
      PJ().diary.push({ id: PJ().seq.d, project_id: pr.id, entry_date: p.entry_date || today(), weather: p.weather || null, manpower: p.manpower ? Number(p.manpower) : null, work_done: p.work_done.trim(), issues: p.issues || null, photo_path: null,
        created_by: ctx.current().id, created_at: new Date().toISOString() })
      ctx.save()
    },
    listGuarantees() {
      if (!(ctx.lvl('accounts') >= 1 || ctx.lvl('projects') >= 1 || ctx.lvl('crm') >= 3)) return ctx.delay([])
      return ctx.delay(PJ().guarantees.map((g) => ({ ...g, project: PJ().projects.find((p) => p.id === g.project_id) || null })).sort((a, b) => String(a.expiry_date).localeCompare(String(b.expiry_date))))
    },
    async saveGuarantee(p) {
      need(ctx.lvl('accounts') >= 2 || ctx.lvl('projects') >= 3 || ctx.lvl('crm') >= 3, 'You do not have permission to record guarantees.')
      need(Number(p.amount) > 0, 'Enter the amount.')
      const row = { project_id: p.project_id || null, tender_ref: p.tender_ref || null, kind: p.kind || 'performance', party: p.party || null, bank: p.bank || null, instrument_no: p.instrument_no || null, amount: Number(p.amount),
        issue_date: p.issue_date || null, expiry_date: p.expiry_date || null, notes: p.notes || null }
      if (p.id) Object.assign(PJ().guarantees.find((g) => g.id === p.id), row, p.status ? { status: p.status } : {})
      else PJ().guarantees.push({ id: 'g' + Date.now(), status: 'active', created_at: new Date().toISOString(), ...row })
      ctx.save()
    },
    async linkBillProject(bid, pid) { need(ctx.lvl('accounts') >= 2 || ctx.lvl('purchase') >= 2, 'You do not have permission.'); db().pur.bills.find((b) => b.id === bid).project_id = pid || null; ctx.save() },
    // ================= ACCOUNTS (GL) =================
    glAccounts() { return ctx.delay(canGL() ? glAccounts() : []) },
    async saveGlAccount(p) {
      need(ctx.lvl('accounts') >= 4, 'Only an Accounts Admin or Master Admin can change the chart of accounts.')
      need((p.code || '').trim() && (p.name || '').trim(), 'Enter the code and name.')
      const row = { code: p.code.trim(), name: p.name.trim(), type: p.type, grp: (p.grp || '').trim() || p.type, active: p.active ?? true }
      need(!glAccounts().some((a) => a.code === row.code && a.id !== p.id), 'This code is already used.')
      if (!p.id) { GL().extra.push({ id: 2000 + GL().extra.length + 1, sys_key: null, cash_account_id: null, ...row }) }
      else {
        const a = glAccounts().find((x) => x.id === p.id); need(a, 'Account not found.')
        need(!(a.sys_key && a.type !== row.type), 'The type of a system account cannot change.')
        need(!a.cash_account_id, 'Rename cash and bank accounts in Office Cash & Bank.')
        need(!(a.sys_key && row.active === false), 'System accounts cannot be switched off.')
        const ex = GL().extra.find((x) => x.id === p.id)
        if (ex) Object.assign(ex, row); else GL().patch = { ...(GL().patch || {}), [p.id]: row }
      }
      ctx.save()
    },
    accountsSettings() { return ctx.delay({ lock_date: null, fy_start_month: 7, ...(db().settings.accounts || {}) }) },
    async saveAccountsSettings(v) { need(ctx.lvl('accounts') >= 4, 'Only an Accounts Admin or Master Admin can change accounts settings.'); db().settings.accounts = { ...v }; ctx.save() },
    glBalances(from, to) { return ctx.delay(canGL() ? balances(from, to) : []) },
    glLedger(acc, from, to) {
      if (!canGL()) return ctx.delay([])
      const J = journal(); let bal = 0; const out = []
      J.forEach((j) => j.lines.forEach((l, k) => {
        if (l.account_id !== Number(acc)) return
        if (j.jv_date < from) { bal += l.dr - l.cr; return }
        if (j.jv_date > to) return
        bal += l.dr - l.cr
        out.push({ line_id: j.id + '#' + k, jv_no: j.jv_no, jv_date: j.jv_date, source: j.source, narration: j.narration, party: l.party, memo: l.memo, debit: l.dr, credit: l.cr, balance: r2(bal) })
      }))
      return ctx.delay(out)
    },
    listJournal(from, to) {
      if (!canGL()) return ctx.delay([])
      const A = Object.fromEntries(glAccounts().map((a) => [a.id, a]))
      return ctx.delay(journal().filter((j) => j.jv_date >= from && j.jv_date <= to).reverse().map((j) => ({ ...j, author: who(j.created_by),
        lines: j.lines.map((l) => ({ ...l, debit: l.dr, credit: l.cr, account: A[l.account_id] && { code: A[l.account_id].code, name: A[l.account_id].name } })) })))
    },
    async postManualJV(p) {
      need(ctx.lvl('accounts') >= 3, 'Only an Accounts Manager can post journal vouchers.')
      need((p.narration || '').trim(), 'Write the narration (why this entry is made).')
      const d = p.jv_date || today(); need(d <= today(), 'Date cannot be in the future.')
      const lk = db().settings.accounts?.lock_date
      need(!(lk && d <= lk), `Books are locked up to ${lk && fmtD(lk)}. Use a later date.`)
      const A = glAccounts(), ls = []
      for (const l of p.lines || []) {
        const dr = Number(l.debit) || 0, cr = Number(l.credit) || 0
        if (!dr && !cr) continue
        need(dr >= 0 && cr >= 0, 'Amounts cannot be negative.'); need(!(dr && cr), 'A line is either debit or credit, not both.')
        const a = A.find((x) => x.id === Number(l.account_id) && x.active); need(a, 'Choose an active account on every line.')
        need(!a.cash_account_id, 'Cash and bank accounts move only through the cash book (receipts, payments, transfers).')
        ls.push({ account_id: a.id, dr: r2(dr), cr: r2(cr), party: l.party || null, memo: l.memo || null })
      }
      need(ls.length >= 2, 'A voucher needs at least two lines.')
      const tdr = r2(ls.reduce((a, l) => a + l.dr, 0)), tcr = r2(ls.reduce((a, l) => a + l.cr, 0))
      need(tdr === tcr, `Journal does not balance (debit ${tdr}, credit ${tcr}).`)
      GL().seq += 1
      const j = { id: 'mj' + Date.now(), jv_no: `JV-${d.slice(0, 4)}-${String(GL().seq).padStart(4, '0')}`, jv_date: d, kind: 'manual', source: 'manual', source_id: null, narration: p.narration.trim(), status: 'posted', created_by: ctx.current().id, at: new Date().toISOString(), lines: ls }
      GL().manual.push(j); ctx.save(); return j.id
    },
    async cancelManualJV(id, reason) {
      need(ctx.lvl('accounts') >= 3, 'Only an Accounts Manager can cancel vouchers.'); need((reason || '').trim(), 'Give a reason.')
      const j = GL().manual.find((x) => x.id === id); need(j && j.kind === 'manual' && j.source === 'manual', 'Only manual vouchers can be cancelled here (automatic entries follow their documents).')
      need(j.status === 'posted', 'Voucher is already cancelled.')
      GL().seq += 1
      const lk = db().settings.accounts?.lock_date, d = lk && lk >= today() ? iso(new Date(new Date(lk + 'T00:00:00Z').getTime() + 86400000)) : today()
      GL().manual.push({ id: 'mj' + Date.now(), jv_no: `JV-${d.slice(0, 4)}-${String(GL().seq).padStart(4, '0')}`, jv_date: d, kind: 'manual', source: 'manual_rev', source_id: id, narration: `Reversal of ${j.jv_no}: ${reason}`, status: 'posted', created_by: ctx.current().id, at: new Date().toISOString(),
        lines: j.lines.map((l) => ({ ...l, dr: l.cr, cr: l.dr })) })
      Object.assign(j, { status: 'cancelled', cancel_reason: reason }); ctx.save()
    },
    taxSummary(from, to) {
      if (ctx.lvl('accounts') < 1) return ctx.delay([])
      const inv = SL().invoices.filter((i) => i.status !== 'cancelled' && i.inv_date >= from && i.inv_date <= to)
      const bills = db().pur.bills.filter((b) => ['approved', 'partial', 'paid'].includes(b.status) && b.bill_date >= from && b.bill_date <= to)
      const ic = (h) => I().costs.filter((c) => c.status === 'paid' && c.head === h && c.claimable && c.cost_date >= from && c.cost_date <= to).reduce((a, c) => a + c.amount, 0)
      return ctx.delay([
        { k: 'sales_value', label: 'Sales value excluding tax (invoices)', amount: r2(inv.reduce((a, i) => a + i.subtotal - i.discount_amount, 0)) },
        { k: 'output_tax', label: 'Output sales tax charged', amount: r2(inv.reduce((a, i) => a + i.tax_amount, 0)) },
        { k: 'input_tax_local', label: 'Input sales tax on supplier bills', amount: r2(bills.reduce((a, b) => a + b.tax_amount, 0)) },
        { k: 'input_tax_import', label: 'Input sales tax paid at import', amount: r2(ic('sales_tax')) },
        { k: 'wht_import', label: 'Income tax paid at import (adjustable)', amount: r2(ic('income_tax')) },
      ])
    },
    bankLines(acc) {
      if (ctx.lvl('accounts') < 1) return ctx.delay([])
      return ctx.delay(db().cash.book.filter((b) => b.account_id === Number(acc)).map((b) => ({ ...b, cleared_date: GL().cleared?.[b.id] || null })).sort((a, b) => a.txn_date.localeCompare(b.txn_date) || a.id - b.id))
    },
    async bankClear(ids, d) {
      need(ctx.lvl('accounts') >= 2, 'Only accounts can reconcile the bank.')
      const bank = db().cash.accounts.filter((a) => a.kind === 'bank').map((a) => a.id)
      GL().cleared = GL().cleared || {}
      ids.forEach((id) => { const b = db().cash.book.find((x) => x.id === id); if (b && bank.includes(b.account_id)) GL().cleared[id] = d })
      ctx.save()
    },
    async bankUnclear(ids) { need(ctx.lvl('accounts') >= 3, 'Only an Accounts Manager can undo a reconciliation.'); ids.forEach((id) => delete (GL().cleared || {})[id]); ctx.save() },
    // ================= SALES =================
    salesSettings() { return ctx.delay(SS()) },
    async saveSalesSettings(v) { need(ctx.lvl('sales') >= 4 || ctx.lvl('accounts') >= 4, 'Only a Sales / Accounts Admin or Master Admin can change sales settings.'); db().settings.sales = { ...v }; ctx.save() },
    listSOs() {
      return ctx.delay(SL().orders.filter((o) => canSeeSales() || (ctx.lvl('crm') >= 2 && o.created_by === ctx.current()?.id)).map(soDec).sort((a, b) => b.created_at.localeCompare(a.created_at)))
    },
    getSO(id) {
      const o = SL().orders.find((x) => x.id === id)
      if (!o || !(canSeeSales() || (ctx.lvl('crm') >= 2 && o.created_by === ctx.current()?.id))) return Promise.reject(new Error('Sales order not found'))
      return ctx.delay({ ...soDec(o), dcs: SL().dcs.filter((d) => d.so_id === id).map((d) => ({ ...d, move: db().moves.find((m) => m.id === d.move_id) || null })),
        invoices: canSeeInv() ? SL().invoices.filter((i) => i.so_id === id).map(invDec) : [],
        advances: ctx.lvl('accounts') >= 1 ? db().cash.receipts.filter((r) => r.status === 'posted' && !r.invoice_id && !r.ticket_id && r.company_id === o.company_id) : [] })
    },
    async saveSO(p) {
      need(canSell(), 'You do not have permission to make sales orders.')
      need(p.company_id, 'Choose the customer.')
      let o = p.id ? SL().orders.find((x) => x.id === p.id) : null
      if (p.id) { need(o, 'Sales order not found.'); need(!['closed', 'cancelled'].includes(o.status), `Order ${o.so_no} is ${o.status} and cannot be edited.`) }
      let lines = null
      if (p.lines) {
        need(!o || !o.lines.some((l) => l.delivered_qty > 0 || l.invoiced_qty > 0), `Items are locked: something is already delivered or invoiced on ${o?.so_no}.`)
        lines = p.lines.filter((l) => Number(l.qty) > 0).map((l, k) => {
          const it = item(l.item_id); const d = (l.description || '').trim() || it?.name
          need(d, 'Every line needs an item or a description.')
          return { id: Date.now() + k, sort: k + 1, item_id: it?.id || null, description: d, unit: l.unit || it?.unit || 'pcs', qty: Number(l.qty), rate: Number(l.rate) || 0, delivered_qty: 0, invoiced_qty: 0 }
        })
        need(lines.length, 'Add at least one line.')
      }
      const hdr = { company_id: p.company_id, contact_id: p.contact_id || null, customer_po: p.customer_po || null, delivery_date: p.delivery_date || null, store_id: p.store_id ? Number(p.store_id) : null, site_address: p.site_address || null, notes: p.notes || null }
      if (!o) {
        SL().seq.so += 1
        o = { id: 'so' + Date.now(), so_no: `SO-${today().slice(0, 4)}-${String(SL().seq.so).padStart(4, '0')}`, quotation_id: p.quotation_id || null, so_date: p.so_date || today(), tax_percent: Number(p.tax_percent ?? SS().tax_percent),
          discount_percent: Number(p.discount_percent) || 0, status: 'open', created_by: ctx.current().id, created_at: new Date().toISOString(), lines: [], ...hdr }
        SL().orders.push(o)
      } else Object.assign(o, hdr, { so_date: p.so_date || o.so_date })
      if (lines) { o.lines = lines; if (p.tax_percent !== undefined && p.tax_percent !== '') o.tax_percent = Number(p.tax_percent); if (p.discount_percent !== undefined && p.discount_percent !== '') o.discount_percent = Number(p.discount_percent) }
      ctx.save(); return o.id
    },
    async soFromQuote(qid) {
      need(canSell(), 'You do not have permission to make sales orders.')
      const q = db().quotes.find((x) => x.id === qid); need(q, 'Quotation not found.')
      need(q.status === 'accepted', 'Only an accepted quotation can become a sales order.')
      need(q.company_id, 'The quotation has no customer company. Link a company first.')
      const ex = SL().orders.find((o) => o.quotation_id === qid && o.status !== 'cancelled'); if (ex) return ex.id
      SL().seq.so += 1
      const o = { id: 'so' + Date.now(), so_no: `SO-${today().slice(0, 4)}-${String(SL().seq.so).padStart(4, '0')}`, company_id: q.company_id, contact_id: q.contact_id, quotation_id: q.id, so_date: today(), customer_po: null,
        delivery_date: null, store_id: null, site_address: null, tax_percent: q.tax_percent, discount_percent: q.discount_percent, status: 'open', notes: 'From ' + q.quote_no + (q.revision ? ' Rev ' + q.revision : ''),
        created_by: ctx.current().id, created_at: new Date().toISOString(), lines: q.items.filter((i) => i.qty > 0).map((i, k) => ({ id: Date.now() + k, sort: k + 1, item_id: i.item_id || null, description: i.description, unit: i.unit, qty: i.qty, rate: i.rate, delivered_qty: 0, invoiced_qty: 0 })) }
      SL().orders.push(o); ctx.save(); return o.id
    },
    soForQuote(qid) { return ctx.delay(SL().orders.find((o) => o.quotation_id === qid && o.status !== 'cancelled')?.id || null) },
    async soAction(id, action, note) {
      const o = SL().orders.find((x) => x.id === id); need(o, 'Sales order not found.')
      if (action === 'cancel') {
        need(canSell(), 'You do not have permission.'); need((note || '').trim(), 'Give a reason.')
        need(!o.lines.some((l) => l.delivered_qty > 0 || l.invoiced_qty > 0), 'Something is already delivered or invoiced. Cancel those first.')
        Object.assign(o, { status: 'cancelled', cancel_reason: note })
      } else if (action === 'close') { need(ctx.lvl('sales') >= 3 || ctx.lvl('crm') >= 3, 'Only a Sales Manager can close an order.'); o.status = 'closed'; o.notes = (o.notes ? o.notes + '\n' : '') + 'Closed: ' + (note || '') }
      else if (action === 'reopen') { need(ctx.lvl('sales') >= 3 || ctx.lvl('crm') >= 3, 'Only a Sales Manager can reopen an order.'); need(o.status === 'closed', 'Only a closed order can be reopened.'); o.status = 'open'; soRefresh(o) }
      else throw new Error('Unknown action ' + action)
      ctx.save()
    },
    async createDC(p) {
      need(ctx.lvl('store') >= 2, 'Only a store user can make a delivery challan.')
      const o = SL().orders.find((x) => x.id === p.so_id); need(o, 'Sales order not found.')
      need(!['closed', 'cancelled'].includes(o.status), `Order ${o.so_no} is ${o.status}.`)
      const st = Number(p.store_id || o.store_id); need(st, 'Choose the store to deliver from.')
      const got = []
      for (const l of p.lines || []) {
        const q = Number(l.qty) || 0; if (q <= 0) continue
        const sl = o.lines.find((x) => x.id === l.line_id); need(sl, 'Line not found on this order.')
        need(sl.delivered_qty + q <= sl.qty, `Cannot deliver more than ordered for ${sl.description} (ordered ${sl.qty}, delivered ${sl.delivered_qty}).`)
        got.push({ sl, q })
      }
      need(got.length, 'Enter the quantity to deliver.')
      const mvLines = got.filter((g) => g.sl.item_id).map((g) => ({ item_id: g.sl.item_id, qty: g.q }))
      let mid = null
      if (mvLines.length) mid = await this.postMove({ type: 'out', store_id: st, party: comp(o.company_id)?.name, reference: o.so_no, project: p.project || null, notes: 'Delivery against ' + o.so_no, move_date: p.dc_date || today(), lines: mvLines })
      SL().seq.dc += 1
      const no = `DC-${today().slice(0, 4)}-${String(SL().seq.dc).padStart(4, '0')}`
      if (mid) db().moves.find((m) => m.id === mid).reference = no + ' / ' + o.so_no
      const d = { id: 'dc' + Date.now(), dc_no: no, so_id: o.id, store_id: st, dc_date: p.dc_date || today(), vehicle_no: p.vehicle_no || null, driver: p.driver || null, received_by: p.received_by || null, move_id: mid,
        status: 'posted', notes: p.notes || null, created_by: ctx.current().id, created_at: new Date().toISOString(), lines: got.map((g, k) => ({ id: k + 1, so_line_id: g.sl.id, qty: g.q })) }
      SL().dcs.push(d)
      got.forEach((g) => (g.sl.delivered_qty += g.q)); soRefresh(o)
      ctx.notifyMod('sales', 2, { type: 'delivered', title: 'Delivered: ' + o.so_no, body: no + ' · ready to invoice', link: '/sales/' + o.id, ref_id: o.id })
      ctx.save(); return d.id
    },
    async cancelDC(id, reason) {
      need(ctx.lvl('store') >= 3, 'Only a Store Manager can cancel a delivery challan.'); need((reason || '').trim(), 'Give a reason.')
      const d = SL().dcs.find((x) => x.id === id); need(d && d.status !== 'cancelled', 'Challan not found or already cancelled.')
      const o = SL().orders.find((x) => x.id === d.so_id)
      d.lines.forEach((dl) => { const sl = o.lines.find((x) => x.id === dl.so_line_id); need(!(sl.item_id && sl.delivered_qty - dl.qty < sl.invoiced_qty), `${sl.description} is already invoiced. Cancel the invoice first.`) })
      if (d.move_id) await this.cancelMove(d.move_id, 'DC cancelled: ' + reason)
      d.lines.forEach((dl) => { o.lines.find((x) => x.id === dl.so_line_id).delivered_qty -= dl.qty })
      Object.assign(d, { status: 'cancelled', cancel_reason: reason }); soRefresh(o); ctx.save()
    },
    listDCs() { return ctx.delay(canSeeSales() ? SL().dcs.map((d) => { const o = SL().orders.find((x) => x.id === d.so_id); return { ...d, so: o && { id: o.id, so_no: o.so_no }, company: o && comp(o.company_id) } }).sort((a, b) => b.created_at.localeCompare(a.created_at)) : []) },
    getDC(id) {
      const d = SL().dcs.find((x) => x.id === id); if (!d || !canSeeSales()) return Promise.reject(new Error('Challan not found'))
      const o = soDec(SL().orders.find((x) => x.id === d.so_id))
      return ctx.delay({ ...d, so: o, company: o.company, lines: d.lines.map((l) => ({ ...l, line: o.lines.find((x) => x.id === l.so_line_id) })), author: who(d.created_by), move: db().moves.find((m) => m.id === d.move_id) || null })
    },
    listInvoices() { return ctx.delay(canSeeInv() ? SL().invoices.map(invDec).sort((a, b) => b.created_at.localeCompare(a.created_at)) : []) },
    getInvoice(id) {
      const i = SL().invoices.find((x) => x.id === id); if (!i || !canSeeInv()) return Promise.reject(new Error('Invoice not found'))
      return ctx.delay({ ...invDec(i), lines: i.lines.map((l) => ({ ...l, amount: r2(l.qty * l.rate), item: item(l.item_id) })),
        receipts: db().cash.receipts.filter((r) => r.invoice_id === id).map((r) => ({ ...r, account: db().cash.accounts.find((a) => a.id === r.account_id) })),
        advances: ctx.lvl('accounts') >= 1 ? db().cash.receipts.filter((r) => r.status === 'posted' && !r.invoice_id && !r.ticket_id && r.company_id === i.company_id) : [] })
    },
    async createInvoice(p) {
      need(ctx.lvl('sales') >= 2 || ctx.lvl('accounts') >= 2 || ctx.lvl('crm') >= 3, 'You do not have permission to make invoices.')
      const d = p.inv_date || today(); need(d <= today(), 'Invoice date cannot be in the future.')
      let o = null, cid, tx, dp
      if (p.so_id) { o = SL().orders.find((x) => x.id === p.so_id); need(o && o.status !== 'cancelled', 'Sales order not found or cancelled.'); cid = o.company_id; tx = o.tax_percent; dp = o.discount_percent }
      else { cid = p.company_id; need(cid, 'Choose the customer.'); tx = Number(p.tax_percent ?? SS().tax_percent); dp = Number(p.discount_percent) || 0 }
      const lines = []
      for (const l of p.lines || []) {
        const q = Number(l.qty) || 0; if (q <= 0) continue
        if (o) {
          const sl = o.lines.find((x) => x.id === l.line_id); need(sl, 'Line not found on this order.')
          if (sl.item_id) need(sl.invoiced_qty + q <= sl.delivered_qty, `Cannot invoice more than delivered for ${sl.description} (delivered ${sl.delivered_qty}, invoiced ${sl.invoiced_qty}).`)
          else need(sl.invoiced_qty + q <= sl.qty, `Cannot invoice more than ordered for ${sl.description} (ordered ${sl.qty}, invoiced ${sl.invoiced_qty}).`)
          lines.push({ sl, so_line_id: sl.id, item_id: sl.item_id, description: sl.description, unit: sl.unit, qty: q, rate: sl.rate })
        } else {
          const it = item(l.item_id), ds = (l.description || '').trim() || it?.name; need(ds, 'Every line needs a description.')
          lines.push({ so_line_id: null, item_id: it?.id || null, description: ds, unit: l.unit || it?.unit || 'job', qty: q, rate: Number(l.rate) || 0 })
        }
      }
      need(lines.length, 'Enter the quantity to invoice.')
      lines.forEach((l) => { if (l.sl) l.sl.invoiced_qty += l.qty })
      SL().seq.si += 1
      const t = totals(lines, dp, tx)
      const inv = { id: 'si' + Date.now(), inv_no: `SI-${d.slice(0, 4)}-${String(SL().seq.si).padStart(4, '0')}`, so_id: o?.id || null, company_id: cid, inv_date: d,
        due_date: p.due_date || iso(new Date(new Date(d + 'T00:00:00Z').getTime() + Number(SS().due_days || 30) * 86400000)), tax_percent: tx, discount_percent: dp, ...t, status: 'unpaid', notes: p.notes || null,
        project_id: p.project_id || null, milestone_id: p.milestone_id || null, created_by: ctx.current().id, created_at: new Date().toISOString(),
        lines: lines.map(({ sl, ...l }, k) => ({ id: Date.now() + k, sort: k + 1, ...l })) }
      SL().invoices.push(inv)
      if (o) soRefresh(o)
      ctx.notifyMod('accounts', 2, { type: 'invoice', title: 'Invoice made: ' + inv.inv_no, body: `${comp(cid)?.name} · Rs ${nf(inv.total)}`, link: '/invoices/' + inv.id, ref_id: inv.id })
      ctx.save(); return inv.id
    },
    async cancelInvoice(id, reason) {
      need(ctx.lvl('accounts') >= 3 || ctx.lvl('sales') >= 3, 'Only an Accounts or Sales Manager can cancel an invoice.'); need((reason || '').trim(), 'Give a reason.')
      const i = SL().invoices.find((x) => x.id === id); need(i && i.status !== 'cancelled', 'Invoice not found or already cancelled.')
      need(!db().cash.receipts.some((r) => r.invoice_id === id && r.status === 'posted'), 'Payments are received on this invoice. Cancel or move them first.')
      const o = SL().orders.find((x) => x.id === i.so_id)
      if (o) i.lines.forEach((l) => { const sl = o.lines.find((x) => x.id === l.so_line_id); if (sl) sl.invoiced_qty -= l.qty })
      Object.assign(i, { status: 'cancelled', cancel_reason: reason }); if (o) soRefresh(o)
      if (i.milestone_id) { const m = (E().proj?.milestones || []).find((x) => x.id === i.milestone_id); if (m) m.invoice_id = null }
      ctx.save()
    },
    async receiveInvoicePayment(p) {
      need(ctx.lvl('accounts') >= 2, 'Only the cashier / accounts can receive payments.')
      const i = SL().invoices.find((x) => x.id === p.invoice_id); need(i && i.status !== 'cancelled', 'Invoice not found or cancelled.')
      const amt = Number(p.amount); need(amt > 0, 'Amount must be more than 0.')
      const bal = r2(i.total - invPaid(i.id)); need(amt <= bal, `Amount is more than the balance of ${i.inv_no} (Rs ${bal.toLocaleString('en-US')}).`)
      const acc = db().cash.accounts.find((a) => a.id === Number(p.account_id))
      need(!((p.mode || 'cash') !== 'cash' && acc?.kind === 'cash'), 'Cheque / bank / online payments must go to a bank account.')
      const d = p.receipt_date || today(), pty = comp(i.company_id)?.name
      const C = db().cash; C.seq.rcv += 1
      const no = `RCV-${d.slice(0, 4)}-${String(C.seq.rcv).padStart(4, '0')}`, id = 'rc' + Date.now()
      try { ctx.cashPost(Number(p.account_id), d, amt, 'receipt', id, no, pty, 'Payment for ' + i.inv_no) } catch (e) { C.seq.rcv -= 1; throw e }
      C.receipts.push({ id, receipt_no: no, receipt_date: d, account_id: Number(p.account_id), company_id: i.company_id, quotation_id: null, invoice_id: i.id, received_from: pty, amount: amt, mode: p.mode || 'cash',
        instrument_no: p.instrument_no || null, purpose: 'Invoice payment', notes: p.notes || null, status: 'posted', created_by: ctx.current().id, created_at: new Date().toISOString() })
      ctx.save(); return id
    },
    async applyReceipt(rid, iid) {
      need(ctx.lvl('accounts') >= 2, 'Only accounts can apply advances.')
      const r = db().cash.receipts.find((x) => x.id === rid), i = SL().invoices.find((x) => x.id === iid)
      need(r && r.status === 'posted', 'Receipt not found or cancelled.'); need(!r.invoice_id, `Receipt ${r.receipt_no} is already applied to an invoice.`)
      need(i && i.status !== 'cancelled', 'Invoice not found or cancelled.'); need(r.company_id === i.company_id, 'The receipt and the invoice are for different customers.')
      const bal = r2(i.total - invPaid(i.id)); need(r.amount <= bal, `The advance (Rs ${nf(r.amount)}) is more than the invoice balance (Rs ${nf(bal)}).`)
      r.invoice_id = iid; ctx.save()
    },
    salesReceivables() {
      if (!(ctx.lvl('accounts') >= 1 || ctx.lvl('sales') >= 1 || ctx.lvl('crm') >= 3)) return ctx.delay([])
      return ctx.delay(SL().invoices.map(invDec).filter((i) => ['unpaid', 'partial'].includes(i.status)).map((i) => ({ invoice_id: i.id, inv_no: i.inv_no, company_id: i.company_id, company: i.company?.name,
        inv_date: i.inv_date, due_date: i.due_date, total: i.total, paid: i.paid, balance: i.balance, days_overdue: Math.max(diffDays(today(), i.due_date), 0), status: i.status })).sort((a, b) => a.due_date.localeCompare(b.due_date)))
    },
    unappliedReceipts() {
      if (ctx.lvl('accounts') < 1) return ctx.delay([])
      return ctx.delay(db().cash.receipts.filter((r) => r.status === 'posted' && !r.invoice_id && !r.ticket_id && r.company_id).map((r) => ({ receipt_id: r.id, receipt_no: r.receipt_no, receipt_date: r.receipt_date, company_id: r.company_id, company: comp(r.company_id)?.name || r.received_from, amount: r.amount, purpose: r.purpose })))
    },
    // ================= IMPORT =================
    importLookups() {
      return ctx.delay({ hs: I().hs, agents: I().agents, settings: S() })
    },
    async saveImportSettings(v) { need(ctx.lvl('import') >= 4, 'Only an Import Admin or Master Admin can change import settings.'); db().settings.import = { ...v }; ctx.save() },
    async saveHsCode(p) {
      need(ctx.lvl('import') >= 2, 'Only the import officer can edit HS codes.')
      need((p.code || '').trim() && (p.description || '').trim(), 'Enter the HS code and description.')
      const n = (k, d) => (p[k] === '' || p[k] == null ? d : Number(p[k]))
      const row = { code: p.code.trim(), description: p.description.trim(), cd: n('cd', 0), acd: n('acd', 0), rd: n('rd', 0), st: n('st', 18), wht: n('wht', 6), note: p.note || null }
      if (p.id) Object.assign(I().hs.find((h) => h.id === p.id), row, { active: p.active ?? true })
      else { need(!I().hs.some((h) => h.code === row.code), 'This HS code already exists.'); I().hs.push({ id: Math.max(0, ...I().hs.map((h) => h.id)) + 1, active: true, ...row }) }
      ctx.save()
    },
    async saveAgent(p) {
      need(ctx.lvl('import') >= 2, 'Only the import officer can edit clearing agents.')
      need((p.name || '').trim(), 'Enter the agent name.')
      const row = { name: p.name.trim(), license_no: p.license_no || null, contact_person: p.contact_person || null, phone: p.phone || null, email: p.email || null,
        rate_per_gd: p.rate_per_gd ? Number(p.rate_per_gd) : null, rate_per_container: p.rate_per_container ? Number(p.rate_per_container) : null, notes: p.notes || null }
      if (p.id) Object.assign(I().agents.find((a) => a.id === p.id), row, { active: p.active ?? true })
      else I().agents.push({ id: Math.max(0, ...I().agents.map((a) => a.id)) + 1, active: true, ...row })
      ctx.save()
    },
    listImports() {
      if (!canImp() && ctx.lvl('store') < 1) return ctx.delay([])
      return ctx.delay(I().files.filter((f) => canImp() || ['cleared', 'received', 'closed'].includes(f.status)).map(decorate).sort((a, b) => b.created_at.localeCompare(a.created_at)))
    },
    getImport(id) {
      const f = I().files.find((x) => x.id === id)
      if (!f || (!canImp() && !(ctx.lvl('store') >= 1 && ['cleared', 'received', 'closed'].includes(f.status)))) return Promise.reject(new Error('Import file not found'))
      return ctx.delay({ ...decorate(f), lines: I().lines.filter((l) => l.import_id === id).sort((a, b) => a.sort - b.sort).map((l) => ({ ...l, item: item(l.item_id), hs: I().hs.find((h) => h.id === l.hs_code_id) || null })),
        costs: canImp() ? I().costs.filter((c) => c.import_id === id).map((c) => ({ ...c, account: db().cash.accounts.find((a) => a.id === c.account_id) || null })) : [],
        log: I().log.filter((x) => x.import_id === id).map((x) => ({ ...x, who: who(x.by_user) })).reverse(),
        receipts: I().receipts.filter((x) => x.import_id === id).map((r) => ({ ...r, move: db().moves.find((m) => m.id === r.move_id) || null })) })
    },
    async saveImport(p) {
      need(ctx.lvl('import') >= 2, 'Only the import officer can create or edit import files.')
      const s = sup(p.supplier_id); need(s, 'Choose the foreign supplier.')
      need(Number(p.fx_rate) > 0, `Enter the exchange rate (PKR per 1 ${p.currency || 'USD'}).`)
      let po = null
      if (p.po_id) {
        po = db().pur.pos.find((x) => x.id === p.po_id)
        need(po && po.supplier_id === s.id, 'This PO does not belong to the supplier.')
        need(['approved', 'sent', 'partial'].includes(po.status), `Only an approved PO can be imported (this one is ${po?.status}).`)
      }
      const hdr = { supplier_id: s.id, po_id: po?.id || null, currency: (p.currency || 'USD').toUpperCase(), fx_rate: Number(p.fx_rate), incoterm: p.incoterm || 'FOB', pi_no: p.pi_no || null, pi_date: p.pi_date || null,
        ready_date: p.ready_date || null, ship_mode: p.ship_mode || 'sea', store_id: p.store_id ? Number(p.store_id) : null, agent_id: p.agent_id ? Number(p.agent_id) : null, notes: p.notes || null }
      let f
      if (!p.id) {
        I().seq += 1
        f = { id: 'imp' + Date.now(), imp_no: `IMP-${today().slice(0, 4)}-${String(I().seq).padStart(4, '0')}`, pay_mode: 'tt', lc_no: null, lc_bank: null, lc_open_date: null, lc_expiry: null, tt_date: null, vessel: null, bl_no: null,
          container_no: null, etd: null, eta: null, arrival_date: null, free_days: null, gd_no: null, gd_date: null, cleared_date: null, status: 'pi', cancel_reason: null, created_by: ctx.current().id, created_at: new Date().toISOString(), ...hdr }
      } else {
        f = I().files.find((x) => x.id === p.id); need(f, 'Import file not found.')
        need(!['received', 'closed', 'cancelled'].includes(f.status), `Import ${f.imp_no} is ${f.status} and cannot be edited.`)
      }
      let lines = null
      if (p.lines) {
        need(['pi', 'payment'].includes(f.status), `Items are locked after shipment (status ${f.status}).`)
        lines = p.lines.filter((l) => Number(l.qty) > 0).map((l, k) => ({ id: Math.max(0, ...I().lines.map((x) => x.id)) + 1 + k, import_id: f.id, sort: k + 1, item_id: l.item_id, description: l.description || null,
          hs_code_id: l.hs_code_id ? Number(l.hs_code_id) : item(l.item_id)?.hs_code_id || null, qty: Number(l.qty), fc_rate: Number(l.fc_rate) || 0, received_qty: 0, landed_rate: null }))
        need(lines.every((l) => item(l.item_id)), 'Choose an item on every line.')
      } else if (po && !I().lines.some((l) => l.import_id === f.id)) {
        lines = po.lines.filter((l) => l.qty > l.received_qty).map((l, k) => ({ id: Math.max(0, ...I().lines.map((x) => x.id)) + 1 + k, import_id: f.id, sort: k + 1, item_id: l.item_id, description: l.description,
          hs_code_id: item(l.item_id)?.hs_code_id || null, qty: l.qty - l.received_qty, fc_rate: Math.round((l.rate / hdr.fx_rate) * 10000) / 10000, received_qty: 0, landed_rate: null }))
      }
      need((lines || I().lines.filter((l) => l.import_id === f.id)).length > 0, 'Add at least one item with quantity.')
      if (!p.id) { I().files.push(f); ilog(f.id, 'created', f.pi_no ? 'PI ' + f.pi_no : null) } else Object.assign(f, hdr)
      if (lines) { I().lines = I().lines.filter((l) => l.import_id !== f.id).concat(lines) }
      ctx.save(); return f.id
    },
    async importAction(id, action, p = {}) {
      need(ctx.lvl('import') >= 2, 'Only the import officer can update import files.')
      const f = I().files.find((x) => x.id === id); need(f, 'Import file not found.')
      let msg
      if (action === 'note') { need((p.note || '').trim(), 'Write the note.'); ilog(id, 'note', p.note.trim()); ctx.save(); return f.status }
      if (action === 'payment') {
        need(['pi', 'payment'].includes(f.status), `Payment terms can be set before shipment only (status ${f.status}).`)
        if ((p.pay_mode || 'tt') === 'lc') need((p.lc_no || '').trim() && p.lc_expiry, 'Enter the LC number and LC expiry date.')
        Object.assign(f, { pay_mode: p.pay_mode || 'tt', lc_no: p.lc_no || null, lc_bank: p.lc_bank || null, lc_open_date: p.lc_open_date || null, lc_expiry: p.lc_expiry || null, tt_date: p.tt_date || null,
          fx_rate: Number(p.fx_rate) || f.fx_rate, status: 'payment' })
        msg = (p.pay_mode || 'tt') === 'lc' ? `LC ${p.lc_no} opened, expiry ${p.lc_expiry}` : (p.pay_mode || 'tt').toUpperCase() + ' payment terms set'
      } else if (action === 'ship') {
        need(['pi', 'payment'].includes(f.status), `Shipment can be entered once (status ${f.status}).`)
        need((p.bl_no || '').trim() && p.eta, 'Enter the B/L or AWB number and the ETA.')
        Object.assign(f, { bl_no: p.bl_no.trim(), vessel: p.vessel || null, container_no: p.container_no || null, etd: p.etd || null, eta: p.eta, ship_mode: p.ship_mode || f.ship_mode, status: 'shipped' })
        msg = `Shipped · ${p.bl_no} · ETA ${p.eta}`
      } else if (action === 'arrive') {
        need(f.status === 'shipped', `Mark as shipped first (status ${f.status}).`)
        Object.assign(f, { arrival_date: p.arrival_date || today(), free_days: Number(p.free_days) || Number(S().default_free_days) || 7, agent_id: p.agent_id ? Number(p.agent_id) : f.agent_id, status: 'arrived' })
        msg = 'Arrived at port'
      } else if (action === 'clear') {
        need(f.status === 'arrived', `The shipment must arrive at port first (status ${f.status}).`)
        need((p.gd_no || '').trim(), 'Enter the GD number.')
        need(p.store_id || f.store_id, 'Choose the store where the goods will be received.')
        Object.assign(f, { gd_no: p.gd_no.trim(), gd_date: p.gd_date || today(), cleared_date: p.cleared_date || today(), store_id: p.store_id ? Number(p.store_id) : f.store_id, status: 'cleared' })
        msg = 'Cleared from customs · GD ' + p.gd_no
        ctx.notifyMod('store', 2, { type: 'import_cleared', title: 'Import cleared: ' + f.imp_no, body: `Goods are on the way to the store. Receive them against ${f.imp_no}.`, link: '/import/' + id, ref_id: id })
      } else if (action === 'close') {
        need(ctx.lvl('import') >= 3, 'Only the Import Manager can close a file.')
        need(['received', 'cleared'].includes(f.status), `Only a received file can be closed (status ${f.status}).`)
        need(!I().costs.some((c) => c.import_id === id && c.status === 'unpaid'), 'Some costs are still unpaid. Pay or cancel them first.')
        f.status = 'closed'; msg = p.note || 'File closed'
      } else if (action === 'cancel') {
        need(ctx.lvl('import') >= 3, 'Only the Import Manager can cancel a file.')
        need((p.note || '').trim(), 'Give a reason.')
        need(!I().costs.some((c) => c.import_id === id && c.status === 'paid'), 'Payments are posted on this file. Cancel them first.')
        need(!I().lines.some((l) => l.import_id === id && l.received_qty > 0), 'Goods are already received on this file.')
        Object.assign(f, { status: 'cancelled', cancel_reason: p.note })
        I().costs.filter((c) => c.import_id === id && c.status === 'unpaid').forEach((c) => Object.assign(c, { status: 'cancelled', cancel_reason: 'File cancelled' }))
        msg = p.note
      } else throw new Error('Unknown action ' + action)
      ilog(id, action, msg); ctx.save(); return f.status
    },
    async addImportCost(p) {
      need(ctx.lvl('import') >= 2 || ctx.lvl('accounts') >= 2, 'You do not have permission to add import costs.')
      const f = I().files.find((x) => x.id === p.import_id)
      need(f && !['closed', 'cancelled'].includes(f.status), 'Import file not found, closed or cancelled.')
      need(Number(p.amount) > 0, 'Amount must be more than 0.')
      const c = { id: 'ic' + Date.now(), import_id: f.id, head: p.head, amount: Number(p.amount), fc_amount: p.fc_amount ? Number(p.fc_amount) : null, claimable: p.claimable ?? ['sales_tax', 'income_tax'].includes(p.head),
        paid_to: p.paid_to || null, ref_no: p.ref_no || null, cost_date: p.cost_date || today(), account_id: null, status: 'unpaid', notes: p.notes || null, created_by: ctx.current().id, created_at: new Date().toISOString() }
      if (p.account_id) { // validate payment first so a failed payment adds nothing
        const tmp = I().costs.length; I().costs.push(c)
        try { payCost(c, p.account_id, c.cost_date, p.instrument_no) } catch (e) { I().costs.splice(tmp, 1); throw e }
      } else {
        I().costs.push(c)
        if (DUTY_HEADS.includes(c.head)) ctx.notifyMod('accounts', 2, { type: 'duty_due', title: 'Duty payment due: ' + f.imp_no, body: `${impHead(c.head)} Rs ${nf(c.amount)}${c.ref_no ? ' · PSID ' + c.ref_no : ''}`, link: '/import/' + f.id, ref_id: f.id })
      }
      ilog(f.id, 'cost', impHead(c.head) + ' Rs ' + nf(c.amount))
      ctx.save(); return c.id
    },
    async payImportCost(id, acc, d, instr) { payCost(I().costs.find((c) => c.id === id), acc, d, instr); ctx.save() },
    async cancelImportCost(id, reason) {
      need((reason || '').trim(), 'Give a reason.')
      const c = I().costs.find((x) => x.id === id); need(c && c.status !== 'cancelled', 'Cost not found or already cancelled.')
      const f = I().files.find((x) => x.id === c.import_id)
      if (c.status === 'paid') {
        need(ctx.lvl('accounts') >= 3, 'Only an Accounts Manager can cancel a paid cost.')
        ctx.cashPost(c.account_id, today(), c.amount, 'reversal', c.id, f.imp_no, c.paid_to, 'Cancelled: ' + reason)
      } else need(ctx.lvl('import') >= 2 || ctx.lvl('accounts') >= 2, 'You do not have permission.')
      Object.assign(c, { status: 'cancelled', cancel_reason: reason })
      ilog(f.id, 'cost_cancelled', impHead(c.head) + ': ' + reason); ctx.save()
    },
    importDuty(id) {
      const f = I().files.find((x) => x.id === id); if (!f || !canImp()) return ctx.delay([])
      const ls = I().lines.filter((l) => l.import_id === id).sort((a, b) => a.sort - b.sort)
      const val = (l) => l.qty * l.fc_rate * f.fx_rate, tot = ls.reduce((a, l) => a + val(l), 0)
      const fi = I().costs.filter((c) => c.import_id === id && c.status !== 'cancelled' && ['freight', 'insurance'].includes(c.head)).reduce((a, c) => a + c.amount, 0)
      const lc = Number(S().landing_charge_percent ?? 1)
      return ctx.delay(ls.map((l) => {
        const h = I().hs.find((x) => x.id === l.hs_code_id) || { cd: 0, acd: 0, rd: 0, st: 0, wht: 0 }
        const av = r2((val(l) + (tot > 0 ? (fi * val(l)) / tot : 0)) * (1 + lc / 100)), dut = (h.cd + h.acd + h.rd) / 100
        return { line_id: l.id, item: item(l.item_id)?.name, hs_code: h.code || null, assessable: av, cd: r2((av * h.cd) / 100), acd: r2((av * h.acd) / 100), rd: r2((av * h.rd) / 100),
          sales_tax: r2(av * (1 + dut) * h.st / 100), income_tax: r2(av * (1 + dut) * (1 + h.st / 100) * h.wht / 100) }
      }))
    },
    importLanded(id) { return ctx.delay(canImp() || ctx.lvl('store') >= 3 ? landed(id) : []) },
    async receiveImport(id, lines, notes) {
      need(ctx.lvl('store') >= 2, 'Only a store user can receive goods.')
      const f = I().files.find((x) => x.id === id); need(f, 'Import file not found.')
      need(['cleared', 'received'].includes(f.status), `Goods can be received after customs clearing (status ${f.status}).`)
      const L = landed(id), got = []
      for (const l of lines) {
        const q = Number(l.qty) || 0; if (q <= 0) continue
        const il = I().lines.find((x) => x.id === l.line_id && x.import_id === id); need(il, 'Line not found on this import.')
        need(il.received_qty + q <= il.qty, `Cannot receive more than imported for ${item(il.item_id)?.name} (imported ${il.qty}, already received ${il.received_qty}).`)
        got.push({ il, q, rate: L.find((x) => x.line_id === il.id).landed_rate })
      }
      need(got.length, 'Enter the quantity received.')
      const mid = await this.postMove({ type: 'in', store_id: f.store_id, party: sup(f.supplier_id)?.name, reference: f.imp_no + (f.gd_no ? ' / GD ' + f.gd_no : ''), notes: notes || 'Import received at landed cost',
        lines: got.map((g) => ({ item_id: g.il.item_id, qty: g.q, rate: g.rate })) })
      got.forEach((g) => { g.il.received_qty += g.q; g.il.landed_rate = g.rate; const it = item(g.il.item_id); if (it) it.purchase_rate = g.rate })
      I().receipts.push({ id: I().receipts.length + 1, import_id: id, move_id: mid, lines: got.map((g) => ({ line_id: g.il.id, qty: g.q, rate: g.rate })), received_by: ctx.current().id, received_at: new Date().toISOString() })
      if (f.po_id) {
        const po = db().pur.pos.find((x) => x.id === f.po_id)
        got.forEach((g) => { const pl = po.lines.find((x) => x.item_id === g.il.item_id); if (pl) pl.received_qty = Math.min(pl.qty, pl.received_qty + g.q) })
        if (['approved', 'sent', 'partial'].includes(po.status)) po.status = po.lines.some((x) => x.received_qty < x.qty) ? 'partial' : 'received'
      }
      if (!I().lines.some((l) => l.import_id === id && l.received_qty < l.qty)) f.status = 'received'
      const mn = db().moves.find((m) => m.id === mid)?.move_no
      ilog(id, 'received', mn)
      ctx.notifyMod('import', 2, { type: 'import_received', title: 'Import received: ' + f.imp_no, body: mn, link: '/import/' + id, ref_id: id })
      ctx.save(); return mid
    },
    listTextileJobs() { return ctx.delay((E().textile?.jobs || []).slice().sort((a,b) => String(b.created_at).localeCompare(String(a.created_at)))) },
    listDyeBatches() { return ctx.delay((E().textile?.batches || []).slice().sort((a,b) => String(b.created_at).localeCompare(String(a.created_at)))) },
    listTextileQc() { return ctx.delay((E().textile?.qc || []).slice().sort((a,b) => String(b.inspection_date).localeCompare(String(a.inspection_date)))) },
    async saveTextileJob(p) {
      const T = E().textile ||= { jobs: [], batches: [], qc: [], seq: 1 }
      need(ctx.lvl('store') >= 2, 'Textile job-card entry requires Store access.')
      const id = 'tj-' + T.seq++
      T.jobs.push({ ...p, id, job_no: 'ZK-JOB-' + String(id.split('-').pop()).padStart(5,'0'), stage: 'Received', created_at: new Date().toISOString() })
      ctx.save(); return id
    },
    async updateTextileJobStage(id, stage) { const T = E().textile ||= { jobs: [], batches: [], qc: [], seq: 1 }; need(ctx.lvl('store') >= 2, 'Textile update requires Store access.'); const j = T.jobs.find(x => String(x.id) === String(id)); need(j, 'Job card not found.'); j.stage = stage; ctx.save() },
    async saveDyeBatch(p) {
      const T = E().textile ||= { jobs: [], batches: [], qc: [], seq: 1 }
      need(ctx.lvl('store') >= 2, 'Dye batch entry requires Store access.')
      const id = 'db-' + T.seq++
      T.batches.push({ ...p, id, created_at: new Date().toISOString() })
      ctx.save(); return id
    },
    async saveTextileQc(p) {
      const T = E().textile ||= { jobs: [], batches: [], qc: [], seq: 1 }
      need(ctx.lvl('store') >= 2, 'QC entry requires Store access.')
      T.qc.push({ ...p, id: 'qc-' + T.seq++, created_at: new Date().toISOString() })
      ctx.save(); return true
    },
    importAlerts() { return ctx.delay(alerts()) },
    async notifyImportAlerts() {
      const sent = (E().alertSent ||= {}), t = today(); let n = 0
      alerts().forEach((a) => {
        const k = `imp:${a.kind}:${a.import_id}:${t}`; if (sent[k]) return; sent[k] = 1; n += 1
        const body = ['lc_expiry', 'eta', 'free_days'].includes(a.kind) ? `${a.days} day(s) left · ${fmtD(a.due)}` : fmtD(a.due)
        const n0 = { type: 'import_alert', title: a.imp_no + ': ' + a.title, body, link: '/import/' + a.import_id, ref_id: a.import_id }
        ctx.notifyMod(a.kind === 'duty_due' ? 'accounts' : 'import', 2, n0)
        if (ctx.current()) ctx.notify(ctx.current().id, n0)
      })
      ctx.save(); return n
    },
  }
}
