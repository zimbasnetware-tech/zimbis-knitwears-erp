import { createClient } from '@supabase/supabase-js'
import { normPhone } from '../lib/util'

const LEAD_SELECT =
  '*, contact:contacts(id,full_name,mobile,whatsapp,email,designation), company:companies(id,name,city,is_client), assignee:profiles!leads_assigned_to_fkey(id,full_name)'

const QUOTE_SELECT =
  '*, lead:leads(id,lead_no,title,assigned_to,status), company:companies(id,name,city,area,street,house_no,ntn,phone,email), contact:contacts(id,full_name,mobile,designation,email), author:profiles!quotations_created_by_fkey(full_name), approver:profiles!quotations_approved_by_fkey(full_name)'

const LV = { view: 1, user: 2, manager: 3, admin: 4 }
export const MODULES = ['crm', 'store', 'purchase', 'import', 'sales', 'hr', 'payroll', 'service', 'accounts', 'projects', 'reports', 'cms', 'assets']
export function toAccess(prof, rows) {
  const a = {}
  MODULES.forEach((m) => (a[m] = prof.is_master ? 4 : 0))
  if (!prof.is_master) rows.forEach((r) => (a[r.module] = LV[r.level] || 0))
  return a
}

function ok({ data, error }) {
  if (error) throw new Error(error.message)
  return data
}

export function createSupabaseApi(url, key) {
  const sb = createClient(url, key)

  async function me() {
    const { data } = await sb.auth.getUser()
    if (!data?.user) return null
    const prof = ok(await sb.from('profiles').select('*').eq('id', data.user.id).single())
    const acc = ok(await sb.from('user_access').select('module,level,store_ids').eq('user_id', data.user.id))
    const emp = (await sb.from('employees').select('id').eq('profile_id', data.user.id).maybeSingle()).data
    return { ...prof, email: data.user.email, access: toAccess(prof, acc), employee_id: emp?.id || null }
  }

  return {
    demo: false,
    me,
    async signIn(email, password) {
      ok(await sb.auth.signInWithPassword({ email, password }))
      return me()
    },
    async signOut() { await sb.auth.signOut() },
    async signUp(fullName, email, password) {
      const emailRedirectTo = window.location.origin + window.location.pathname
      const r = ok(await sb.auth.signUp({ email, password, options: { data: { full_name: fullName }, emailRedirectTo } }))
      // Supabase hides "already registered" — an empty identities list means the email exists
      if (r?.user && Array.isArray(r.user.identities) && r.user.identities.length === 0) throw new Error('An account with this email already exists. Use Login or Forgot password.')
      return { needsConfirm: !r.session }
    },
    async sendPasswordReset(email) {
      const redirectTo = window.location.origin + window.location.pathname
      ok(await sb.auth.resetPasswordForEmail(email, { redirectTo }))
    },
    async setNewPassword(password) {
      ok(await sb.auth.updateUser({ password }))
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange(() => cb())
      return () => data.subscription.unsubscribe()
    },

    async lookups() {
      const [stages, sources, categories, users, stores, itemCats] = await Promise.all([
        sb.from('pipeline_stages').select('*').order('sort'),
        sb.from('lead_sources').select('*').eq('active', true).order('id'),
        sb.from('product_categories').select('*').eq('active', true).order('id'),
        sb.from('profiles').select('id,full_name,role,active').eq('active', true).order('full_name'),
        sb.from('stores').select('*').order('id'),
        sb.from('item_categories').select('*').eq('active', true).order('name'),
      ])
      return { stages: ok(stages), sources: ok(sources), categories: ok(categories), users: ok(users), stores: ok(stores), itemCats: ok(itemCats) }
    },

    async listLeads() {
      return ok(await sb.from('leads').select(LEAD_SELECT).order('created_at', { ascending: false }))
    },
    async getLead(id) {
      const lead = ok(await sb.from('leads').select(LEAD_SELECT + ', company_full:companies(*)').eq('id', id).single())
      const acts = ok(
        await sb.from('lead_activities').select('*, author:profiles!lead_activities_created_by_fkey(full_name)')
          .eq('lead_id', id).order('created_at', { ascending: false }),
      )
      return { ...lead, activities: acts }
    },
    async findContactByPhone(phone) {
      const n = normPhone(phone)
      if (n.length < 10) return null
      const rows = ok(await sb.from('contacts').select('*, company:companies(id,name)').eq('mobile_norm', n).limit(1))
      return rows[0] || null
    },
    async createLead({ contact, company, lead, firstFollowup }) {
      let companyId = company?.id || null
      if (!companyId && company?.name) {
        companyId = ok(await sb.from('companies').insert({
          name: company.name, type: company.type || null, house_no: contact.house_no, street: contact.street,
          area: contact.area, city: contact.city,
        }).select('id').single()).id
      }
      let contactId = contact?.id || null
      if (!contactId && contact?.full_name) {
        contactId = ok(await sb.from('contacts').insert({
          company_id: companyId, full_name: contact.full_name, designation: contact.designation || null,
          mobile: contact.mobile || null, whatsapp: contact.whatsapp || null, email: contact.email || null,
          house_no: contact.house_no || null, street: contact.street || null, area: contact.area || null, city: contact.city || null,
        }).select('id').single()).id
      }
      const row = ok(await sb.from('leads').insert({ ...lead, company_id: companyId, contact_id: contactId }).select('id').single())
      if (firstFollowup) {
        ok(await sb.from('lead_activities').insert({ lead_id: row.id, type: 'followup', summary: 'First follow-up', due_at: firstFollowup, done: false }))
      }
      return row.id
    },
    async updateLead(id, patch) {
      ok(await sb.from('leads').update(patch).eq('id', id))
    },
    async addActivity(leadId, a) {
      ok(await sb.from('lead_activities').insert({ lead_id: leadId, ...a, done_at: a.done ? new Date().toISOString() : null }))
    },
    async completeActivity(id, outcome) {
      ok(await sb.from('lead_activities').update({ done: true, done_at: new Date().toISOString(), outcome: outcome || null }).eq('id', id))
    },
    async listFollowups() {
      return ok(
        await sb.from('lead_activities')
          .select('*, lead:leads(id,lead_no,title,priority,status,assignee:profiles!leads_assigned_to_fkey(full_name), contact:contacts(full_name,mobile))')
          .eq('done', false).not('due_at', 'is', null).order('due_at'),
      ).filter((a) => a.lead && a.lead.status === 'open')
    },
    // ---- Master Admin: users + access ----
    async listUsersAccess() {
      const [p, a] = await Promise.all([
        sb.from('profiles').select('*').order('full_name'),
        sb.from('user_access').select('*'),
      ])
      const acc = ok(a)
      return ok(p).map((u) => ({ ...u, rows: acc.filter((r) => r.user_id === u.id) }))
    },
    async setAccess(userId, module, level) {
      if (!level) ok(await sb.from('user_access').delete().eq('user_id', userId).eq('module', module))
      else ok(await sb.from('user_access').upsert({ user_id: userId, module, level }))
    },
    async decideUser(id, approve) {
      ok(await sb.rpc('decide_user', { target: id, approve }))
    },
    async inviteUser({ full_name, email, access }) {
      const { data, error } = await sb.functions.invoke('admin-users', {
        body: { action: 'invite', full_name, email, access, redirectTo: window.location.origin + window.location.pathname },
      })
      if (error) {
        let m = error.message
        try { m = (await error.context.json()).error || m } catch { /* */ }
        throw new Error(m)
      }
      return data
    },
    async listNotifications() {
      return ok(await sb.from('notifications').select('*, from:profiles!notifications_sender_fkey(full_name)').order('created_at', { ascending: false }).limit(80))
    },
    async markNotificationsRead(ids) {
      let q = sb.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null)
      if (ids) q = q.in('id', ids)
      ok(await q)
    },
    async updateProfile(id, patch) {
      ok(await sb.from('profiles').update(patch).eq('id', id))
    },

    // ---- Zimbis textile operations ----
    async listTextileJobs() { return ok(await sb.from('textile_job_cards').select('*').order('created_at', { ascending: false }).limit(1000)) },
    async listDyeBatches() { return ok(await sb.from('textile_dye_batches').select('*').order('created_at', { ascending: false }).limit(1000)) },
    async listTextileQc() { return ok(await sb.from('textile_qc_inspections').select('*').order('inspection_date', { ascending: false }).limit(1000)) },
    async saveTextileJob(p) { return ok(await sb.from('textile_job_cards').insert(p).select('id').single()).id },
    async updateTextileJobStage(id, stage) { ok(await sb.from('textile_job_cards').update({ stage }).eq('id', id)) },
    async saveDyeBatch(p) { return ok(await sb.from('textile_dye_batches').insert({ ...p, job_id: p.job_id || null }).select('id').single()).id },
    async saveTextileQc(p) { return ok(await sb.from('textile_qc_inspections').insert({ ...p, job_id: p.job_id || null, batch_id: p.batch_id || null }).select('id').single()).id },

    // ---- Items (saman) ----
    async listItems() {
      return ok(await sb.from('items').select('*').order('name'))
    },
    async saveItem(item) {
      const { id, ...rest } = item
      if (id) ok(await sb.from('items').update(rest).eq('id', id))
      else return ok(await sb.from('items').insert(rest).select('id').single()).id
      return id
    },
    async uploadPhoto(file) {
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase()
      const path = `${new Date().getFullYear()}/${crypto.randomUUID()}.${ext}`
      const { error } = await sb.storage.from('item-photos').upload(path, file, { contentType: file.type, upsert: false })
      if (error) throw new Error(error.message)
      return sb.storage.from('item-photos').getPublicUrl(path).data.publicUrl
    },

    // ---- Store: stock + movements + gate passes ----
    async listStock() {
      const [it, bal] = await Promise.all([
        sb.from('items').select('id,item_code,name,unit,min_level,category_id,photo_url,active,rack').order('name'),
        sb.from('stock_balance').select('*'),
      ])
      return { items: ok(it), balances: ok(bal) }
    },
    async itemLedger(itemId) {
      return ok(await sb.from('stock_ledger')
        .select('id,qty,store_id,at,reversal,rate, move:stock_moves(id,move_no,type,party,reference,move_date,status)')
        .eq('item_id', itemId).order('at', { ascending: false }).limit(300))
    },
    async listMoves() {
      return ok(await sb.from('stock_moves')
        .select('*, lines:stock_move_lines(id,qty,rate,remarks,item_id, item:items(name,unit,item_code)), author:profiles!stock_moves_created_by_fkey(full_name)')
        .order('created_at', { ascending: false }).limit(300))
    },
    async postMove(p) {
      return ok(await sb.rpc('post_stock_move', { p }))
    },
    async cancelMove(id, reason) {
      ok(await sb.rpc('cancel_stock_move', { mid: id, reason }))
    },
    async listGatePasses() {
      return ok(await sb.from('gate_passes')
        .select('*, lines:gate_pass_lines(id,qty,returned_qty,description,item_id, item:items(name,unit,item_code)), move:stock_moves!gate_passes_move_id_fkey(move_no), author:profiles!gate_passes_created_by_fkey(full_name)')
        .order('created_at', { ascending: false }).limit(300))
    },
    async getGatePass(id) {
      return ok(await sb.from('gate_passes')
        .select('*, lines:gate_pass_lines(id,qty,returned_qty,description,item_id, item:items(name,unit,item_code)), move:stock_moves!gate_passes_move_id_fkey(move_no), author:profiles!gate_passes_created_by_fkey(full_name), exiter:profiles!gate_passes_exited_by_fkey(full_name)')
        .eq('id', id).single())
    },
    async createGatePass(p) {
      return ok(await sb.rpc('create_gate_pass', { p }))
    },
    async gatePassExit(id) { ok(await sb.rpc('gate_pass_exit', { gid: id })) },
    async gatePassReturn(id, lines) { ok(await sb.rpc('gate_pass_return', { gid: id, lines })) },
    async gatePassCancel(id) { ok(await sb.rpc('gate_pass_cancel', { gid: id })) },

    // ---- Quotations ----
    async listQuotes(leadId) {
      let q = sb.from('quotations').select(QUOTE_SELECT).order('created_at', { ascending: false }).limit(500)
      if (leadId) q = q.eq('lead_id', leadId)
      return ok(await q)
    },
    async getQuote(id) {
      const q = ok(await sb.from('quotations').select(QUOTE_SELECT + ', items:quotation_items(*, item:items(item_code))').eq('id', id).single())
      q.items = (q.items || []).sort((a, b) => a.sort - b.sort)
      q.revisions = ok(await sb.from('quotations').select('id,revision,status,total,created_at').eq('quote_no', q.quote_no).order('revision'))
      return q
    },
    async saveQuote(p) { return ok(await sb.rpc('save_quotation', { p })) },
    async quoteAction(id, action, note) { return ok(await sb.rpc('quote_action', { qid: id, action, note: note || null })) },
    async deleteQuote(id) { ok(await sb.rpc('delete_quotation', { qid: id })) },
    async quoteSettings() {
      const r = ok(await sb.from('app_settings').select('value').eq('key', 'quotation').maybeSingle())
      return r?.value || {}
    },
    async saveQuoteSettings(value) { ok(await sb.from('app_settings').upsert({ key: 'quotation', value, updated_at: new Date().toISOString() })) },

    // ---- Cash & Bank ----
    async cashAccounts() {
      const [a, b, c] = await Promise.all([
        sb.from('cash_accounts').select('*').order('id'),
        sb.from('cash_balance').select('*'),
        sb.from('day_closings').select('account_id,close_date').order('close_date', { ascending: false }).limit(200),
      ])
      const bal = ok(b) || [], cl = ok(c) || []
      return ok(a).map((x) => ({ ...x, ...(bal.find((r) => r.account_id === x.id) || { balance: 0, in_today: 0, out_today: 0 }), last_close: cl.find((r) => r.account_id === x.id)?.close_date || null }))
    },
    async cashBook() {
      return ok(await sb.from('cash_book').select('*, author:profiles!cash_book_created_by_fkey(full_name)').order('txn_date').order('id').limit(5000))
    },
    async listReceipts() {
      return ok(await sb.from('customer_receipts').select('*, quote:quotations(quote_no,revision), author:profiles!customer_receipts_created_by_fkey(full_name)').order('created_at', { ascending: false }).limit(500))
    },
    async recordReceipt(p) { return ok(await sb.rpc('record_receipt', { p })) },
    async cancelReceipt(id, reason) { ok(await sb.rpc('cancel_receipt', { rid: id, reason })) },
    async receivables() { return ok(await sb.rpc('receivables')) },
    async listExpenses() {
      return ok(await sb.from('expense_claims').select('*, who:profiles!expense_claims_claimant_fkey(full_name), decider:profiles!expense_claims_decided_by_fkey(full_name)').order('created_at', { ascending: false }).limit(500))
    },
    async submitExpense(p) { return ok(await sb.rpc('submit_expense', { p })) },
    async decideExpense(id, approve, note) { ok(await sb.rpc('decide_expense', { eid: id, approve, note: note || null })) },
    async payExpense(id, acc) { ok(await sb.rpc('pay_expense', { eid: id, acc: Number(acc) })) },
    async cashTransfer(p) { return ok(await sb.rpc('cash_transfer', { p })) },
    async listClosings() {
      return ok(await sb.from('day_closings').select('*, who:profiles!day_closings_closed_by_fkey(full_name)').order('close_date', { ascending: false }).limit(200))
    },
    async closeDay(acc, d, counted, denoms, note) { return ok(await sb.rpc('close_day', { acc: Number(acc), d, counted: Number(counted), denoms: denoms || null, note: note || null })) },
    async saveCashAccount(p) { return ok(await sb.rpc('save_cash_account', { p })) },

    // ---- HR & Payroll ----
    async hrLookups() {
      const [d, s, st] = await Promise.all([sb.from('departments').select('*').order('name'), sb.from('work_sites').select('*').order('name'),
        sb.from('app_settings').select('value').eq('key', 'hr').maybeSingle()])
      return { departments: ok(d), sites: ok(s), settings: ok(st)?.value || {} }
    },
    async addDept(name) { ok(await sb.from('departments').insert({ name })) },
    async addSite(name) { ok(await sb.from('work_sites').insert({ name })) },
    async saveHrSettings(value) { ok(await sb.rpc('save_hr_settings', { v: value })) },
    async updateDept(id, patch) { ok(await sb.from('departments').update(patch).eq('id', id)) },
    async updateSite(id, patch) { ok(await sb.from('work_sites').update(patch).eq('id', id)) },
    async listEmployees() { return ok(await sb.from('employees').select('*').order('emp_code')) },
    async saveEmployee(p) { return ok(await sb.rpc('save_employee', { p })) },
    async attendanceRange(from, to, employeeId) {
      let q = sb.from('attendance').select('*').gte('att_date', from).lte('att_date', to).limit(20000)
      if (employeeId) q = q.eq('employee_id', employeeId)
      return ok(await q)
    },
    async markAttendance(d, rows) { return ok(await sb.rpc('mark_attendance', { d, rows })) },
    async listAdvances() { return ok(await sb.from('salary_advances').select('*, emp:employees(emp_code,full_name)').order('created_at', { ascending: false }).limit(500)) },
    async requestAdvance(p) { return ok(await sb.rpc('request_advance', { p })) },
    async decideAdvance(id, approve, note) { ok(await sb.rpc('decide_advance', { aid: id, approve, note: note || null })) },
    async payAdvance(id, acc) { ok(await sb.rpc('pay_advance', { aid: id, acc: Number(acc) })) },
    async payrollRun(month) {
      const run = ok(await sb.from('payroll_runs').select('*').eq('month', month).maybeSingle())
      if (!run) return null
      const slips = ok(await sb.from('payslips').select('*, emp:employees(emp_code,full_name,designation,department_id,cnic,bank_name,bank_account,join_date)').eq('run_id', run.id))
      return { ...run, slips: slips.sort((a, b) => a.emp.emp_code.localeCompare(b.emp.emp_code)) }
    },
    async payrollRuns() { return ok(await sb.from('payroll_runs').select('*').order('month', { ascending: false }).limit(36)) },
    async generatePayroll(month) { return ok(await sb.rpc('generate_payroll', { m: month })) },
    async adjustPayslip(id, add, ded, note) { ok(await sb.rpc('adjust_payslip', { sid: id, addition: Number(add) || 0, deduction: Number(ded) || 0, note: note || null })) },
    async approvePayroll(id) { ok(await sb.rpc('approve_payroll', { rid: id })) },
    async paySalaries(id, acc, ids) { return ok(await sb.rpc('pay_salaries', { rid: id, acc: Number(acc), slip_ids: ids || null })) },
    async mySlips(employeeId) {
      return ok(await sb.from('payslips').select('*, run:payroll_runs(month,status), emp:employees(emp_code,full_name,designation,department_id,cnic,bank_name,bank_account,join_date)').eq('employee_id', employeeId))
    },

    // ---- Service: equipment, AMC, tickets ----
    async svcSettings() { return ok(await sb.from('app_settings').select('value').eq('key', 'service').maybeSingle())?.value || {} },
    async saveSvcSettings(value) { ok(await sb.from('app_settings').upsert({ key: 'service', value, updated_at: new Date().toISOString() })) },
    async listInstallations() {
      return ok(await sb.from('installations').select('*, company:companies(id,name,city), item:items(item_code,name)').order('created_at', { ascending: false }).limit(2000))
    },
    async saveInstallation(p) { return ok(await sb.rpc('save_installation', { p })) },
    async listAmc() {
      return ok(await sb.from('amc_contracts').select('*, company:companies(id,name), equipment:amc_equipment(installation_id), visits:service_visits(id,visit_no,planned_date,status,technician,report,done_at)').order('start_date', { ascending: false }))
    },
    async saveAmc(p) { return ok(await sb.rpc('save_amc', { p })) },
    async cancelAmc(id, reason) { ok(await sb.rpc('cancel_amc', { aid: id, reason })) },
    async listVisits() {
      return ok(await sb.from('service_visits').select('*, company:companies(name), amc:amc_contracts(contract_no), ticket:service_tickets(ticket_no)').order('planned_date').limit(1000))
    },
    async visitAction(id, action, report, tech, d) { ok(await sb.rpc('visit_action', { vid: id, action, report: report || null, tech: tech || null, d: d || null })) },
    async listTickets() {
      return ok(await sb.from('service_tickets').select('*, company:companies(id,name), installation:installations(asset_no,description,serial_no), tech:profiles!service_tickets_assigned_to_fkey(full_name)').order('created_at', { ascending: false }).limit(1000))
    },
    async getTicket(id) {
      const t = ok(await sb.from('service_tickets').select('*, company:companies(id,name,city,phone), installation:installations(*), amc:amc_contracts(contract_no,end_date), tech:profiles!service_tickets_assigned_to_fkey(full_name), author:profiles!service_tickets_created_by_fkey(full_name)').eq('id', id).single())
      const [log, parts, visits] = await Promise.all([
        sb.from('ticket_log').select('*, who:profiles!ticket_log_by_user_fkey(full_name)').eq('ticket_id', id).order('at'),
        sb.from('ticket_parts').select('*, item:items(item_code,name,unit), move:stock_moves(move_no)').eq('ticket_id', id).order('id'),
        sb.from('service_visits').select('*').eq('ticket_id', id).order('planned_date'),
      ])
      return { ...t, log: ok(log) || [], parts: ok(parts) || [], visits: ok(visits) || [] }
    },
    async createTicket(p) { return ok(await sb.rpc('create_ticket', { p })) },
    async ticketAction(id, action, p) { ok(await sb.rpc('ticket_action', { tid: id, action, p: p || {} })) },
    async requestParts(id, lines) { return ok(await sb.rpc('request_parts', { tid: id, lines })) },
    async issueParts(id, store) { return ok(await sb.rpc('issue_parts', { tid: id, store: Number(store) })) },
    async serviceDues() { return ok(await sb.rpc('service_dues')) },

    // ---- Purchase ----
    async purSettings() { return ok(await sb.from('app_settings').select('value').eq('key', 'purchase').maybeSingle())?.value || {} },
    async savePurSettings(value) { ok(await sb.from('app_settings').upsert({ key: 'purchase', value, updated_at: new Date().toISOString() })) },
    async listSuppliers() { return ok(await sb.from('suppliers').select('*').order('name')) },
    async saveSupplier(p) { return ok(await sb.rpc('save_supplier', { p })) },
    async listPRs() {
      return ok(await sb.from('purchase_requests').select('*, lines:purchase_request_lines(*, item:items(item_code,name,unit)), author:profiles!purchase_requests_created_by_fkey(full_name)').order('created_at', { ascending: false }).limit(300))
    },
    async submitPR(p) { return ok(await sb.rpc('submit_pr', { p })) },
    async decidePR(id, approve, note) { ok(await sb.rpc('decide_pr', { rid: id, approve, note: note || null })) },
    async listPOs() {
      return ok(await sb.from('purchase_orders').select('*, supplier:suppliers(id,name,supplier_code), lines:po_lines(qty,received_qty,billed_qty), author:profiles!purchase_orders_created_by_fkey(full_name)').order('created_at', { ascending: false }).limit(500))
    },
    async getPO(id) {
      const po = ok(await sb.from('purchase_orders').select('*, supplier:suppliers(*), lines:po_lines(*, item:items(item_code,name,unit,brand,model)), author:profiles!purchase_orders_created_by_fkey(full_name), approver:profiles!purchase_orders_approved_by_fkey(full_name)').eq('id', id).single())
      po.lines = (po.lines || []).sort((a, b) => a.sort - b.sort)
      const [rc, bills] = await Promise.all([
        sb.from('po_receipts').select('*, move:stock_moves(move_no,move_date,status)').eq('po_id', id).order('received_at'),
        sb.from('supplier_bills').select('id,bill_no,supplier_invoice,bill_date,total,status').eq('po_id', id).order('created_at'),
      ])
      return { ...po, receipts: ok(rc) || [], bills: ok(bills) || [] }
    },
    async savePO(p) { return ok(await sb.rpc('save_po', { p })) },
    async poAction(id, action, note) { return ok(await sb.rpc('po_action', { pid: id, action, note: note || null })) },
    async receivePO(id, lines, notes) { return ok(await sb.rpc('receive_po', { pid: id, lines, notes: notes || null })) },
    async listBills() {
      return ok(await sb.from('supplier_bills').select('*, supplier:suppliers(id,name), po:purchase_orders(po_no), lines:supplier_bill_lines(*), payments:supplier_payments(*), author:profiles!supplier_bills_created_by_fkey(full_name)').order('created_at', { ascending: false }).limit(500))
    },
    async createBill(p) { return ok(await sb.rpc('create_supplier_bill', { p })) },
    async billAction(id, action, note) { ok(await sb.rpc('bill_action', { bid: id, action, note: note || null })) },
    async paySupplier(p) { return ok(await sb.rpc('pay_supplier', { p })) },
    async cancelSupplierPayment(id, reason) { ok(await sb.rpc('cancel_supplier_payment', { pid: id, reason })) },
    async payables() { return ok(await sb.rpc('payables')) },

    // ---- Import (14) ----
    async importLookups() {
      const [h, a, st] = await Promise.all([sb.from('hs_codes').select('*').order('code'), sb.from('clearing_agents').select('*').order('name'),
        sb.from('app_settings').select('value').eq('key', 'import').maybeSingle()])
      return { hs: ok(h), agents: ok(a), settings: ok(st)?.value || {} }
    },
    async saveImportSettings(v) { ok(await sb.rpc('save_import_settings', { v })) },
    async saveHsCode(p) { return ok(await sb.rpc('save_hs_code', { p })) },
    async saveAgent(p) { return ok(await sb.rpc('save_clearing_agent', { p })) },
    async listImports() {
      const rows = ok(await sb.from('import_files').select('*, supplier:suppliers(id,name,country), agent:clearing_agents(id,name), lines:import_lines(qty,fc_rate), costs:import_costs(amount,status), author:profiles!import_files_created_by_fkey(full_name)').order('created_at', { ascending: false }).limit(1000))
      return rows.map((f) => {
        const cs = (f.costs || []).filter((c) => c.status !== 'cancelled')
        return { ...f, fc_total: (f.lines || []).reduce((a, l) => a + l.qty * l.fc_rate, 0), lines_count: (f.lines || []).length,
          cost_total: cs.reduce((a, c) => a + Number(c.amount), 0), unpaid: cs.filter((c) => c.status === 'unpaid').reduce((a, c) => a + Number(c.amount), 0) }
      })
    },
    async getImport(id) {
      const f = ok(await sb.from('import_files').select('*, supplier:suppliers(*), agent:clearing_agents(*), author:profiles!import_files_created_by_fkey(full_name)').eq('id', id).single())
      const [l, c, g, r] = await Promise.all([
        sb.from('import_lines').select('*, item:items(id,item_code,name,unit), hs:hs_codes(*)').eq('import_id', id).order('sort'),
        sb.from('import_costs').select('*, account:cash_accounts(id,name)').eq('import_id', id).order('created_at'),
        sb.from('import_log').select('*, who:profiles!import_log_by_user_fkey(full_name)').eq('import_id', id).order('at', { ascending: false }),
        sb.from('import_receipts').select('*, move:stock_moves(id,move_no,move_date)').eq('import_id', id).order('received_at'),
      ])
      const lines = ok(l), costs = ok(c) || []
      return { ...f, lines, costs, log: ok(g), receipts: ok(r), fc_total: lines.reduce((a, x) => a + x.qty * x.fc_rate, 0),
        cost_total: costs.filter((x) => x.status !== 'cancelled').reduce((a, x) => a + Number(x.amount), 0) }
    },
    async saveImport(p) { return ok(await sb.rpc('save_import', { p })) },
    async importAction(id, action, p) { return ok(await sb.rpc('import_action', { iid: id, action, p: p || {} })) },
    async addImportCost(p) { return ok(await sb.rpc('add_import_cost', { p })) },
    async payImportCost(id, acc, d, instr) { ok(await sb.rpc('pay_import_cost', { cid: id, acc: Number(acc), d: d || null, instrument: instr || null })) },
    async cancelImportCost(id, reason) { ok(await sb.rpc('cancel_import_cost', { cid: id, reason })) },
    async importDuty(id) { return ok(await sb.rpc('import_duty_estimate', { iid: id })) },
    async importLanded(id) { return ok(await sb.rpc('import_landed_cost', { iid: id })) },
    async receiveImport(id, lines, notes) { return ok(await sb.rpc('receive_import', { iid: id, lines, notes: notes || null })) },
    async importAlerts() { return ok(await sb.rpc('import_alerts')) },
    async notifyImportAlerts() { return ok(await sb.rpc('notify_import_alerts')) },

    // ---- Sales (15) ----
    async salesSettings() { return ok(await sb.from('app_settings').select('value').eq('key', 'sales').maybeSingle())?.value || {} },
    async saveSalesSettings(v) { ok(await sb.rpc('save_sales_settings', { v })) },
    async listSOs() {
      return ok(await sb.from('sales_orders').select('*, company:companies(id,name,city), quotation:quotations(id,quote_no,revision), lines:so_lines(*), author:profiles!sales_orders_created_by_fkey(full_name)').order('created_at', { ascending: false }).limit(1000))
    },
    async getSO(id) {
      const o = ok(await sb.from('sales_orders').select('*, company:companies(*), contact:contacts(id,full_name,mobile,designation), quotation:quotations(id,quote_no,revision), author:profiles!sales_orders_created_by_fkey(full_name), lines:so_lines(*, item:items(id,item_code,name,unit))').eq('id', id).single())
      o.lines.sort((a, b) => a.sort - b.sort)
      const [d, i, adv] = await Promise.all([
        sb.from('delivery_challans').select('*, lines:dc_lines(*), move:stock_moves(id,move_no)').eq('so_id', id).order('created_at'),
        sb.from('sales_invoices').select('*, receipts:customer_receipts(amount,status)').eq('so_id', id).order('created_at'),
        sb.rpc('unapplied_receipts'),
      ])
      const inv = (ok(i) || []).map((x) => { const paid = (x.receipts || []).filter((r) => r.status === 'posted').reduce((a, r) => a + Number(r.amount), 0); return { ...x, paid, balance: x.status === 'cancelled' ? 0 : x.total - paid } })
      return { ...o, dcs: ok(d) || [], invoices: inv, advances: (adv.data || []).filter((r) => r.company_id === o.company_id).map((r) => ({ ...r, id: r.receipt_id })) }
    },
    async saveSO(p) { return ok(await sb.rpc('save_so', { p })) },
    async soFromQuote(qid) { return ok(await sb.rpc('so_from_quote', { qid })) },
    async soForQuote(qid) { return (ok(await sb.from('sales_orders').select('id').eq('quotation_id', qid).neq('status', 'cancelled').maybeSingle()))?.id || null },
    async soAction(id, action, note) { ok(await sb.rpc('so_action', { sid: id, action, note: note || null })) },
    async createDC(p) { return ok(await sb.rpc('create_dc', { p })) },
    async cancelDC(id, reason) { ok(await sb.rpc('cancel_dc', { did: id, reason })) },
    async listDCs() { return ok(await sb.from('delivery_challans').select('*, so:sales_orders(id,so_no,company:companies(id,name))').order('created_at', { ascending: false }).limit(1000)).map((d) => ({ ...d, company: d.so?.company })) },
    async getDC(id) {
      const d = ok(await sb.from('delivery_challans').select('*, author:profiles!delivery_challans_created_by_fkey(full_name), move:stock_moves(id,move_no), lines:dc_lines(*, line:so_lines(*))').eq('id', id).single())
      const so = ok(await sb.from('sales_orders').select('*, company:companies(*), contact:contacts(full_name,mobile)').eq('id', d.so_id).single())
      return { ...d, so, company: so.company }
    },
    async listInvoices() {
      const rows = ok(await sb.from('sales_invoices').select('*, company:companies(id,name,city), so:sales_orders(id,so_no,customer_po), receipts:customer_receipts(amount,status)').order('created_at', { ascending: false }).limit(2000))
      return rows.map((x) => { const paid = (x.receipts || []).filter((r) => r.status === 'posted').reduce((a, r) => a + Number(r.amount), 0); return { ...x, paid, balance: x.status === 'cancelled' ? 0 : x.total - paid } })
    },
    async getInvoice(id) {
      const i = ok(await sb.from('sales_invoices').select('*, company:companies(*), so:sales_orders(id,so_no,customer_po), author:profiles!sales_invoices_created_by_fkey(full_name), lines:si_lines(*, item:items(item_code,name))').eq('id', id).single())
      i.lines.sort((a, b) => a.sort - b.sort)
      const [r, adv] = await Promise.all([sb.from('customer_receipts').select('*, account:cash_accounts(name)').eq('invoice_id', id).order('created_at'), sb.rpc('unapplied_receipts')])
      const receipts = ok(r) || [], paid = receipts.filter((x) => x.status === 'posted').reduce((a, x) => a + Number(x.amount), 0)
      return { ...i, receipts, paid, balance: i.status === 'cancelled' ? 0 : i.total - paid, advances: (adv.data || []).filter((x) => x.company_id === i.company_id).map((x) => ({ ...x, id: x.receipt_id })) }
    },
    async createInvoice(p) { return ok(await sb.rpc('create_invoice', { p })) },
    async cancelInvoice(id, reason) { ok(await sb.rpc('cancel_invoice', { iid: id, reason })) },
    async receiveInvoicePayment(p) { return ok(await sb.rpc('receive_invoice_payment', { p })) },
    async applyReceipt(rid, iid) { ok(await sb.rpc('apply_receipt', { rid, iid })) },
    async salesReceivables() { return ok(await sb.rpc('sales_receivables')) },
    async unappliedReceipts() { return ok(await sb.rpc('unapplied_receipts')) },

    // ---- Accounts / General ledger (16) ----
    async glAccounts() { return ok(await sb.from('gl_accounts').select('*').order('code')) },
    async saveGlAccount(p) { return ok(await sb.rpc('save_gl_account', { p })) },
    async accountsSettings() { return ok(await sb.from('app_settings').select('value').eq('key', 'accounts').maybeSingle())?.value || {} },
    async saveAccountsSettings(v) { ok(await sb.rpc('save_accounts_settings', { v })) },
    async glBalances(from, to) { return ok(await sb.rpc('gl_balances', { d_from: from, d_to: to })) },
    async glLedger(acc, from, to) { return ok(await sb.rpc('gl_ledger', { acc: Number(acc), d_from: from, d_to: to })) },
    async listJournal(from, to) {
      return ok(await sb.from('journal').select('*, author:profiles!journal_created_by_fkey(full_name), lines:journal_lines(*, account:gl_accounts(code,name))').gte('jv_date', from).lte('jv_date', to).order('jv_date', { ascending: false }).order('id', { ascending: false }).limit(3000))
    },
    async postManualJV(p) { return ok(await sb.rpc('post_manual_jv', { p })) },
    async cancelManualJV(id, reason) { ok(await sb.rpc('cancel_manual_jv', { jid: id, reason })) },
    async taxSummary(from, to) { return ok(await sb.rpc('tax_summary', { d_from: from, d_to: to })) },
    async bankLines(acc) { return ok(await sb.from('cash_book').select('*').eq('account_id', Number(acc)).order('txn_date').order('id').limit(5000)) },
    async bankClear(ids, d) { return ok(await sb.rpc('bank_clear', { ids, d })) },
    async bankUnclear(ids) { return ok(await sb.rpc('bank_unclear', { ids })) },

    // ---- Projects (17) ----
    async listProjects() {
      const [p, o] = await Promise.all([sb.from('projects').select('*, company:companies(id,name), pm:profiles!projects_pm_id_fkey(id,full_name)').order('created_at', { ascending: false }), sb.rpc('projects_overview')])
      const sm = Object.fromEntries((o.data || []).map((x) => [x.project_id, x.summary]))
      return ok(p).map((x) => ({ ...x, summary: sm[x.id] || null }))
    },
    async projectCodes() { return ok(await sb.from('projects').select('id,code,name').not('status', 'in', '(closed,cancelled)').order('code')) },
    async getProject(id) {
      const pr = ok(await sb.from('projects').select('*, company:companies(id,name,city), pm:profiles!projects_pm_id_fkey(id,full_name)').eq('id', id).single())
      const [b, m, c, d, g, s, mat, inv, ce] = await Promise.all([
        sb.from('project_bom').select('*, item:items(id,item_code,name,unit)').eq('project_id', id).order('sort'),
        sb.from('project_milestones').select('*, invoice:sales_invoices(id,inv_no,status,total)').eq('project_id', id).order('sort'),
        sb.from('project_costs').select('*, author:profiles!project_costs_created_by_fkey(full_name)').eq('project_id', id).order('cost_date', { ascending: false }),
        sb.from('project_diary').select('*, author:profiles!project_diary_created_by_fkey(full_name)').eq('project_id', id).order('entry_date', { ascending: false }),
        sb.from('guarantees').select('*').eq('project_id', id),
        sb.rpc('project_summary', { pid: id }), sb.rpc('project_material', { pid: id }),
        sb.from('sales_invoices').select('*, receipts:customer_receipts(amount,status)').or(`project_id.eq.${id}` + (pr.so_id ? `,so_id.eq.${pr.so_id}` : '')),
        sb.rpc('can_edit_project', { pid: id }),
      ])
      const claims = ok(await sb.from('expense_claims').select('*, who:profiles!expense_claims_claimant_fkey(full_name)').or(`project.ilike."${pr.code.replace(/"/g, '')}",project.ilike."${pr.name.replace(/"/g, '')}"`))
      return { ...pr, bom: ok(b), milestones: ok(m).map((x) => ({ ...x, invoice: x.invoice && x.invoice.status !== 'cancelled' ? x.invoice : null })), costs: ok(c), diary: ok(d), guarantees: ok(g), summary: ok(s), material: ok(mat),
        invoices: (ok(inv) || []).map((x) => { const paid = (x.receipts || []).filter((r) => r.status === 'posted').reduce((a, r) => a + Number(r.amount), 0); return { ...x, paid, balance: x.status === 'cancelled' ? 0 : x.total - paid } }),
        claims, can_edit: !!ce.data }
    },
    async saveProject(p) { return ok(await sb.rpc('save_project', { p })) },
    async projectAction(id, action, p) { return ok(await sb.rpc('project_action', { pid: id, action, p: p || {} })) },
    async saveProjectBom(id, lines) { ok(await sb.rpc('save_project_bom', { pid: id, lines })) },
    async saveMilestones(id, lines) { ok(await sb.rpc('save_milestones', { pid: id, lines })) },
    async milestoneDone(mid, done) { ok(await sb.rpc('milestone_done', { mid, done })) },
    async billMilestone(mid, d) { return ok(await sb.rpc('bill_milestone', { mid, inv_date: d || null })) },
    async addProjectCost(p) { return ok(await sb.rpc('add_project_cost', { p })) },
    async cancelProjectCost(id, reason) { ok(await sb.rpc('cancel_project_cost', { cid: id, reason })) },
    async addDiary(p) { return ok(await sb.rpc('add_diary', { p })) },
    async listGuarantees() { return ok(await sb.from('guarantees').select('*, project:projects(id,code,name)').order('expiry_date')) },
    async saveGuarantee(p) { return ok(await sb.rpc('save_guarantee', { p })) },
    async linkBillProject(bid, pid) { ok(await sb.rpc('link_bill_project', { bid, pid: pid || null })) },

    // ---- Tenders, assets, documents, alerts (18) ----
    async tenderSettings() { return ok(await sb.from('app_settings').select('value').eq('key', 'tenders').maybeSingle())?.value || {} },
    async saveTenderSettings(value) { ok(await sb.from('app_settings').upsert({ key: 'tenders', value, updated_at: new Date().toISOString() })) },
    async listTenders() { return ok(await sb.from('tenders').select('*, owner:profiles!tenders_owner_id_fkey(full_name), company:companies(id,name)').order('deadline')) },
    async saveTender(p) { return ok(await sb.rpc('save_tender', { p })) },
    async tenderAction(id, action, p) { return ok(await sb.rpc('tender_action', { tid: id, action, p: p || {} })) },
    async employeeNames() { return ok(await sb.rpc('employee_names')) },
    async siteNames() { return ok(await sb.rpc('site_names')) },
    async listAssets() { return ok(await sb.from('assets').select('*, holder:employees(id,emp_code,full_name), site:work_sites(id,name)').order('asset_code')) },
    async assetLog(id) { return ok(await sb.from('asset_log').select('*, who:profiles!asset_log_by_user_fkey(full_name)').eq('asset_id', id).order('at', { ascending: false })) },
    async saveAsset(p) { return ok(await sb.rpc('save_asset', { p })) },
    async assetAction(id, action, p) { ok(await sb.rpc('asset_action', { aid: id, action, p: p || {} })) },
    async listDocuments() { return ok(await sb.from('documents').select('*, uploader:profiles!documents_uploaded_by_fkey(full_name)').order('created_at', { ascending: false })) },
    async saveDocument(p) { return ok(await sb.rpc('save_document', { p })) },
    async uploadDoc(file) {
      const path = new Date().toISOString().slice(0, 7) + '/' + crypto.randomUUID() + '-' + file.name.replace(/[^\w.-]/g, '_')
      const { error } = await sb.storage.from('erp-docs').upload(path, file)
      if (error) throw new Error(error.message)
      return path
    },
    async docUrl(path) { const { data, error } = await sb.storage.from('erp-docs').createSignedUrl(path, 300); if (error) throw new Error(error.message); return data.signedUrl },
    async upcomingAlerts(h) { return ok(await sb.rpc('upcoming_alerts', { horizon: h || 30 })) },
    async runDailyAlerts() { return ok(await sb.rpc('run_daily_alerts')) },

    // ---- CEO dashboard + reports (19) ----
    async ceoDashboard() { return ok(await sb.rpc('ceo_dashboard')) },
    async stockValuation() { return ok(await sb.rpc('stock_valuation')) },

    // ---- Activity notifications, messages, employee documents (20) ----
    async userNames() { return ok(await sb.rpc('user_names')) },
    async sendMessage(to, title, msg, link) { return ok(await sb.rpc('send_message', { to_users: to, ttl: title, msg: msg || null, lnk: link || null })) },
    async notifySettings() { return ok(await sb.from('app_settings').select('value').eq('key', 'notify').maybeSingle())?.value || { masters: true, people: true, modules: {} } },
    async saveNotifySettings(v) { ok(await sb.rpc('save_notify_settings', { v })) },
    async employeeDocs(eid) { return ok(await sb.from('employee_documents').select('*, uploader:profiles!employee_documents_uploaded_by_fkey(full_name), verifier:profiles!employee_documents_verified_by_fkey(full_name)').eq('employee_id', eid).order('created_at')) },
    async saveEmployeeDoc(p) { return ok(await sb.rpc('save_employee_document', { p })) },
    async verifyEmployeeDoc(id, okk) { ok(await sb.rpc('verify_employee_document', { did: id, ok: okk })) },
    async uploadHrDoc(file) {
      const path = new Date().toISOString().slice(0, 7) + '/' + crypto.randomUUID() + '-' + file.name.replace(/[^\w.-]/g, '_')
      const { error } = await sb.storage.from('hr-docs').upload(path, file)
      if (error) throw new Error(error.message)
      return path
    },
    async hrDocUrl(path) { const { data, error } = await sb.storage.from('hr-docs').createSignedUrl(path, 300); if (error) throw new Error(error.message); return data.signedUrl },
    async employeeDocStatus() { return ok(await sb.rpc('employee_doc_status')) },

    // ---- Client Management extras (21) ----
    async cmComplaintPhoto(id, path) { ok(await sb.rpc('cm_complaint_photo', { cid: id, path })) },
    async cmCashHolding() { return ok(await sb.rpc('cm_cash_holding')) },

    // ---- Client Management (cm_*) ----
    async cmSettings() { return ok(await sb.from('app_settings').select('value').eq('key', 'cms').maybeSingle())?.value || {} },
    async saveCmSettings(v) { ok(await sb.rpc('cm_save_settings', { v })) },
    async cmAddAccount(p) { return ok(await sb.rpc('cm_add_account', { p })) },
    async cmSetAccount(label, active) { ok(await sb.rpc('cm_set_account', { lbl: label, active: !!active })) },
    async cmStaff() { return ok(await sb.from('cm_staff').select('*').order('name')) },
    async saveCmStaff(p) { return ok(await sb.rpc('cm_save_staff', { p })) },
    async cmStaffBalances() {
      const rows = ok(await sb.from('cm_cash').select('staff_id,kind,amount').eq('status', 'posted').not('staff_id', 'is', null).limit(100000))
      const m = {}
      rows.forEach((r) => { const v = ['handover', 'collection'].includes(r.kind) ? +r.amount : ['staff_expense', 'staff_return'].includes(r.kind) ? -r.amount : 0; m[r.staff_id] = (m[r.staff_id] || 0) + v })
      return m
    },
    async cmClients() {
      const [cl, du] = await Promise.all([sb.from('cm_clients').select('*, systems:cm_systems(*)').order('client_no').limit(20000), sb.rpc('cm_dues')])
      const d = Object.fromEntries((ok(du) || []).map((x) => [x.client_id, x]))
      return ok(cl).map((c) => ({ ...c, dues: d[c.id] || { billed: 0, paid: 0, balance: 0, months_due: 0 } }))
    },
    async getCmClient(id) {
      const c = ok(await sb.from('cm_clients').select('*, systems:cm_systems(*)').eq('id', id).single())
      const [b, p, cp] = await Promise.all([
        sb.from('cm_bills').select('*').eq('client_id', id).order('period', { ascending: false }),
        sb.from('cm_payments').select('*, staff:cm_staff(name)').eq('client_id', id).order('pay_date', { ascending: false }),
        sb.from('cm_complaints').select('*, staff:cm_staff(name), system:cm_systems(system_type,install_date,warranty_months), bill:cm_bills!cm_complaints_bill_id_fkey(bill_no,amount)').eq('client_id', id).order('opened_at', { ascending: false }),
      ])
      const du = (ok(await sb.rpc('cm_dues')) || []).find((x) => x.client_id === id)
      return { ...c, bills: ok(b), payments: ok(p), complaints: ok(cp), dues: du || { billed: 0, paid: 0, balance: 0, months_due: 0 } }
    },
    async saveCmClient(p) { return ok(await sb.rpc('cm_save_client', { p })) },
    async cmBills(period) { return ok(await sb.from('cm_bills').select('*, client:cm_clients(client_no,app_id,name,contact_person,mobile,area)').eq('period', period).order('bill_no')) },
    async generateCmBills(month) { return ok(await sb.rpc('cm_generate_bills', { month })) },
    async addCmBill(p) { return ok(await sb.rpc('cm_add_bill', { p })) },
    async cancelCmBill(id, reason) { ok(await sb.rpc('cm_cancel_bill', { bid: id, reason })) },
    async cmPayments(from, to) {
      return ok(await sb.from('cm_payments').select('*, client:cm_clients(client_no,name,mobile), staff:cm_staff(name)').gte('pay_date', from).lte('pay_date', to).order('pay_date', { ascending: false }).order('receipt_no', { ascending: false }).limit(5000))
    },
    async recordCmPayment(p) { return ok(await sb.rpc('cm_record_payment', { p })) },
    async cancelCmPayment(id, reason) { ok(await sb.rpc('cm_cancel_payment', { pid: id, reason })) },
    async cmComplaints() {
      return ok(await sb.from('cm_complaints').select('*, client:cm_clients(id,client_no,app_id,file_no,name,contact_person,mobile,area,address), staff:cm_staff(name), system:cm_systems(id,system_type,install_date,warranty_months), bill:cm_bills!cm_complaints_bill_id_fkey(id,bill_no,amount)').order('opened_at', { ascending: false }).limit(5000))
    },
    async cmComplaintLog(id) { return ok(await sb.from('cm_complaint_log').select('*, who:profiles(full_name)').eq('complaint_id', id).order('at')) },
    async cmNextComplaintNo() { return Number(ok(await sb.rpc('cm_next_complaint_no'))) },
    async cmBillStatus() { return Object.fromEntries((ok(await sb.rpc('cm_bill_status')) || []).map((x) => [x.bill_id, Number(x.due)])) },
    async createCmComplaint(p) { return ok(await sb.rpc('cm_complaint_create', { p })) },
    async cmComplaintAction(id, action, p) { ok(await sb.rpc('cm_complaint_action', { cid: id, action, p: p || {} })) },
    async cmCash(from, to) {
      const prev = new Date(from); prev.setDate(prev.getDate() - 1)
      const [rows, ob, cl] = await Promise.all([
        sb.from('cm_cash').select('*, staff:cm_staff(name), payment:cm_payments(id,receipt_no,mode,channel,reference,amount,pay_date,status,notes,client_id,client:cm_clients(client_no,name,mobile)), author:profiles!cm_cash_created_by_fkey(full_name), approver:profiles!cm_cash_approved_by_fkey(full_name)').gte('entry_date', from).lte('entry_date', to).order('entry_date').order('id').limit(20000),
        sb.rpc('cm_box_balance', { upto: prev.toISOString().slice(0, 10) }),
        sb.from('cm_day_close').select('*').order('close_date', { ascending: false }).limit(60),
      ])
      return { rows: ok(rows), opening: Number(ok(ob) || 0), closings: ok(cl) }
    },
    async cmPending() { return ok(await sb.from('cm_cash').select('*, staff:cm_staff(name), author:profiles!cm_cash_created_by_fkey(full_name)').eq('status', 'pending').order('id')) },
    async cmCashEntry(p) { return ok(await sb.rpc('cm_cash_entry', { p })) },
    async cmCashDecide(id, approve, note) { ok(await sb.rpc('cm_cash_decide', { eid: id, approve, note: note || null })) },
    async cmCashCancel(id, reason) { ok(await sb.rpc('cm_cash_cancel', { eid: id, reason })) },
    async cmCloseDay(d, counted, note) { return ok(await sb.rpc('cm_close_day', { d, counted: Number(counted), note: note || null })) },
    async cmBoxBalance(d) { return Number(ok(await sb.rpc('cm_box_balance', { upto: d })) || 0) },
    async cmMonthReport(y) { return ok(await sb.rpc('cm_month_report', { y: Number(y) })) },
    async cmImport(kind, rows) { return ok(await sb.rpc('cm_import', { kind, rows })) },
    async uploadCmPhoto(file) {
      const path = new Date().toISOString().slice(0, 7) + '/' + crypto.randomUUID() + '.' + (file.name.split('.').pop() || 'jpg').toLowerCase()
      const { error } = await sb.storage.from('cm-bills').upload(path, file, { contentType: file.type, upsert: false })
      if (error) throw new Error(error.message)
      return path
    },
    async cmPhotoUrl(path) {
      const { data, error } = await sb.storage.from('cm-bills').createSignedUrl(path, 300)
      if (error) throw new Error(error.message)
      return data.signedUrl
    },

    async listCompanies() {
      return ok(await sb.from('companies').select('*, contacts(count), leads(id,status,est_value)').order('name'))
    },
    async getCompany(id) {
      const c = ok(await sb.from('companies').select('*').eq('id', id).single())
      const contacts = ok(await sb.from('contacts').select('*').eq('company_id', id).order('full_name'))
      const leads = ok(await sb.from('leads').select(LEAD_SELECT).eq('company_id', id).order('created_at', { ascending: false }))
      return { ...c, contacts, leads }
    },
  }
}
