# ZIMBIS Knitwears Pvt. Ltd. — Textile & Dyeing ERP

ERP source customized for a knitted-fabric manufacturer and dyeing/processing job-work provider serving textile export companies.

## Current application modules

- Existing ERP: CRM, quotations, sales, purchase, inventory/store, accounts, HR/payroll, reports and administration.
- Textile Operations: customer job cards, job-work scope, dyeing batch register and fabric QC inspection.
- Stack: React 19, Vite, Supabase (PostgreSQL/Auth/Storage), GitHub Actions.

> Textile production functionality is an initial customization, not a complete production/MRP suite. Yarn-lot traceability, knitting-machine scheduling, dye recipe formulation, chemical issue/return, roll-level tracking, lab-dip approval and detailed job costing are planned extensions.

## Run locally

Requirements: Node.js 22 or compatible current LTS and npm.

```bash
npm ci
npm run dev
```

The app starts in demo mode when Supabase environment variables are empty.

## Supabase configuration

1. Create a Supabase project.
2. Copy `.env.example` to `.env.production` for a production build (or `.env.local` for local development).
3. Set:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY` (publishable/anon key only)
4. Apply the SQL migrations in `database/` in numerical order to a fresh database, or apply only the new textile migration to an existing installation that already has migrations 01–22:

```bash
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f database/23_textile_operations.sql
```

Never put a Supabase service-role/secret key, database password, or FTP password in frontend environment variables or commit them to Git.

## Build

```bash
npm ci
npm run build
npm run preview
```

The production output is in `dist/`.

## Push this project to GitHub

Create an empty repository on GitHub, for example `zimbis-knitwears-erp`. Do not initialize it with a README or license because this folder already contains project files.

Then, from this project folder:

```bash
git init
git add .
git commit -m "Initial Zimbis Knitwears textile ERP"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/zimbis-knitwears-erp.git
git push -u origin main
```

Replace `YOUR-USERNAME` with your GitHub username. GitHub will prompt you to authenticate.

## GitHub Actions

The repository includes workflows for cPanel deployment, database migrations, and database backup/alerts. They require GitHub repository secrets/variables and remain inactive where their guard variables are not enabled.

Configure secrets under **Settings → Secrets and variables → Actions** only when you are ready:
- `SUPABASE_DB_URL` — database connection string, for backup/migration workflows.
- `FTP_SERVER`, `FTP_USERNAME`, `FTP_PASSWORD` — only if enabling cPanel deployment or optional off-site backup.

For cPanel deployment, set repository variable `CPANEL_DEPLOY` to `on` and optionally `CPANEL_DIR`. Do not enable until the hosting target and credentials have been verified.

## Important deployment notes

- Test in a staging Supabase project before applying schema changes to production.
- Back up the database before migrations.
- Review Row Level Security policies and assign least-privilege user access.
- Never commit `.env`, `.env.local`, `.env.production`, credentials, database dumps, or customer data.
- Run `npm run build` and test login, role access, job cards, dye batches and QC before production use.

## Repository layout

- `src/` — React application
- `database/` — ordered SQL migrations; `23_textile_operations.sql` adds textile job cards, dye batches and QC inspections
- `supabase/` — Supabase Edge Functions
- `.github/workflows/` — CI/CD, migration and backup workflows
