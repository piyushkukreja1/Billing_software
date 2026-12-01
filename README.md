# Deepak Electronics — Inventory & Estimate Manager

A private, mobile-first web application built for **DEEPAK ELECTRONICS** and designed for daily use on **iPhone Safari**.

- **Inventory & Price Manager**: Fast database-side search across thousands of products, Excel (`.xlsx`) and CSV (`.csv`) import with column mapping, Add New vs. atomic Replace Existing Inventory modes, and full Excel/CSV export.
- **Fast Estimate Creator & A5 PDF Generator**: Rapid product autocomplete, automatic sale-price selection, automatic field-to-field focus navigation (`Item → Quantity → Rate → Amount → Add → Next Item`), manual amount overrides, Indian numbering amount-in-words, database-backed draft recovery, and exact **A5 Portrait (148 mm × 210 mm)** black-and-white printable PDFs matching your shop's printed estimate format.
- **Independent Deployment**: Designed to run in its own **new GitHub repository**, **new Supabase project**, and **new Vercel project** without touching your existing live inventory website.

---

## Technology Stack & Security Highlights

- **Next.js `16.4.6`** (App Router + `src/proxy.ts` server-side authentication)
- **React `19.2.0`**, **TypeScript `5.9.3`**, **Tailwind CSS `3.4.18`**
- **Supabase PostgreSQL + Auth + SSR** (`@supabase/supabase-js@2.120.0`, `@supabase/ssr@0.12.7`)
- **Maintained Spreadsheet Libraries**: `read-excel-file@9.3.20`, `write-excel-file@4.1.1`, `papaparse@5.5.3` (avoids vulnerable `xlsx@0.18.5` and `exceljs` transitive advisories)
- **Vector PDF Engine**: `pdf-lib@1.17.1` + `@pdf-lib/fontkit@1.1.1` with bundled `Inter-Regular.otf` and `Inter-Bold.otf` fonts supporting the Indian Rupee symbol (`₹`) natively
- **Node.js**: `>=22.12.0` (Vercel Node 22 LTS)
- **Database Security**: Administrator allowlist (`public.app_admins`), Row Level Security (RLS) on every table, fixed `search_path` on all PostgreSQL functions, atomic `import_replace_inventory` and `save_estimate_atomic` RPC transactions, and `ON DELETE SET NULL` foreign keys so editing, deleting, or replacing inventory never affects saved estimates.

---

## Step-by-Step Setup Guide (iPhone-Friendly)

Everything below can be done directly from your **iPhone Safari** browser. Your existing website, GitHub repository, Supabase project, and Vercel project will stay completely untouched.

### Part 1: Set Up Your New Supabase Database

#### 1. Create a New Supabase Project
1. Open Safari on your iPhone and go to [https://supabase.com/dashboard](https://supabase.com/dashboard).
2. Sign in and tap **New Project** (choose your organization).
3. Enter a new project name, such as `deepak-electronics-v2`.
4. Choose a strong database password and select the region closest to you (e.g., **Mumbai — ap-south-1**).
5. Tap **Create new project** and wait ~2 minutes until the database is ready.

#### 2. Open the Supabase SQL Editor
1. In your new Supabase project, open the left menu (tap the menu icon at the top-left on iPhone).
2. Tap **SQL Editor**.
3. Tap **+ New query**.

#### 3. Run the Supplied `supabase/schema.sql`
1. Open the file `supabase/schema.sql` from this project (you can unzip `deepak-electronics-inventory-estimate.zip` in the iPhone **Files** app and open `supabase/schema.sql` to copy all text).
2. Paste the **entire** contents of `supabase/schema.sql` into the Supabase SQL Editor.
3. Tap **Run**.
4. Confirm you see `Success. No rows returned`. (This script is idempotent and safe to run again.)

#### 4. Disable Public Sign-Ups
1. In the left menu, go to **Authentication → Sign In / Providers** (or **Authentication → Settings**).
2. Under **User Signups**, turn **OFF** *"Allow new users to sign up"*.
3. Tap **Save**. This ensures strangers cannot create accounts.

#### 5. Create Your Administrator Account
1. In the left menu, go to **Authentication → Users**.
2. Tap **Add user → Create new user**.
3. Enter your administrator email address and a strong password.
4. Turn **ON** *"Auto Confirm User?"* so you can sign in right away.
5. Tap **Create user**.

#### 6. Find Your Administrator UUID
1. On the **Authentication → Users** list, locate the user you just created.
2. Copy the **User UID** (it looks like `a1b2c3d4-e5f6-7890-abcd-ef1234567890`).

#### 7. Add Your UUID to the Administrator Allowlist
1. Return to **SQL Editor → + New query**.
2. Paste this command, replacing the placeholder with your actual User UID:
   ```sql
   insert into public.app_admins (user_id)
   values ('PASTE-YOUR-USER-UID-HERE')
   on conflict do nothing;
   ```
3. Tap **Run**.
4. Verify your allowlist entry:
   ```sql
   select * from public.app_admins;
   ```
   You should see 1 row with your UUID.

#### 8. Find Your Supabase Project URL
1. Go to **Project Settings → API** (or **Data API**).
2. Copy the **Project URL** (starts with `https://` and ends with `.supabase.co`).

#### 9. Find Your Supabase Anon / Publishable Key
1. On the same **Project Settings → API** page, copy the **anon / public** key (also labeled **Publishable key**).
2. **Important:** Never copy or use the `service_role` / `secret` key in Vercel or frontend code.

#### 10. Note Your Two Environment Variables
You will enter these two values into Vercel in Step 14:
- `NEXT_PUBLIC_SUPABASE_URL` = your Project URL
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` = your Anon / Publishable key

---

### Part 2: Upload the Project to a New GitHub Repository (iPhone Workflow)

> **Important Warning about ZIP files on GitHub:**
> Uploading `deepak-electronics-inventory-estimate.zip` directly into a GitHub repository will **NOT** unpack the folders — Vercel will fail to build because it will only see one `.zip` file instead of `package.json` and `src/`. You must upload the **unpacked folder contents** so `package.json` sits at the root of the repository.

#### 11. Create a New GitHub Repository
1. Open [https://github.com](https://github.com) in Safari and sign in.
2. Tap **+ → New repository**.
3. Name it `deepak-electronics-manager` (or any new name — do not use your existing repo).
4. Set visibility to **Private** (recommended).
5. Leave *"Add a README"* unchecked, then tap **Create repository**.

#### 12. Upload the Complete Unpacked Project from iPhone
Choose whichever mobile-friendly method is easiest for you:

- **Option A — Using Working Copy (Best iPhone Git App, Free for basic push/pull or Pro) or a-Shell (Free on App Store):**
  1. Unzip `deepak-electronics-inventory-estimate.zip` in the iPhone **Files** app.
  2. Open **a-Shell** (free from Apple App Store) or **Working Copy**.
  3. Clone your new empty GitHub repo, copy all files from the unzipped `deepak-electronics-inventory-estimate/` folder into the repo folder (so `package.json`, `src/`, `public/`, and `supabase/` are at the top level), then commit and push:
     ```bash
     git add .
     git commit -m "Initial commit: Deepak Electronics Inventory & Estimate Manager"
     git push origin main
     ```
- **Option B — Using GitHub Codespaces Directly in iPhone Safari (No extra app needed):**
  1. In your new GitHub repo, create a tiny temporary README file so the repo has a `main` branch.
  2. Tap **Code → Codespaces → Create codespace on main** (GitHub provides free monthly Codespaces hours).
  3. Drag/upload `deepak-electronics-inventory-estimate.zip` into the Codespaces file panel.
  4. In the Codespaces terminal, run:
     ```bash
     unzip deepak-electronics-inventory-estimate.zip
     cp -r deepak-electronics-inventory-estimate/* deepak-electronics-inventory-estimate/.gitignore deepak-electronics-inventory-estimate/.env.example .
     rm -rf deepak-electronics-inventory-estimate deepak-electronics-inventory-estimate.zip
     npm install
     npm audit --omit=dev
     npm run typecheck
     npm test
     npm run build
     git add .
     git commit -m "Initial production release"
     git push origin main
     ```
     *(Bonus: running `npm install` in Codespaces also generates a verified `package-lock.json` and confirms the production build before Vercel deploys!)*

---

### Part 3: Deploy to a New Vercel Project

#### 13. Connect GitHub to a New Vercel Project
1. Go to [https://vercel.com/dashboard](https://vercel.com/dashboard) in Safari.
2. Tap **Add New… → Project**.
3. Find your new repository (`deepak-electronics-manager`) and tap **Import**.
4. Confirm **Framework Preset** is **Next.js** and **Node.js Version** is **22.x**.

#### 14. Configure Vercel Environment Variables
Before tapping Deploy, expand **Environment Variables** and add:
1. Key: `NEXT_PUBLIC_SUPABASE_URL` → Value: your new Supabase Project URL
2. Key: `NEXT_PUBLIC_SUPABASE_ANON_KEY` → Value: your new Supabase Anon/Publishable key

#### 15. Deploy the Application
1. Tap **Deploy**.
2. Wait 1–2 minutes for Vercel to install dependencies and build the app.
3. Once complete, tap **Visit** to open your live HTTPS URL.

---

### Part 4: Using the App on Your iPhone

#### 16. Open the Website on iPhone & Sign In
1. Open your new Vercel URL in **iPhone Safari**.
2. Sign in with the administrator email and password you created in Step 5.
3. You will land directly on the **Items** tab.

#### 17. Add to iPhone Home Screen
1. In Safari, tap the **Share** button (square with upward arrow at the bottom of Safari).
2. Scroll down and tap **Add to Home Screen**.
3. Confirm the name (**Deepak Elec**) and tap **Add**.
4. The app now opens full-screen from your Home Screen with the **DE** icon.

#### 18. Importing Your Existing Inventory Spreadsheet
- If you already have your Excel file (`.xlsx`) or CSV file (`.csv`), save it in your iPhone **Files** app.
- To migrate from your old inventory app without touching its database: export your inventory as `.xlsx` or `.csv` from your old app (or use your original master Excel sheet), then import it here.
- Note: Legacy `.xls` files should be saved as `.xlsx` or `.csv` first (in Numbers, Excel, or Google Sheets) for security.

#### 19. Using "Add New Items" Mode
1. On the **Items** tab, tap **Import Excel**.
2. Choose your `.xlsx` or `.csv` file from iPhone Files.
3. Select the worksheet (if multiple sheets exist) and verify the detected **Item Name**, **Sale Price**, and optional **Purchase Price** columns.
4. Tap **Preview & Validate** to inspect valid rows, duplicates (both in-file and already in the database), and any invalid rows (with exact Excel row numbers and reasons).
5. Select **Add New Items** and confirm. Existing items and prices are untouched; only brand-new items are added.

#### 20. Using "Replace Existing Inventory" Mode
1. Follow the same upload and preview steps above.
2. Select **Replace Existing Inventory**.
3. Tap **Export Current Inventory Backup (.xlsx)** to save a backup copy first (recommended).
4. Type `REPLACE` in capital letters and tap the red confirm button.
5. The database replaces all inventory items inside a **single atomic transaction**. If anything fails, your previous inventory stays completely intact. Existing saved estimates are **never** modified or deleted.

#### 21. Creating an Estimate
1. Tap the **Estimates** tab in the bottom bar.
2. Tap **New Estimate**.
3. Enter the **Party Name** (previously used party names appear automatically as you type).
4. **Date** (`DD-MM-YYYY`), **Day**, and **Time** (12-hour IST) fill automatically and can be adjusted anytime.

#### 22. Using the Fast Item-Entry Workflow
1. Tap the **Quick Add Product** search box and type a few letters (e.g., `PAYAL` or `PARAS`).
2. Tap the matching product — its full name and **Sale Price** fill automatically (purchase prices are never shown here), unit defaults to `Nos`, and focus jumps directly to **Quantity**.
3. Enter the quantity on the numeric keyboard and tap **Next** (or Return) → focus moves to **Rate**.
4. Keep the inventory sale price or type a custom rate for this estimate only → tap **Next** → focus moves to **Amount**.
5. **Amount** calculates automatically (`Quantity × Rate`). Leave it as calculated, or type a manual override amount (marked with a **Manual Amount** badge).
6. Tap **Add Item** (or press Done/Return) → the item is added, totals update immediately, and focus returns to the product search box for the next item.

#### 23. Editing Quantities, Prices, and Custom Items
- Tap any added item in the estimate list to edit its name, quantity, unit (`Nos`, `Pcs`, `Box`, `Set`, `Pair`, `Meter`, `Kg`), rate, or manual amount inline, or use the up/down arrows to reorder.
- Tap **+ Custom Item** to add a one-off product not in your inventory (it will not modify your inventory list).

#### 24. Saving Estimates
- Tap **Save Estimate** to save and return to the history list, or **Save & Preview PDF** to save and immediately inspect the A5 print layout.

#### 25. Recovering Unfinished Drafts
- While editing a new estimate, drafts auto-save automatically to Supabase with a live status badge (`Saving…`, `Saved`, `Offline`, or `Save failed — retry`).
- If you switch tabs, close Safari, or refresh, open the **Estimates** tab and tap **Continue Draft** at the top.

#### 26. Downloading an A5 PDF
- On the Estimate Preview screen (or directly from the **Estimates** list), tap **A5 PDF** (or **PDF**).
- The app generates a real vector **A5 Portrait (148 mm × 210 mm)** PDF with selectable text, crisp monochrome borders, Indian Rupee (`₹`) symbols, automatic multi-page headers for long estimates, and a clean filename such as `Estimate_GURUKRUPA_KHARDA_01-12-2026.pdf`.

#### 27. Printing Through iPhone Safari or AirPrint
- **Recommended on iPhone:** Tap **A5 PDF** or **Share** → select **Print** from the iPhone Share Sheet → choose your **AirPrint** printer and set Paper Size to **A5** (if supported by your printer driver).
- **Direct Browser Print:** Tap **Print** on the Preview screen to open the system print dialog using the app's `@media print` A5 stylesheet (hides navigation bars and buttons automatically).
- *Browser/Printer Note:* Web browsers cannot bypass OS printer dialogs or force paper tray selection on printers that do not expose A5 via AirPrint. Using the generated **A5 PDF** is the most reliable way to guarantee exact 148 mm × 210 mm dimensions across all printers.

#### 28. Sharing Estimates
- On the Preview screen, tap **Share** to open the native iPhone Share Sheet (send directly via WhatsApp, Mail, AirDrop, or Save to Files). On browsers without Web Share file support, it automatically falls back to downloading the PDF.

#### 29. Exporting Inventory and Estimate Backups
- Go to **Settings → Data Management** to view total item and saved estimate counts and download:
  - Full inventory as **Excel (`.xlsx`)** or **CSV (`.csv`)**
  - All saved estimates and line items as a structured **JSON backup (`.json`)**

#### 30. Updating the Website Later
- Whenever you push new code to your GitHub repository's `main` branch, Vercel automatically builds and deploys the update with zero downtime.

#### 31. Troubleshooting Common Errors
- **"Access denied. Your account is not in the authorized administrators allowlist."** → Run Step 7 in Supabase SQL Editor with your exact User UID from **Authentication → Users**.
- **"Invalid email or password" after creating a user** → Make sure **Auto Confirm User** was enabled in Supabase **Authentication → Users**.
- **Excel upload says "Legacy .xls files are not supported"** → Open the spreadsheet in Excel, Numbers, or Google Sheets and export/save as `.xlsx` or `.csv`.
- **Keyboard hides bottom navigation** → This is intentional on iPhone Safari so the bottom bar does not block your numeric keypad while entering quantities and prices. Dismiss the keyboard to reveal the bottom tabs again.
- **Offline banner while editing an estimate** → Your edits are kept in browser session storage; once internet returns, tap **Save Estimate** or **Retry** to sync to Supabase.
