# Comprehensive System Specification & Implementation Guide
## Japan Retail Stock, Sales, and Billing System (Omni-Channel & Bilingual)

## 1. Project Overview & Operational Context
- **Target Market Location:** Japan (Strictly compliant with Japanese tax regulations, JPY currency, Japan Standard Time JST, and domestic logistics standards).
- **Deployment & Access Model:** Hosted on a Public Domain (e.g., Vercel or VPS protected by Cloudflare WAF). Public routes are prepared for future e-commerce expansion, while all management, inventory, and point-of-sale features are strictly restricted to authenticated internal staff via **Protected Routes & Middleware**.
- **Supported Languages:** Bilingual interface and master data:
  - **Thai (TH):** For staff/admin management and internal operations.
  - **Japanese (JA):** For system UI, product displays, and legal receipts/invoices.
- **Core Objectives:** Centralized real-time inventory management, multi-tier pricing, dynamic consumption tax calculation (supporting standard, reduced, and custom rates), flexible fulfillment (Store Pickup vs. Home Delivery), and enterprise-grade security against reverse engineering and internal data leaks.

---

## 2. Recommended Technology Stack & Tools
- **Frontend (Web App):** 
  - Framework: **Next.js (React)** with TypeScript and Tailwind CSS.
  - Rendering Strategy: **Server-Side Rendering (SSR)** and Server Actions to ensure all pricing, cost calculations, and business logic remain hidden on the server, preventing client-side inspection (Reverse Engineering protection).
- **Backend & API:** 
  - Runtime: **Node.js** with **TypeScript** (NestJS or Express framework structured in a Modular Monolith architecture).
  - API Security: JWT authentication stored in **HttpOnly Cookies**, Rate Limiting, and HMAC Request Signing.
- **Database & Storage:** 
  - Database: **PostgreSQL** (managed via Supabase or self-hosted Docker container).
  - Security: **Row-Level Security (RLS)** enabled on all sensitive tables to enforce strict data isolation.
- **Infrastructure & DevOps:** 
  - Containerization: **Docker & Docker Compose**.
  - Hosting: Vultr VPS (Tokyo/Osaka region) or Vercel.
  - Edge Security: **Cloudflare** (WAF, DDoS protection, SSL/TLS encryption, Bot management).

---

## 3. Core Modules & Functional Requirements

### A. Inventory & Product Master (Bilingual)
- **Product Entity:** 
  - `id`, `sku`, `barcode`, `name_ja` (Japanese name for legal receipts), `name_th` (Thai name for staff/admin search), `category_id`, `tax_rate_id` (relational link to dynamic tax rates), `cost_price` (restricted to Owner/Admin role), `stock_quantity`.
- **Multi-Tier Pricing Matrix:** 
  - Support multiple price levels: Walk-in Retail Price, Member Price, VIP Price, and B2B/Wholesale Price.
- **Real-Time Stock Deduction:** 
  - Stock must deduct instantly upon transaction completion, preventing double-selling between in-store sales and online manual orders.

### B. Dynamic Tax Engine & Qualified Invoice System (インボイス制度)
- **Dynamic Tax Rates Master Table (`tax_rates`):**
  - Instead of hardcoding only 8% and 10%, the system uses a relational `tax_rates` table (`id`, `name`, `rate_percentage`, `is_active`) to support standard rates, reduced rates, and custom rates (e.g., 2%, 5%, or any future adjustments).
- **Product Tax Mapping:**
  - Each product links to a `tax_rate_id`, allowing flexible assignment of different tax rates per product.
- **Qualified Invoice Requirements:**
  - Generated receipts/invoices must display the store's **Registered Invoice Issuer Number (適格請求書発行事業者の登録番号 - T-Number)**, sub-totals separated by each active tax rate, and total consumption tax collected according to National Tax Agency (NTA) standards.
- **Currency & Rounding:**
  - Japanese Yen (JPY) - Integer-based calculations with standard NTA rounding rules.

### C. In-Store Sales & Guest Checkout (POS-like Web Interface)
- **Authentication & RBAC:** Staff login with restricted roles (No access to cost prices, profit margins, or system settings).
- **Customer Options (CRM vs. Guest):**
  - **Member Lookup:** Search by phone number to pull existing customer profiles and membership pricing.
  - **Guest Checkout / Walk-in (一般顧客):** A quick-action button for customers who do not wish to provide phone numbers or personal data. Transactions under this mode proceed instantly without mandatory customer fields.
- **Anonymous Receipt Generation (Simplified Invoice):**
  - For walk-in sales without customer profiles, the system generates a standard **Simplified Qualified Invoice (適格簡易請求書 / レシート)** compliant with Japanese NTA rules (omitting buyer name for retail sales under ¥10,000, displaying T-Number, tax breakdowns, and JPY currency).
- **Fulfillment Selection:** Choose between **Store Pickup (店舗受取)** or **Home Delivery (自宅配送)**.
- **Payment Processing:** Cash (with automated change calculation), Credit Card, QR Code / PayPay / IC Cards (Suica/Pasmo).

### D. Online Social Order Entry (Admin-Assisted for Facebook / Line / IG)
- **Lead & Customer Profiling:** Capture social channel tags (Facebook, Line, IG), customer name, Japanese postal code (7 digits `〒 XXX-XXXX` with auto-filling Prefecture/City/Town), and detailed shipping address.
- **Order Creation & Pricing:** Admins build carts, apply special social promotional pricing, and calculate shipping fees.
- **Fulfillment & Shipping:**
  - Support Japanese domestic carriers: **Yamato Transport (クロネコヤマト)**, **Sagawa Express (佐川急便)**, and **Japan Post (日本郵便)**.
  - Input and track **Tracking Numbers** and generate shipping labels.
- **Payment & Slip Verification:** Upload customer bank transfer slips (銀行振込) or Cash on Delivery (代金引換 / Daibiki with fee calculation), verify, and approve to trigger real-time stock deduction.

### E. Bilingual Localization & Translation Caching System
- **Translation Library & Free API Integration:**
  - Use a lightweight translation library or wrapper connected to a free-tier translation API (e.g., Google Translate Free API / LibreTranslate) to dynamically translate UI labels or unstructured product notes between Thai and Japanese.
- **Database Translation Cache (`translations` table):**
  - Schema: `id`, `source_text`, `source_language`, `target_language`, `translated_text`, `created_at`.
  - **Caching Mechanism:**
    1. Before sending any request to the external free-tier translation API, the backend middleware must query the local `translations` cache table.
    2. If the exact `source_text` and `target_language` exist in the database, return the stored `translated_text` instantly.
    3. If not found, call the free-tier translation API **once**, store the result immediately into the `translations` table, and then return it.
    * **Purpose:** This prevents redundant API calls and completely eliminates the risk of hitting API rate limits on free-tier versions.

---

## 4. Security Architecture & Anti-Reverse Engineering Measures
1. **Zero Client-Side Business Logic:** All pricing rules, tax computations, and inventory validations are processed on the Node.js backend. Frontend only renders UI views.
2. **Code Obfuscation:** If any client-side build is deployed, apply advanced obfuscation (e.g., Jscrambler) to protect source code from reverse engineering.
3. **Session Security & RBAC:** Enforce strict Role-Based Access Control (Owner, Admin, Staff) with short-lived JWT tokens in HttpOnly Cookies and automatic idle timeout.
4. **Audit Logging:** Record immutable logs for sensitive actions (price overrides, inventory adjustments, order deletions, user logins) to prevent internal fraud.
5. **Database Hardening:** PostgreSQL RLS policies combined with Cloudflare WAF protection against automated scrapers and SQL injection.