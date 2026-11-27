# ASG ERP — Developer Guide

**Version:** 27 November 2026 · **Live reference install:** erp.asg.com.pk · **Owner:** ASG Systems

This guide explains how to install the complete ERP from source, where the code for every module lives, and how to change it for a different company or industry. It is written for a developer who has never seen the project.

---

## 1. What is in this package

| Path | What it is |
|---|---|
| `INSTALL_DATABASE.sql` | The whole database in one file (migrations 01, 03–22 in order). Run it once on a new Supabase project. |
| `database/NN_*.sql` | The same database as numbered migration files, one per feature. New changes are always a new file. |
| `database/23_textile_operations.sql` | Zimbis textile job cards, dyeing batches and QC inspection records. |
| `src/` | The web application (React 19 + Vite). One screen = one file in `src/pages/`. |
| `src/api/supabaseApi.js` | Every call the screens make to the live database. |
| `src/api/demoApi.js`, `demoErp.js`, `demoCm.js` | The same functions working on demo data in the browser (no database needed). |
| `supabase/functions/admin-users/` | Server function used by Master Admins to invite users by email. |
| `.github/workflows/` | Automatic deploy to cPanel, database migrations with backup first, nightly backup and alerts every 3 hours. |
| `public/.htaccess`, `public/robots.txt` | Apache settings for cPanel hosting; keeps the ERP out of search engines. |
| `.env.example` | The two settings the app needs to reach your database. |
| `DEVELOPER_GUIDE.md` / `.pdf` | This guide. |

Size: about 13,800 lines of application code and 7,200 lines of SQL. No paid libraries.

---

## 2. How the system is built

```
 Browser (any device)
   React app (static files: index.html + assets/)  <- hosted on cPanel, Netlify or any static host
        |  HTTPS, user's own login token
        v
 Supabase (managed PostgreSQL)
   Auth ............ email + password, invites, password reset
   Database ........ tables + SQL functions = ALL business rules
   Row Level Security ... who can read/write which rows
   Storage ......... photos, bills, documents (private buckets)
   Edge Function ... admin-users (invite with preset access)
        ^
        |  scheduled (GitHub Actions)
   alerts every 3 hours, nightly backup (pg_dump)
```

Key design decisions:

1. **Business rules live in the database**, not only on the screen. Stock can never go negative, totals are recalculated in SQL, approvals check the approver is not the creator, cash book lines are written only by database functions. A user calling the API directly gets the same rules.
2. **Every record change is logged** in `audit_log`. Nothing is hard-deleted in money and stock modules; documents are cancelled with a reason and reversed automatically.
3. **Two copies of the data layer:** `supabaseApi.js` (live) and the demo files (browser memory). The screens do not know which one they use. This gives a free test environment with realistic data.
4. **Owner-editable settings** are JSON rows in `app_settings` (key per module). Limits, tax rates, document terms, HR rules, system types and warranty months are changed from screens, not code.
5. **Access** = Master Admin (everything) or a level per module: view (1), user (2), manager (3), admin (4).

---

## 3. Installing it

### 3.1 Demo in two minutes (no database)

Requirements: Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open the address it prints. Because `.env` has no database address, the app starts in **demo mode**: pick any demo user on the login page (Master Admin, Store, Accounts, HR …). Data is kept in the browser only.

### 3.2 Full live installation (new company)

**Step 1 — Database project.** Create a free project at supabase.com. Note the *Project URL* and the *publishable (anon) key* (Project Settings > API). Never put the service (secret) key in the app.

**Step 2 — Create all tables and rules.** Open *SQL Editor*, paste the whole of `INSTALL_DATABASE.sql`, and run it. It creates every table, function, security policy and storage bucket. (Alternative: run the files in `database/` one by one in number order, skipping `02_crm_patch.sql`, which is already merged into 01.)

**Step 3 — Login settings.** *Authentication > URL Configuration*: set **Site URL** to your final address (e.g. `https://erp.yourcompany.com`) and add `https://erp.yourcompany.com/**` to Redirect URLs. Optional but recommended: set up your own SMTP under *Authentication > Emails* so invite and password-reset mail comes from your domain.

**Step 4 — App settings.** Copy `.env.example` to `.env.production` and fill in:

```
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=your-publishable-key
```

**Step 5 — Build.**

```bash
npm install
npm run build        # creates the dist/ folder
```

**Step 6 — Host.** Upload the contents of `dist/` to any static web host:
- cPanel: create a subdomain, upload `dist/*` into its document root (the `.htaccess` is included).
- Netlify / Vercel / Cloudflare Pages: publish directory `dist`, build command `npm run build`.

**Step 7 — First Master Admin.** Open the site, click *Create account*, sign up. New accounts wait for approval, so make the first one Master Admin in the SQL Editor:

```sql
update public.profiles
set is_master = true, status = 'approved'
where id = (select id from auth.users where email = 'owner@yourcompany.com');
```

Log in. From now on the Master Admin approves or invites everyone else from *Users & Access*.

**Step 8 — Invite function (optional).** To invite users by email with access already set, deploy the edge function with the Supabase CLI:

```bash
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF
npx supabase functions deploy admin-users
```

It uses the service key that Supabase provides to functions automatically; nothing secret goes into the app.

**Step 9 — Automation (optional, recommended).** Push the code to a private GitHub repository and add these under *Settings > Secrets and variables > Actions*:

| Name | Type | Value |
|---|---|---|
| `SUPABASE_DB_URL` | secret | Supabase > Connect > Session pooler URI, with the database password |
| `FTP_SERVER`, `FTP_USERNAME`, `FTP_PASSWORD` | secrets | An FTP account limited to the ERP folder on cPanel |
| `CPANEL_DEPLOY` | variable | `on` |

Then: every push uploads the site (about 2 minutes); *Actions > Apply database migrations* applies new SQL files after taking a backup; alerts run every 3 hours (this also stops a free Supabase project from pausing); a full backup is kept for 30 days every night.

### 3.3 Client Management as its own product

The Client Management module can be built as a separate app with only its menus:

```bash
VITE_APP_MODE=cms npm run build
```

Its database needs only migrations 01, 03, 04, 05, 12, 21 and 22.

---

## 4. Module catalog

For each module: the access key used in *Users & Access*, the settings key, the SQL file(s), the tables and the database functions that hold its rules, and the screen files. To change a module, these are the only places to look (plus its functions in `src/api/supabaseApi.js` and the matching demo file).

### 4.1 Core platform: login, users and access, notifications, audit log

- **Access module key:** `(Master Admin only for Users & Access)`
- **Owner-editable settings:** `app_settings` key `'notify'`
- **Database files:** `database/01_crm_schema.sql`, `database/03_master_admin_and_items.sql`, `database/04_english_messages.sql`, `database/05_signup_approval_notifications.sql`, `database/20_activity_notifications_hr_documents.sql`
- **Tables:** `audit_log`, `notifications`, `profiles`, `stores`, `user_access`
- **Database functions (business rules):** `access_level`, `activity_meta`, `activity_noise`, `decide_user`, `handle_new_user`, `is_approved`, `is_manager`, `is_master`, `keep_one_master`, `lead_stage_log`, `log_change`, `notify_module_all`, `save_notify_settings`, `send_message`, `trg_activity_notify`, `user_names`
- **Screens and code:** `src/App.jsx`, `src/main.jsx`, `src/pages/Login.jsx`, `src/pages/Users.jsx`, `src/components/Bell.jsx`, `src/components/ui.jsx`, `src/components/kit.jsx`, `src/lib/util.js`, `src/lib/autoLabels.js`, `src/styles.css`, `supabase/functions/admin-users/index.ts`
- **Menu routes:** `#/users`

### 4.2 CRM: leads, pipeline, follow-ups, clients, quotations

- **Access module key:** `crm`
- **Owner-editable settings:** `app_settings` key `'quotation'`
- **Database files:** `database/01_crm_schema.sql`, `database/02_crm_patch.sql`, `database/07_quotations.sql`
- **Tables:** `app_settings`, `companies`, `contacts`, `lead_activities`, `lead_sources`, `leads`, `pipeline_stages`, `product_categories`, `quotation_items`, `quotations`
- **Database functions (business rules):** `can_see_lead`, `delete_quotation`, `lead_stage_log`, `lead_stage_status`, `quote_action`, `quote_recalc`, `quote_setting`, `save_quotation`, `sync_lead_followup`
- **Screens and code:** `src/pages/Dashboard.jsx`, `src/pages/Leads.jsx`, `src/pages/LeadDetail.jsx`, `src/pages/Pipeline.jsx`, `src/pages/Followups.jsx`, `src/pages/Quotations.jsx`, `src/pages/Clients.jsx`, `src/pages/ClientDetail.jsx`, `src/components/LeadForm.jsx`, `src/components/QuoteForm.jsx`
- **Menu routes:** `#/`, `#/leads`, `#/pipeline`, `#/followups`, `#/quotations`, `#/clients`

### 4.3 Tenders

- **Access module key:** `crm (tender register is visible to CRM and reports users)`
- **Owner-editable settings:** `app_settings` key `'tenders'`
- **Database files:** `database/18_tenders_assets_documents.sql`
- **Tables:** `tenders`
- **Database functions (business rules):** `save_tender`, `tender_action`
- **Screens and code:** `src/pages/Tenders.jsx`
- **Menu routes:** `#/tenders`

### 4.4 Sales orders, delivery challans and tax invoices

- **Access module key:** `sales`
- **Owner-editable settings:** `app_settings` key `'sales'`
- **Database files:** `database/15_sales.sql`
- **Tables:** `dc_lines`, `delivery_challans`, `sales_invoices`, `sales_orders`, `si_lines`, `so_lines`
- **Database functions (business rules):** `apply_receipt`, `can_see_sales`, `can_sell`, `cancel_dc`, `cancel_invoice`, `create_dc`, `create_invoice`, `receive_invoice_payment`, `sales_receivables`, `sales_setting`, `save_sales_settings`, `save_so`, `si_refresh`, `so_action`, `so_from_quote`, `so_recalc`, `so_refresh`, `trg_receipt_invoice`, `unapplied_receipts`
- **Screens and code:** `src/pages/Sales.jsx`
- **Menu routes:** `#/dash/sales`, `#/sales`

### 4.5 Store and inventory: items, stock, movements, gate passes

- **Access module key:** `store`
- **Database files:** `database/03_master_admin_and_items.sql`, `database/06_store_stock_gatepass.sql`
- **Tables:** `gate_pass_lines`, `gate_passes`, `item_categories`, `items`, `stock_ledger`, `stock_move_lines`, `stock_moves`, `stores`
- **Database functions (business rules):** `assert_no_negative`, `can_use_store`, `cancel_stock_move`, `create_gate_pass`, `gate_pass_cancel`, `gate_pass_exit`, `gate_pass_return`, `post_stock_move`
- **Screens and code:** `src/pages/Items.jsx`, `src/pages/Stock.jsx`, `src/pages/Moves.jsx`, `src/pages/GatePasses.jsx`, `src/components/MoveForm.jsx`, `src/components/GatePassForm.jsx`, `src/pages/ModuleDash.jsx`
- **Menu routes:** `#/dash/store`, `#/stock`, `#/moves`, `#/gatepasses`, `#/items`

### 4.6 Purchase: requests, purchase orders, suppliers, supplier bills

- **Access module key:** `purchase`
- **Owner-editable settings:** `app_settings` key `'purchase'`
- **Database files:** `database/11_purchase.sql`
- **Tables:** `po_lines`, `po_receipts`, `purchase_orders`, `purchase_request_lines`, `purchase_requests`, `supplier_bill_lines`, `supplier_bills`, `supplier_payments`, `suppliers`
- **Database functions (business rules):** `bill_action`, `bill_paid`, `can_see_purchase`, `cancel_supplier_payment`, `create_supplier_bill`, `decide_pr`, `notify_module`, `pay_supplier`, `payables`, `po_action`, `po_recalc`, `pur_setting`, `receive_po`, `save_po`, `save_supplier`, `submit_pr`, `trg_po_grn_cancel`
- **Screens and code:** `src/pages/Purchase.jsx`, `src/pages/Suppliers.jsx`, `src/pages/Payables.jsx`
- **Menu routes:** `#/dash/purchase`, `#/purchase`, `#/suppliers`, `#/payables`

### 4.7 Import: LC/TT files, shipping, duty, landed cost

- **Access module key:** `import`
- **Owner-editable settings:** `app_settings` key `'import'`
- **Database files:** `database/14_import.sql`
- **Tables:** `alert_sent`, `clearing_agents`, `hs_codes`, `import_costs`, `import_files`, `import_lines`, `import_log`, `import_receipts`
- **Database functions (business rules):** `add_import_cost`, `can_see_import`, `cancel_import_cost`, `imp_head`, `imp_setting`, `import_action`, `import_alerts`, `import_duty_estimate`, `import_landed_cost`, `is_system`, `notify_import_alerts`, `pay_import_cost`, `receive_import`, `save_clearing_agent`, `save_hs_code`, `save_import`, `save_import_settings`
- **Screens and code:** `src/pages/Import.jsx`
- **Menu routes:** `#/dash/import`, `#/import`, `#/import-setup`

### 4.8 Projects: BOM, milestones, costing, bank guarantees

- **Access module key:** `projects`
- **Database files:** `database/17_projects.sql`
- **Tables:** `guarantees`, `project_bom`, `project_costs`, `project_diary`, `project_milestones`, `projects`
- **Database functions (business rules):** `add_diary`, `add_project_cost`, `bill_milestone`, `can_edit_project`, `can_see_project`, `cancel_project_cost`, `link_bill_project`, `milestone_done`, `project_action`, `project_match`, `project_material`, `project_summary`, `projects_overview`, `save_guarantee`, `save_milestones`, `save_project`, `save_project_bom`
- **Screens and code:** `src/pages/Projects.jsx`
- **Menu routes:** `#/dash/projects`, `#/projects`

### 4.9 HR and payroll: employees, documents, attendance, advances, payroll

- **Access module key:** `hr, payroll`
- **Owner-editable settings:** `app_settings` key `'hr'`
- **Database files:** `database/09_hr_payroll.sql`, `database/20_activity_notifications_hr_documents.sql`
- **Tables:** `attendance`, `departments`, `employee_documents`, `employees`, `payroll_runs`, `payslips`, `salary_advances`, `work_sites`
- **Database functions (business rules):** `adjust_payslip`, `approve_payroll`, `decide_advance`, `employee_doc_status`, `generate_payroll`, `has_my_payslip`, `hr_setting`, `is_my_employee`, `mark_attendance`, `my_employee_id`, `pay_advance`, `pay_salaries`, `request_advance`, `run_released`, `save_employee`, `save_employee_document`, `save_hr_settings`, `verify_employee_document`
- **Screens and code:** `src/pages/Employees.jsx`, `src/pages/Attendance.jsx`, `src/pages/Advances.jsx`, `src/pages/Payroll.jsx`, `src/pages/MyHR.jsx`, `src/components/EmpDocs.jsx`
- **Menu routes:** `#/dash/hr`, `#/employees`, `#/attendance`, `#/advances`, `#/payroll`, `#/my-hr`

### 4.10 Office cash and bank, expense claims

- **Access module key:** `accounts`
- **Database files:** `database/08_cash_register.sql`, `database/13_cash_clarity.sql`
- **Tables:** `cash_accounts`, `cash_book`, `cash_transfers`, `customer_receipts`, `day_closings`, `expense_claims`
- **Database functions (business rules):** `cancel_receipt`, `cash_post`, `cash_transfer`, `close_day`, `decide_expense`, `notify_payers`, `pay_expense`, `receivables`, `record_receipt`, `save_cash_account`, `submit_expense`, `trg_advance_approved`, `trg_claim_approved`
- **Screens and code:** `src/pages/Cash.jsx`, `src/pages/Expenses.jsx`
- **Menu routes:** `#/cash`, `#/expenses`

### 4.11 Accounts: general ledger, financial statements, sales tax, bank reconciliation

- **Access module key:** `accounts`
- **Owner-editable settings:** `app_settings` key `'accounts'`
- **Database files:** `database/16_accounts.sql`
- **Tables:** `gl_accounts`, `journal`, `journal_lines`
- **Database functions (business rules):** `bank_clear`, `bank_unclear`, `cancel_manual_jv`, `gl_acc`, `gl_balances`, `gl_from_bill`, `gl_from_cash`, `gl_from_cm_cash`, `gl_from_cm_payment`, `gl_from_invoice`, `gl_from_move`, `gl_ledger`, `gl_post`, `gl_reverse`, `gl_sync_cash_account`, `item_avg_cost`, `post_manual_jv`, `save_accounts_settings`, `save_gl_account`, `tax_summary`, `trg_gl_bill`, `trg_gl_cash`, `trg_gl_cm_cash`, `trg_gl_cm_payment`, `trg_gl_invoice`, `trg_gl_move`
- **Screens and code:** `src/pages/Accounts.jsx`
- **Menu routes:** `#/dash/accounts`, `#/accounts`

### 4.12 Client Management: service clients, complaints, billing, recovery, Day Book

- **Access module key:** `cms`
- **Owner-editable settings:** `app_settings` key `'cms'`
- **Database files:** `database/12_client_management.sql`, `database/21_cm_photo_cash_hold.sql`, `database/22_day_book_accounts.sql`
- **Tables:** `app_settings`, `cm_bills`, `cm_cash`, `cm_clients`, `cm_complaint_log`, `cm_complaints`, `cm_day_close`, `cm_payments`, `cm_staff`, `cm_systems`
- **Database functions (business rules):** `cm_add_account`, `cm_add_bill`, `cm_bill_status`, `cm_box_balance`, `cm_cancel_bill`, `cm_cancel_payment`, `cm_cash_cancel`, `cm_cash_decide`, `cm_cash_entry`, `cm_cash_holding`, `cm_close_day`, `cm_complaint_action`, `cm_complaint_create`, `cm_complaint_invoice`, `cm_complaint_photo`, `cm_dues`, `cm_generate_bills`, `cm_import`, `cm_last_close`, `cm_lvl`, `cm_month_report`, `cm_need`, `cm_next_complaint_no`, `cm_notify`, `cm_record_payment`, `cm_save_client`, `cm_save_settings`, `cm_save_staff`, `cm_set_account`, `cm_setting`, `cm_staff_balance`, `extra_alerts`, `run_extra_alerts`
- **Screens and code:** `src/pages/cm/Dashboard.jsx`, `src/pages/cm/Clients.jsx`, `src/pages/cm/Complaints.jsx`, `src/pages/cm/Billing.jsx`, `src/pages/cm/Cash.jsx`, `src/pages/cm/Setup.jsx`, `src/pages/cm/common.jsx`, `src/api/demoCm.js`
- **Menu routes:** `#/cm`, `#/cm-clients`, `#/cm-complaints`, `#/cm-billing`, `#/cm-recovery`, `#/cm-cash`, `#/cm-setup`

### 4.13 Service, warranty and AMC (older module, hidden from the menu; replaced by Client Management)

- **Access module key:** `service`
- **Owner-editable settings:** `app_settings` key `'service'`
- **Database files:** `database/10_service_warranty.sql`
- **Tables:** `amc_contracts`, `amc_equipment`, `installations`, `service_tickets`, `service_visits`, `ticket_log`, `ticket_parts`
- **Database functions (business rules):** `amc_covering`, `cancel_amc`, `create_ticket`, `issue_parts`, `record_receipt`, `request_parts`, `save_amc`, `save_installation`, `service_dues`, `svc_setting`, `ticket_action`, `visit_action`
- **Screens and code:** `src/pages/Service.jsx`, `src/pages/Equipment.jsx`, `src/pages/Amc.jsx`
- **Menu routes:** `#/service`, `#/equipment`, `#/amc`

### 4.14 Assets, vehicles and documents

- **Access module key:** `assets`
- **Database files:** `database/18_tenders_assets_documents.sql`
- **Tables:** `asset_log`, `assets`, `documents`
- **Database functions (business rules):** `asset_action`, `can_see_document`, `save_asset`, `save_document`
- **Screens and code:** `src/pages/Assets.jsx`, `src/pages/Documents.jsx`
- **Menu routes:** `#/dash/admin`, `#/assets`, `#/documents`

### 4.15 CEO dashboard and reports

- **Access module key:** `reports`
- **Database files:** `database/19_reports.sql`
- **Database functions (business rules):** `ceo_dashboard`, `stock_valuation`
- **Screens and code:** `src/pages/Ceo.jsx`
- **Menu routes:** `#/ceo`, `#/reports`

### 4.16 Alerts engine (expiries, deadlines, cash held by staff)

- **Access module key:** `all modules`
- **Database files:** `database/18_tenders_assets_documents.sql`, `database/20_activity_notifications_hr_documents.sql`, `database/21_cm_photo_cash_hold.sql`
- **Database functions (business rules):** `cm_cash_holding`, `employee_names`, `extra_alerts`, `run_daily_alerts`, `run_extra_alerts`, `site_names`, `upcoming_alerts`
- **Screens and code:** `.github/workflows/backup-and-alerts.yml`

---

## 5. Rules every change must follow

1. **Database first.** Any rule about money, stock, access or totals goes into a SQL function or trigger, not only into the screen.
2. **Never edit an old migration.** Add the next number (`database/23_your_change.sql`). Write it so it can run twice safely: `create table if not exists`, `add column if not exists`, `create or replace function`, `drop policy if exists` before `create policy`.
3. **Both data layers.** A new API function goes into `src/api/supabaseApi.js` *and* the matching demo file (`demoApi.js`, `demoErp.js` or `demoCm.js`), with the same name and result shape.
4. **Access checks in SQL** use `access_level('module')` or `is_master()`; in screens use `useApp().lvl('module')` and `me.is_master`.
5. **Settings, not constants.** Anything a manager might want to change (limits, rates, lists, terms) is a key in that module's `app_settings` row and gets a field on its settings screen.
6. **Design:** brand colour is the CSS variable `--navy` at the top of `src/styles.css` (ASG red `#990000`); text labels only, no icons or emojis; all UI text in English.
7. **Test before release:** build, open the demo on desktop (1366 px) and phone (390 px) widths, run the module through its whole flow.

---

## 6. Changing the ERP for another company or industry

### 6.1 Changes that need no code

| Need | Where |
|---|---|
| Who sees which module | *Users & Access*: per-user level for each module, or Master Admin |
| Approval limits, tax rates, payment terms, document terms | Settings screen of each module (Quotations, Purchase, Sales, Import, Accounts) |
| Working days, weekly off, late and half-day rules, overtime, document types for staff | *HR settings* |
| System types and warranty months, expense heads, payment accounts, cash-hold hours | *Client Management > Setup* and *Day Book > Account heads* |
| Who gets notified about what | *Users & Access > Notification settings* |
| Stores, items, departments, sites | Their own screens |

### 6.2 Rename the product and change the brand

| What | File |
|---|---|
| Company name and product name in the menu | `src/App.jsx` (brand block at the top of the sidebar) |
| Login page text | `src/pages/Login.jsx` |
| Brand colour | `--navy` and related variables at the top of `src/styles.css` |
| Name, address and tax numbers on printed documents | Letterhead fields in the Quotations settings (`app_settings` key `quotation`); used by quotation, invoice, receipt and purchase order prints |
| Page title | `index.html` |

### 6.3 Turn a module off

A module the company does not need can simply be hidden:

1. Remove its lines from `ERP_NAV` in `src/App.jsx` (each line is `['/route', 'Label', 'access-gate']`).
2. Do not give anyone access to it in *Users & Access*.

The tables can stay in the database; they cost nothing when empty. Example: a trading company with no projects hides the *Projects* section; a pure service company hides *Import* and *Projects*.

### 6.4 Add a field, start to finish (worked example)

Goal: record a *warranty card number* on each installed system in Client Management.

1. **Database** — `database/23_warranty_card.sql`:
   ```sql
   alter table public.cm_systems add column if not exists warranty_card_no text;
   ```
   If the system is saved through a function (here `cm_save_client`), add the field to that function in the same file with `create or replace function` (copy the current version from `12_client_management.sql`, add one line).
2. **Live API** — in `src/api/supabaseApi.js`, make sure the select that loads systems includes the column (`select('*')` already does) and that the save call passes it.
3. **Demo API** — in `src/api/demoCm.js`, keep the field when saving a system.
4. **Screen** — in `src/pages/cm/common.jsx` (client form), add an input `Warranty card no.`; show it in the client detail table.
5. **Excel import (if used)** — add `['warranty_card_no', 'Warranty card no.', 'warranty card|card no']` to the field list at the top of `src/pages/cm/Setup.jsx` and pass it through `cm_import` in the same SQL file.
6. **Release** — commit, push (site updates itself), then *Actions > Apply database migrations* with `23`.

### 6.5 Add a new module (checklist)

1. **Access key:** add it to the `user_access_module_check` constraint in your new SQL file (copy how `18_tenders_assets_documents.sql` added `assets`), to `MODULES` in `src/api/supabaseApi.js`, in `src/api/demoApi.js` and in `supabase/functions/admin-users/index.ts` (then redeploy the function), and to `MODS` in `src/pages/Users.jsx`.
2. **Database file** `database/NN_module.sql`: tables, row-level security policies (`enable row level security` + policies using `access_level('key')`), SQL functions for every action that changes data, an `audit_log` trigger (copy from an existing module), and a settings row if needed.
3. **API:** functions in `supabaseApi.js` + the demo file.
4. **Screens:** one file per screen in `src/pages/`, using `components/kit.jsx` (KPIs, tabs, tables, forms) and `components/ui.jsx` (modal, ask, loading).
5. **Menu and route:** a section in `ERP_NAV` and a `<Route>` in `src/App.jsx` (screens load on demand with `lazy()`).
6. **Dashboard (optional):** add tiles in `src/pages/ModuleDash.jsx`; add KPIs to `ceo_dashboard()` in a new SQL file.
7. **Alerts (optional):** add rows to `extra_alerts()` so deadlines appear in the bell and in the 3-hourly job.

### 6.6 Industry recipes

| Industry | Keep | Hide | Add or change |
|---|---|---|---|
| **Trading / distribution** | CRM, Sales, Store, Purchase, Import, Accounts, HR | Projects, Client Management | Price lists per customer group (new table + rate lookup in `save_so`); batch or expiry numbers on stock lines |
| **Manufacturing** | Store, Purchase, Import, Sales, Accounts, HR, Projects | Client Management | Bill of materials and production orders: reuse `project_bom` as a recipe, add `production_orders` that issue raw material (Stock Out) and receive finished goods (Stock In) through `post_stock_move` |
| **Construction / contracting** | Projects, Tenders, Purchase, Store, Accounts, HR, Assets | Client Management, Import | Sub-contractor bills (copy supplier bills with a project link); retention money on milestone invoices |
| **After-sales service / maintenance (like ASG)** | Client Management, Store, Accounts, HR | Import, Projects | Preventive visit schedules (see `10_service_warranty.sql` AMC visits), technician mobile view |
| **Security / facility services** | HR and Payroll, Client Management, Assets, Accounts | Import, Sales orders | Guard rosters per site (attendance already supports sites); monthly fee bills (already in Client Management, hidden in UI) |
| **Clinic / school / any membership business** | Client Management (as members/patients), Accounts, HR | Store (if no stock), Import, Projects | Rename labels (Client → Patient/Student, Complaint → Visit/Request) in the CM screens; monthly fee bills |

---

## 7. Testing

- **Demo mode** is the fastest test: build with no database settings and every module runs on realistic sample data (`src/api/demo*.js`).
- **Database rules** can be tested on a local PostgreSQL 16+: apply the migrations in order and call the SQL functions as different users (`set role authenticated; select set_config('request.jwt.claim.sub', '<user id>', false);`).
- **Screens:** check desktop (1366 px) and phone (390 px) widths; there must be no sideways scrolling.

## 8. Releasing changes

1. Code change → commit → push to `main` → the *Deploy to cPanel* action uploads the site.
2. Database change → new numbered SQL file → push → *Actions > Apply database migrations* → enter the new number(s). It backs up first and stops at the first error, so a failed file changes nothing.

## 9. Security notes

- The publishable (anon) key in `.env.production` is meant to be public; real protection is row-level security in the database. Every new table must enable it.
- The service (secret) key and the database password must never be in the code or the app. They live only in Supabase and in GitHub secrets.
- Each new company gets its own Supabase project and keys. Never point two companies at one database.
- Master Admins see everything. Give module levels instead wherever possible, and switch on two-step login for Master Admins.

## 10. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Site shows "Forbidden" or "Not found" on cPanel | Files were uploaded to a different folder than the subdomain's document root. Point the FTP account at the document root and deploy again. |
| Every screen is empty after login | The user is approved but has no module access. Give access in *Users & Access*. |
| "permission denied" errors | The SQL file for that module was not applied, or row-level security has no policy for this user. Apply the missing migration. |
| Database "paused" message from Supabase | Free projects pause after about a week without use. Resume in the dashboard; the 3-hourly alerts job keeps it active. |
| Migration action cannot connect | `SUPABASE_DB_URL` secret must be the *Session pooler* URI with the current database password. |
| Invite email not received | Check spam; set up SMTP with your domain (SPF/DKIM) in Supabase *Authentication > Emails*. |


## 5. Zimbis Knitwears textile customization

The ERP branding is set to ZIMBIS Knitwears Pvt. Ltd. The new **Production & Dyeing** menu is available to users with Store access. It currently provides:

- Customer/exporter job cards with PO reference, service scope, fabric construction, yarn count, target GSM, colour, kg quantity, rate/kg and delivery date.
- Job workflow stages: Received, Knitting, Grey Inspection, Dyeing, Finishing, Final QC, Ready, Dispatched and Closed.
- Dye batch register with batch number, job link, machine, recipe reference, shade, input kg, date and batch status.
- QC inspection records with inspected, passed and rejected kg plus defect notes.
- Teal/charcoal Zimbis branding and a responsive operations dashboard.

### Database upgrade

For an existing Supabase deployment, apply `database/23_textile_operations.sql` in the Supabase SQL Editor. For a fresh installation, `INSTALL_DATABASE.sql` already includes this migration. The new tables use the existing Store access levels and audit-log trigger.

**Scope note:** This is the first textile-operations customization layer. Yarn lot traceability, machine capacity/planning, dye recipe chemical calculations, process-wise stock ledger, subcontractor challans, lab-dip approval, shade matching, roll/lot traceability, costing absorption and export documentation are not yet implemented and should be added before production go-live.
