# Freelancer Milestone Escrow & Automated Invoicing Platform

A production-grade fintech escrow, double-entry ledger, and automated invoicing platform built with **NestJS + TypeScript**, **PostgreSQL 16 + Prisma**, **Stripe Connect (with Dev Simulator)**, and **Angular 19 (Standalone + Signals) + Tailwind CSS**.

## Architecture

```mermaid
flowchart LR
    UI["Angular 19 SaaS UI (:4200)"] -->|JWT + Idempotency-Key| API["NestJS API (:3000)"]
    Stripe["Stripe Connect / Dev Simulator"] -->|PaymentIntent & Transfer| API
    API -->|Serializable ACID Ledger| PG[("PostgreSQL 16")]
    API -->|PDFKit Stream| PDF["Downloadable PDF Receipts"]
    Cron["@nestjs/schedule Overdue Job"] -->|Deduplicated Reminders| PG
```

## Key Engineering Highlights
- **Immutable Double-Entry Ledger (PostgreSQL ACID):** Every funding, payout release, dispute refund, and mediation split writes append-only `DEBIT` and `CREDIT` legs (`ledger_entries` guarded by a PostgreSQL `BEFORE UPDATE OR DELETE` trigger) across `CLIENT_EXTERNAL`, `ESCROW_HOLD`, `PLATFORM_FEE`, and `FREELANCER_PAYOUT` where every transaction strictly sums to `$0.00`.
- **Idempotent Checkout (`Idempotency-Key`):** Session-safe funding and release endpoints hash request payloads and cache responses per `(userId, key)` so retries never double-charge and payload mismatches return `409 Conflict`.
- **Stripe Connect + Zero-Config Dev Simulator:** Supports live Stripe Connect `PaymentIntent` + `Transfer` + webhook signature verification via `.env`, or runs out-of-the-box in **Dev Simulator Mode** with zero API keys required.
- **Dispute / Hold State Machine:** Supports `DRAFT → FUNDED → SUBMITTED → RELEASED`, plus `DISPUTED` escrow holds resolved by an Escrow Mediator via **Full Refund**, **Full Release**, or **Custom Split** (e.g., 50/50).
- **Automated PDF Receipts & Scheduled Reminders:** Generates itemized PDF receipts (`pdfkit`) with ledger transaction audit trails, and runs an hourly `@nestjs/schedule` cron job (plus manual trigger) for overdue milestone reminders.

## Double-Entry Accounting Model

| Lifecycle Event | Debit Leg(s) | Credit Leg(s) | Net Imbalance |
| :--- | :--- | :--- | :--- |
| **Fund Milestone** (`$1,000`) | `CLIENT_EXTERNAL` (`$1,000`) | `ESCROW_HOLD` (`$1,000`) | `$0.00` |
| **Release Payout** (`$1,000`, 10% fee) | `ESCROW_HOLD` (`$1,000`) | `PLATFORM_FEE` (`$100`), `FREELANCER_PAYOUT` (`$900`) | `$0.00` |
| **Dispute Refund** (`$1,000`) | `ESCROW_HOLD` (`$1,000`) | `CLIENT_EXTERNAL` (`$1,000`) | `$0.00` |
| **Dispute Split** (`50%` refund / `50%` payout) | `ESCROW_HOLD` (`$1,000`) | `CLIENT_EXTERNAL` (`$500`), `PLATFORM_FEE` (`$50`), `FREELANCER_PAYOUT` (`$450`) | `$0.00` |

## Quick Start (Docker Compose)

```bash
cp .env.example .env
docker compose up --build
```

- **Angular Dashboard:** http://localhost:4200
- **Swagger / OpenAPI Docs:** http://localhost:3000/api/docs
- **PostgreSQL 16 (Host Port):** `localhost:5433`

### Seeded Demo Accounts (Password: `Password123!`)
- **Client:** `client@demo.com`
- **Freelancer:** `freelancer@demo.com`
- **Escrow Mediator (Admin):** `admin@demo.com`

## Running Tests Locally

```bash
# Backend (Prisma generate + NestJS build + Jest test suite)
cd backend
npm ci
npx prisma generate
npm run build
npm test

# Frontend (Angular 19 production build)
cd frontend
npm ci
npm run build
```
