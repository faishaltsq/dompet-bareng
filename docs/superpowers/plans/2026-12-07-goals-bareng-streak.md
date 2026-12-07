# Goals Bareng + Tantangan & Streak Implementation Plan

> **For agentic workers:** Eksekusi task demi task (superpowers:executing-plans). Satu task = satu sesi agent. Langkah memakai checkbox (`- [ ]`).
> **Eksekutor:** Hermes (`hermes chat`) atau OMP (`omp`) dengan model `mv/deepseek-v4-1-flash-1017`. Manajer (Claude) mereview tiap task sebelum task berikutnya.

**Goal:** Membereskan bug prefill form transaksi, lalu membuat menabung terasa "bareng" (kontribusi per anggota), gampang (sisihkan dari pemasukan), dan seru (streak mingguan + dua tantangan dengan reaksi Otter).

**Architecture:** Semua logika hitung adalah fungsi murni di `lib/` (diuji Vitest); layar hanya merangkai. Streak dan progres tantangan **diturunkan** dari data yang sudah ada (setoran goal, transaksi) — yang disimpan di DB hanya definisi tantangan (tabel baru `savings_challenges`). Tidak ada dependency npm baru dan tidak ada perubahan native, jadi semuanya bisa dikirim lewat OTA.

**Tech Stack:** Expo SDK 57 (expo-router typed routes), React Native 0.86, Supabase (Postgres + RLS), Vitest 5 + react-test-renderer.

**Spec:** percakapan 2026-12-07 — paket "Task 8 + N2 + N3 + Tantangan & Streak" dari `docs/superpowers/plans/2026-12-02-savings-goals-v2.md` (bagian Task 8, N2, N3) ditambah fitur baru tantangan/streak yang didefinisikan di plan ini.

## Global Constraints

- Baca docs Expo v57 yang relevan sebelum menulis kode: https://docs.expo.dev/versions/v57.0.0/ (AGENTS.md).
- **Tidak ada dependency npm baru.** Tidak mengubah `app.json`, `eas.json`, `android/`, `plugins/`.
- **Jangan menjalankan SQL ke Supabase mana pun** (staging/production). Migration hanya ditulis + diuji di Postgres lokal/docker; manajer yang menerapkan.
- Jangan baca/tampilkan isi `.env*`. Jangan push, merge, atau ganti branch. Kerja di branch `feat/goals-bareng-streak` (manajer membuatnya dari `master`).
- Stage file per path (`git add <path>`), **jangan `git add -A`**.
- Commit trailer: `Co-Authored-By: Hermes (DeepSeek) <noreply@nousresearch.com>` (atau `OMP (DeepSeek)` bila dieksekusi OMP).
- Semua copy baru masuk `context/LanguageContext.tsx` di **id dan en**. Tanggal = `'YYYY-MM-DD'` lokal (pakai `localToday()` dari `lib/goals.ts`, bukan `toISOString()`).
- Warna dari `constants/theme.ts` (`Colors.*`), jangan hex mentah di layar. Rupiah via `formatRupiah` dari `lib/utils`.
- Hemat memori: jalankan test per file dulu; suite penuh + `npx tsc --noEmit` sekali di akhir task. **Jangan jalankan expo/metro/web server.**
- Baseline: 8 test di `lib/__tests__/widgetPayload.test.ts` sudah gagal (bergantung tanggal) — bukan tanggung jawab task ini, jangan diubah.

## Review Focus

- **Zona waktu & batas minggu:** setoran jam 23:30 WIB hari Minggu harus masuk minggu itu, bukan minggu berikutnya (created_at UTC → tanggal lokal dulu, baru dihitung minggunya). Test di Task 5.
- **Data terpotong limit:** total per anggota (N2) dan progres 52 minggu tidak boleh dihitung dari halaman riwayat 100 baris. Pakai query ledger tersendiri (limit 1000). Test di Task 2.
- **Sisihkan saat simpan transaksi gagal:** kalau insert transaksi gagal, setoran ke goal tidak boleh terjadi. Test di Task 3.
- **Hari ini belum selesai:** tantangan "hari tanpa jajan" tidak boleh menghitung hari ini sebagai berhasil atau gagal sebelum harinya lewat. Test di Task 5.
- **Goal dihapus saat tantangan 52 minggu berjalan:** tantangannya ikut terhapus (FK cascade), UI tidak crash. Test SQL di Task 4.

---

### Task 1: Perbaiki prefill form transaksi (bug lama "Task 8")

`app/(tabs)/index.tsx:188-196` ("Bayar tagihan") dan `:272-280` ("Settle up") mengirim `duplicateType/Amount/Category/Description/Date`, sedangkan `app/modal.tsx:93-110` hanya membaca `type/amount/category/description` → form terbuka kosong. Juga kategori `'Patungan'` tidak ada di daftar kategori sehingga tidak ada chip yang terpilih.

**Files:**
- Create: `lib/modalPrefill.ts`
- Modify: `app/modal.tsx:93-110`, `app/(tabs)/index.tsx:184-196`, `app/(tabs)/index.tsx:268-280`
- Test: `lib/__tests__/modalPrefill.test.ts`

**Interfaces:**
- Produces: `resolveModalPrefill(params: Record<string, string | string[] | undefined>): { type: 'income' | 'expense'; amountInput: string; category: string; description: string }`

- [ ] **Step 1: Tulis test gagal** — `resolveModalPrefill`:
  - `{type:'income', amount:'50000', category:'Gaji', description:'x'}` → `{type:'income', amountInput:'50000', category:'Gaji', description:'x'}`
  - nama lama `{duplicateType:'expense', duplicateAmount:'120000', duplicateCategory:'Tagihan', duplicateDescription:'Pembayaran Listrik'}` → terbaca sama.
  - kategori tidak ada di daftar tipe itu (`{type:'expense', category:'Patungan'}`) → `category: 'Lainnya'`.
  - kosong `{}` → `{type:'expense', amountInput:'', category: EXPENSE_CATEGORIES[0], description:''}`.
  - nilai array (`{amount:['1','2']}`) → pakai elemen pertama.
- [ ] **Step 2:** `npx vitest run lib/__tests__/modalPrefill.test.ts` → FAIL (modul belum ada).
- [ ] **Step 3: Implementasi** `lib/modalPrefill.ts`. Kategori divalidasi terhadap `EXPENSE_CATEGORIES`/`INCOME_CATEGORIES` dari `@/lib/transactionInput.cjs`; fallback `FALLBACK_CATEGORY` ('Lainnya') bila dikirim tapi tidak valid, default kategori pertama bila tidak dikirim.
- [ ] **Step 4:** `app/modal.tsx` memakai `resolveModalPrefill(params)` untuk nilai awal `type/amount/category/description` (amount tetap lewat `formatCurrencyInput`). `app/(tabs)/index.tsx`: kedua `router.push` memakai nama standar `type/amount/category/description`, hapus `duplicateDate` (modal selalu memakai tanggal hari ini), dan settle-up memakai kategori `'Lainnya'`.
- [ ] **Step 5:** test file → PASS; `npx tsc --noEmit` → exit 0.
- [ ] **Step 6: Commit** `fix(modal): bill and settle-up open a prefilled form`

---

### Task 2: Kontribusi per anggota di detail goal (N2)

Riwayat di `app/goal/[id].tsx` memakai `listContributions` (limit `CONTRIBUTION_PAGE_SIZE = 100`) — tidak boleh dipakai untuk total.

**Files:**
- Modify: `lib/goalsApi.ts` (tambah fungsi), `lib/goals.ts` (tambah fungsi murni + export `toLocalDateString`), `app/goal/[id].tsx`, `context/LanguageContext.tsx`
- Create: `components/GoalContributors.tsx`
- Test: `lib/__tests__/goals.test.ts`, `lib/__tests__/goalsApi.test.ts`, `lib/__tests__/goalComponents.test.ts`

**Interfaces:**
- Produces:
  - `export type LedgerRow = { user_id: string | null; amount: number; kind: 'deposit' | 'withdraw'; created_at: string }`
  - `listContributionLedger(goalId: string, sinceDate?: string): Promise<LedgerRow[]>` — select `user_id, amount, kind, created_at` where `goal_id`, `created_at >= sinceDate` (bila diberikan, awal hari lokal → kirim `'YYYY-MM-DD'` apa adanya), order `created_at asc`, limit **1000**; amount dinormalisasi ke number.
  - `summarizeContributorsByUser(rows: LedgerRow[]): Array<{ userId: string | null; total: number; share: number }>` — total = deposit − withdraw per user, entri dengan total ≤ 0 dibuang, `share` = total / jumlah total positif (0..1), urut total menurun.
  - `topSaverThisMonth(rows: LedgerRow[], today: string): { userId: string | null; total: number } | null` — hanya setoran (deposit) di bulan kalender `today` (tanggal lokal dari created_at), null bila tidak ada.
  - `export function toLocalDateString(value: string): string` (sudah ada di `lib/goals.ts`, tinggal di-export).

- [ ] **Step 1: Tulis test gagal**:
  - `summarizeContributorsByUser`: A deposit 300k + withdraw 100k, B deposit 200k → `[{A,200k,0.5},{B,200k,0.5}]` (urutan stabil saat seri: userId asc); user dengan net 0 tidak muncul; daftar kosong → `[]`.
  - `topSaverThisMonth` dengan today `'2026-12-07'`: setoran B 2026-11-30T23:30:00+07:00 tidak dihitung bulan Desember; setoran A 2026-12-01T00:10:00+07:00 dihitung; withdraw tidak dihitung.
  - `listContributionLedger` (mock supabase seperti test `goalsApi` yang ada): memanggil `.limit(1000)`, `.order('created_at', {ascending:true})`, `.gte('created_at', '2026-01-05')` hanya bila sinceDate diberikan; amount `'150000.00'` → `150000`.
- [ ] **Step 2:** jalankan ketiga file test → FAIL.
- [ ] **Step 3: Implementasi** fungsi di atas.
- [ ] **Step 4: `components/GoalContributors.tsx`** — props `{ rows: LedgerRow[]; members: Record<string, { display_name: string | null; email: string | null }>; color: string }`. Isi: judul `t('goalContributorsTitle')`, satu bar bertumpuk horizontal (segmen per anggota, lebar = share, opasitas warna goal bertingkat), daftar "Nama · Rp X · NN%", dan baris "🏆 {name} top penabung bulan ini" dari `topSaverThisMonth` bila ada. Nama: display_name → email → `t('roleMember')` (sama dengan `app/goal/[id].tsx:379`). Render `null` bila hasil summarize kosong. Test komponen: 2 anggota → dua baris dengan persen benar; rows kosong → render null.
- [ ] **Step 5:** `app/goal/[id].tsx` memuat ledger (`listContributionLedger(goalId)`) paralel dengan `loadHistory`, refresh di tempat yang sama (fokus + setelah setor/hapus), dan merender `GoalContributors` di atas "Riwayat Setoran" hanya bila workspace punya ≥ 2 anggota (`Object.keys(members).length >= 2`).
- [ ] **Step 6: i18n** `goalContributorsTitle` (id "Siapa yang nabung" / en "Who's saving"), `goalTopSaver` (id "{name} top penabung bulan ini" / en "{name} is this month's top saver").
- [ ] **Step 7:** test per file → PASS; suite penuh + tsc.
- [ ] **Step 8: Commit** `feat(goals): per-member contribution share and top saver`

---

### Task 3: Sisihkan dari pemasukan (N3)

**Files:**
- Modify: `lib/goals.ts`, `app/modal.tsx`, `context/LanguageContext.tsx`
- Create: `lib/setAside.ts`
- Create: `components/SetAsidePicker.tsx`
- Test: `lib/__tests__/goals.test.ts`, `lib/__tests__/goalComponents.test.ts`, `lib/__tests__/setAside.test.ts`

**Interfaces:**
- Consumes: `useGoals(workspaceId)` (`hooks/useGoals.ts`), `groupGoals`, `addContribution(goalId, amount, 'deposit', note)` dari `lib/goalsApi.ts`, `addTransaction(...)` dari `useWorkspace()` (mengembalikan `Promise<boolean>`).
- Produces:
  - `export const SET_ASIDE_PERCENTS = [5, 10, 20] as const`
  - `computeSetAside(income: number, percent: 5 | 10 | 20): number` — `Math.floor(income * percent / 100 / 1000) * 1000`; < 1000 → 0.
  - `saveIncomeWithSetAside(deps: { addTransaction: () => Promise<boolean>; addContribution: () => Promise<unknown> }): Promise<'saved' | 'saved_without_set_aside' | 'failed'>` di `lib/setAside.ts` — panggil `addTransaction`; bila `false`/throw → `'failed'` **tanpa** memanggil `addContribution`; bila sukses lalu `addContribution` throw → `'saved_without_set_aside'`.

- [ ] **Step 1: Tulis test gagal**: `computeSetAside(5_000_000, 10) === 500_000`; `computeSetAside(1_234_567, 5) === 61_000`; `computeSetAside(9_000, 10) === 0`. `saveIncomeWithSetAside`: transaksi gagal → `'failed'` dan mock addContribution tidak terpanggil; transaksi ok + kontribusi throw → `'saved_without_set_aside'`; keduanya ok → `'saved'`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implementasi** `computeSetAside` (di `lib/goals.ts`) dan `lib/setAside.ts`.
- [ ] **Step 4: `components/SetAsidePicker.tsx`** — props `{ income: number; goals: Goal[]; value: { goalId: string; percent: 5 | 10 | 20 } | null; onChange(v): void }`. Baris chip: "Tidak" + 5% / 10% / 20%; di bawahnya chip nama goal (hanya goal berstatus `active` dari `groupGoals`, urutannya sama; default terpilih = yang pertama) saat persen dipilih; teks hint `t('setAsideHint')` → "Rp X masuk ke {goal}". Chip persen disabled bila `computeSetAside` = 0. Tidak render apa pun bila tidak ada goal aktif. Test komponen: tanpa goal aktif → null; pilih 10% → onChange dipanggil dengan goal pertama.
- [ ] **Step 5: `app/modal.tsx`** — `useGoals(activeWorkspace?.id)`; tampilkan `SetAsidePicker` di bawah pilihan kategori hanya saat `type === 'income'`; reset pilihan ke `null` saat tipe diganti ke expense. Di `handleSubmit`, ganti pemanggilan `addTransaction(...)` yang sekarang fire-and-forget menjadi `saveIncomeWithSetAside` **hanya bila** pilihan set-aside ada (`note` = `t('setAsideNote')` → id "Disisihkan dari {category}"); hasil `'failed'` → alert `alertTxSaveFailed` (perilaku lama), `'saved_without_set_aside'` → alert `t('setAsideFailed')`. Tanpa set-aside, perilaku lama tidak berubah (tetap `router.back()` lebih dulu, optimistic).
- [ ] **Step 6: i18n** `setAsideTitle` (id "Sisihkan ke target" / en "Set aside for a goal"), `setAsideNone` ("Tidak" / "No"), `setAsideHint` ("{amount} masuk ke {goal}" / "{amount} goes to {goal}"), `setAsideNote` ("Disisihkan dari {category}" / "Set aside from {category}"), `setAsideFailed` ("Pemasukan tersimpan, tapi gagal menyisihkan ke target. Coba setor manual." / "Income saved, but setting aside failed. Try depositing manually.").
- [ ] **Step 7:** test per file → PASS; suite penuh + tsc.
- [ ] **Step 8: Commit** `feat(modal): set aside part of an income into a goal`

---

### Task 4: Migration `savings_challenges` + test SQL

**Files:**
- Create: `supabase/migrations/20261207000100_savings_challenges.sql`, `supabase/tests/goals/challenges.sql`

**Interfaces:**
- Produces tabel `public.savings_challenges`:

| kolom | tipe | aturan |
|---|---|---|
| `id` | uuid pk | `default gen_random_uuid()` |
| `workspace_id` | uuid not null | `references public.workspaces(id) on delete cascade` |
| `created_by` | uuid | `default auth.uid()`, `references auth.users(id) on delete set null` |
| `kind` | text not null | check `in ('weekly_52','no_spend')` |
| `goal_id` | uuid null | `references public.savings_goals(id) on delete cascade` |
| `unit_amount` | numeric(15,2) null | |
| `target_count` | int null | |
| `start_date` | date not null | `default current_date` |
| `end_date` | date not null | check `end_date >= start_date` |
| `ended_at` | timestamptz null | diisi saat user menghentikan tantangan |
| `created_at` | timestamptz not null | `default now()` |

- Check per jenis (nama constraint `savings_challenges_<x>`):
  - `weekly_52`: `goal_id is not null and unit_amount between 1000 and 10000000 and target_count is null`
  - `no_spend`: `goal_id is null and unit_amount is null and target_count between 1 and 31 and end_date - start_date <= 30`
- RLS aktif; policy `sch_select/insert/update/delete` pola `20261030000300_savings_goals.sql` (anggota via `public.user_workspace_ids(auth.uid())`), role `authenticated`. Insert with check juga mensyaratkan `goal_id is null or exists (select 1 from public.savings_goals g where g.id = goal_id and g.workspace_id = savings_challenges.workspace_id)`.
- `revoke update on public.savings_challenges from authenticated; grant update (ended_at) on public.savings_challenges to authenticated;`
- Index `(workspace_id, start_date desc)`. Tambahkan ke publication `supabase_realtime` dengan guard `if exists`/`if not exists` seperti migration v2 baris 372-377.
- Seluruh file idempotent (`create table if not exists`, guard `pg_constraint`/`pg_policies`), seperti `20261202000100_savings_goals_v2.sql`.

- [ ] **Step 1: Tulis `supabase/tests/goals/challenges.sql`** — salin pola header/shim dari `supabase/tests/goals/goals.sql` (transaksi + rollback, UUID sintetis), terapkan migration goals lama + v2 + migration baru, lalu assert:
  - insert `weekly_52` valid oleh anggota → ok; tanpa `goal_id` → gagal check; `unit_amount` 500 → gagal.
  - insert `no_spend` dengan `goal_id` terisi → gagal; `target_count` 0 → gagal; rentang 45 hari → gagal.
  - user non-anggota tidak bisa select/insert; goal dari workspace lain → insert ditolak RLS.
  - anggota bisa update `ended_at`, update `unit_amount` ditolak (permission denied).
  - delete goal → baris `weekly_52`-nya ikut hilang.
  - migration dijalankan dua kali tanpa error.
- [ ] **Step 2:** jalankan di Postgres lokal (docker `postgres:16` atau 17): `psql "$LOCAL_URL" -v ON_ERROR_STOP=1 -qAt -f supabase/tests/goals/challenges.sql` → FAIL (tabel belum ada). Bila docker tidak tersedia, tulis di laporan dan lanjutkan; manajer yang menjalankan.
- [ ] **Step 3:** tulis migration.
- [ ] **Step 4:** test SQL → semua assert lulus; juga `goals.sql` lama tetap lulus.
- [ ] **Step 5: Commit** `feat(db): savings_challenges table for weekly-52 and no-spend challenges`

---

### Task 5: Logika murni streak & tantangan

**Files:**
- Create: `lib/challenges.ts`
- Test: `lib/__tests__/challenges.test.ts`

**Interfaces:**
- Consumes: `localToday`, `toLocalDateString` (`lib/goals.ts`), tipe `OtterVariant` (`import type` saja — jangan impor modul gambar).
- Produces:
  - `export type Challenge = { id: string; workspace_id: string; created_by: string | null; kind: 'weekly_52' | 'no_spend'; goal_id: string | null; unit_amount: number | null; target_count: number | null; start_date: string; end_date: string; ended_at: string | null; created_at: string }`
  - `weekStart(date: string): string` — Senin dari minggu `date` ('YYYY-MM-DD').
  - `computeSavingStreak(depositDates: string[], today: string): { current: number; best: number; thisWeekDone: boolean; state: 'none' | 'active' | 'at_risk' | 'broken'; lastWeeks: boolean[] }`
    - `depositDates` = tanggal lokal setoran (bukan timestamp).
    - Satu minggu "terisi" bila ada ≥ 1 setoran di minggu itu (Senin–Minggu).
    - `current`: jumlah minggu terisi berturut-turut yang berakhir di minggu ini (bila terisi) atau minggu lalu (bila minggu ini belum).
    - `state`: `none` (tidak pernah setor), `active` (minggu ini terisi), `at_risk` (minggu ini belum, minggu lalu terisi), `broken` (pernah setor, tapi minggu ini dan minggu lalu kosong → `current` 0).
    - `best`: rentetan terpanjang sepanjang data. `lastWeeks`: 8 boolean, minggu tertua → minggu ini.
  - `WEEKLY_52_TOTAL_UNITS = 1378` (1+2+…+52).
  - `computeWeekly52(challenge: Challenge, netSavedSinceStart: number, today: string): { weekNumber: number; completedWeeks: number; amountThisWeek: number; amountToCatchUp: number; status: 'on_track' | 'behind' | 'done'; grandTotal: number }`
    - `weekNumber` = `min(52, floor(hari sejak start / 7) + 1)`.
    - `completedWeeks` = n terbesar (≤ 52) dengan `unit × n(n+1)/2 ≤ netSavedSinceStart` (net minimal 0).
    - `amountThisWeek` = `unit × weekNumber`; `amountToCatchUp` = `max(0, unit × w(w+1)/2 − net)` dengan w = weekNumber.
    - `status`: `done` bila completed = 52, `on_track` bila completed ≥ weekNumber, selain itu `behind`. `grandTotal` = `unit × 1378`.
  - `NO_SPEND_EXCLUDED_CATEGORIES = ['Tagihan']`
  - `computeNoSpend(challenge: Challenge, expenseDates: string[], today: string): { cleanDays: number; target: number; todayClean: boolean | null; daysLeft: number; status: 'on_track' | 'done' | 'failed'; days: Array<{ date: string; state: 'clean' | 'spent' | 'today' | 'future' }> }`
    - `expenseDates` sudah difilter (tanpa kategori yang dikecualikan).
    - Hari yang dihitung = start..min(end, kemarin). Hari ini **tidak** dihitung bersih/gagal (`state: 'today'`; `todayClean` = belum ada pengeluaran hari ini, `null` bila hari ini di luar rentang).
    - `daysLeft` = hari dari hari ini s/d end (inklusif, 0 bila sudah lewat).
    - `done` bila `cleanDays ≥ target`; `failed` bila `cleanDays + daysLeft < target`; selain itu `on_track`.
  - `isChallengeActive(c: Challenge, today: string): boolean` — `ended_at == null && today <= end_date`.
  - `pickStreakOtter(streak): { variant: OtterVariant; speechKey: 'streakOtterNone' | 'streakOtterHot' | 'streakOtterActive' | 'streakOtterAtRisk' | 'streakOtterBroken' }` — none→welcome, active & current ≥ 4→rich (Hot), active→happy, at_risk→reminder, broken→crying.

- [ ] **Step 1: Tulis test gagal** (nilai pasti):
  - `weekStart('2026-12-07')` (Senin) → `'2026-12-07'`; `weekStart('2026-12-13')` (Minggu) → `'2026-12-07'`; lintas tahun `weekStart('2027-01-01')` → `'2026-12-28'`.
  - streak: today `'2026-12-09'`, setoran `['2026-12-08','2026-12-01','2026-11-24']` → current 3, state active, thisWeekDone true. Setoran `['2026-12-01','2026-11-24']` → current 2, at_risk. Setoran `['2026-11-17']` → current 0, broken, best 1. `[]` → none. Setoran ganda dalam satu minggu dihitung sekali. `lastWeeks.length === 8`.
  - batas zona waktu: `toLocalDateString('2026-12-13T16:30:00Z')` di TZ Asia/Jakarta = `'2026-12-13'` → minggu `'2026-12-07'` (jalankan test dengan `process.env.TZ = 'Asia/Jakarta'` di file, seperti test tanggal lain di repo bila ada; kalau tidak, uji `computeSavingStreak` dengan tanggal lokal saja dan uji `toLocalDateString` terpisah).
  - weekly52: unit 10.000, start `'2026-12-07'`, today `'2026-12-20'` (minggu ke-2), net 30.000 → completed 2, on_track, amountThisWeek 20.000, catchUp 0. Net 10.000 → completed 1, behind, catchUp 20.000. Net 13.780.000 → done. grandTotal 13.780.000.
  - noSpend: start `'2026-12-01'`, end `'2026-12-31'`, target 8, today `'2026-12-07'`, pengeluaran di `['2026-12-02','2026-12-05','2026-12-07']` → cleanDays 4 (1,3,4,6), todayClean false, daysLeft 25, on_track. Today `'2026-12-29'` dengan cleanDays 4 → daysLeft 3 → failed. cleanDays ≥ 8 → done. Hari ini tidak pernah berstatus clean/spent.
  - pickStreakOtter untuk kelima state.
- [ ] **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(goals): pure streak, weekly-52 and no-spend maths`

---

### Task 6: Data layer + hook tantangan

**Files:**
- Create: `lib/challengesApi.ts`, `hooks/useChallenges.ts`
- Modify: `lib/goalsApi.ts`
- Test: `lib/__tests__/challengesApi.test.ts`, `lib/__tests__/useChallenges.test.ts`

**Interfaces:**
- Consumes: `Challenge`, `computeSavingStreak`, `computeWeekly52`, `computeNoSpend`, `isChallengeActive` (Task 5); `listContributionLedger` (Task 2).
- Produces:
  - `listDepositDates(workspaceId: string, sinceDate: string): Promise<string[]>` di `lib/goalsApi.ts` — `created_at` setoran `kind='deposit'` sejak sinceDate, limit 1000, dikonversi ke tanggal lokal.
  - `lib/challengesApi.ts`: `CHALLENGE_COLUMNS`, `listChallenges(workspaceId): Promise<Challenge[]>` (order `start_date desc`, limit 50), `createChallenge(workspaceId, input: { kind; goal_id?; unit_amount?; target_count?; start_date; end_date }): Promise<Challenge>`, `endChallenge(id): Promise<void>` (update `ended_at = now`), `deleteChallenge(id): Promise<void>`, `listExpenseDates(workspaceId, start, end): Promise<string[]>` (select `transaction_date` dari `transactions` where `type='expense'`, rentang tanggal, `not in` kategori `NO_SPEND_EXCLUDED_CATEGORIES`, limit 1000, unik), `validateChallengeInput(input): { ok: true } | { ok: false; errorKey: string }` mencerminkan check DB Task 4. Numeric dinormalisasi ke number.
  - `useChallenges(workspaceId?: string, goalsVersion?: string): { challenges: Challenge[]; streak: ReturnType<typeof computeSavingStreak>; weekly52ById: Record<string, ReturnType<typeof computeWeekly52>>; noSpendById: Record<string, ReturnType<typeof computeNoSpend>>; loading: boolean; error: string | null; refresh: () => Promise<void> }`
    - `refresh` memuat paralel: `listChallenges`, `listDepositDates(ws, 26 minggu lalu)`, lalu untuk tantangan aktif: `weekly_52` → `listContributionLedger(goal_id, start_date)` → net (deposit − withdraw); `no_spend` → `listExpenseDates`.
    - Dipanggil ulang saat `workspaceId` atau `goalsVersion` berubah (pemanggil mengirim gabungan `goal.updated_at` agar setoran baru memicu hitung ulang). **Tanpa realtime channel** di task ini; layar juga memanggil `refresh` di `useFocusEffect`.
- [ ] **Step 1: Tulis test gagal** — API (mock supabase pola `goalsApi.test.ts`): filter & limit benar, `validateChallengeInput` menolak kasus yang sama dengan check DB (pakai `errorKey` `challengeErrGoalRequired`, `challengeErrUnitRange`, `challengeErrTargetRange`, `challengeErrRangeTooLong`). Hook (react-test-renderer, mock modul API): satu `weekly_52` aktif + ledger net 30.000 → `weekly52ById[id].completedWeeks === 2`; tantangan yang sudah `ended_at` tidak memicu fetch ledger; error API → `error` terisi, tidak throw.
- [ ] **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** PASS + tsc.
- [ ] **Step 5: Commit** `feat(goals): challenges data layer and useChallenges hook`

---

### Task 7: UI tantangan & streak

**Files:**
- Create: `components/SavingStreakCard.tsx`, `components/ChallengeCard.tsx`, `components/ChallengeStartSheet.tsx`
- Modify: `app/(tabs)/goals.tsx` (ListHeaderComponent), `components/ContributeSheet.tsx` (prop opsional `initialAmount?: number`), `components/SavingsGoalCard.tsx` + `app/(tabs)/index.tsx` (chip streak), `context/LanguageContext.tsx`
- Test: `lib/__tests__/challengeComponents.test.ts`

**Interfaces:**
- Consumes: `useChallenges`, `pickStreakOtter`, `createChallenge`, `endChallenge`, `validateChallengeInput`, `ContributeSheet`, `OtterMascot`, `durationPresetToDate`/`localToday` dari `lib/goals.ts`.
- Produces:
  - `SavingStreakCard` props `{ streak }` — `OtterMascot size="sm"` varian dari `pickStreakOtter` + speech, angka besar "🔥 {current} minggu beruntun", 8 titik `lastWeeks` (terisi = `Colors.primary`, kosong = `Colors.surfaceInset`), baris kecil "Rekor: {best} minggu".
  - `ChallengeCard` props `{ challenge; goal?: Goal; weekly52?; noSpend?; onDeposit?: (goal: Goal, amount: number) => void; onEnd: () => void }`.
    - weekly_52: judul `t('challengeWeekly52Title')` + nama goal, "Minggu {weekNumber}/52", progress `completedWeeks/52`, tombol "Setor {amountToCatchUp atau amountThisWeek}" → `onDeposit`. Status done → otter rich + teks selesai.
    - no_spend: judul `t('challengeNoSpendTitle')`, "{cleanDays}/{target} hari", grid kecil hari (clean = `Colors.income`, spent = `Colors.textMuted`, today = outline, future = kosong), teks status (failed → otter crying, done → rich).
    - Menu "Hentikan" → konfirmasi `onEnd` dipicu pemanggil; pindahkan helper konfirmasi lokal `showConfirm` di `app/goal/[id].tsx:44-64` (web: `window.confirm`, native: `Alert.alert`) ke `lib/confirm.ts` lalu pakai di detail goal dan Goals tab — jangan buat helper ketiga.
  - `ChallengeStartSheet` props `{ visible; goals: Goal[]; onClose; onCreated: () => void }` — dua pilihan jenis:
    - weekly_52: pilih goal aktif (chip), nominal unit chip 5.000 / 10.000 / 20.000 / 50.000, tampilkan "Total 52 minggu: Rp {unit×1378}". `start_date` = hari ini, `end_date` = start + 363 hari. Bila tidak ada goal aktif: teks + tombol ke `/goal-form`.
    - no_spend: target hari chip 4 / 8 / 12, `start_date` = hari ini, `end_date` = akhir bulan ini (bila sisa bulan < target hari, end = start + 29 hari).
    - Validasi lewat `validateChallengeInput`; error tampil dengan `t(errorKey)`.
- [ ] **Step 1: Tulis test komponen gagal**: StreakCard state at_risk → varian reminder & teks berisi angka current; ChallengeCard weekly_52 behind → tombol berisi `formatRupiah(amountToCatchUp)`; no_spend failed → teks gagal; StartSheet tanpa goal aktif → pilihan weekly_52 menampilkan CTA buat goal; StartSheet no_spend target 8 → `createChallenge` dipanggil dengan `kind:'no_spend', target_count:8, end_date` = akhir bulan.
- [ ] **Step 2:** FAIL. **Step 3:** implementasi komponen.
- [ ] **Step 4: Goals tab** — di `ListHeaderComponent` (`app/(tabs)/goals.tsx:95`) tambahkan section "Tantangan" di atas segmen: `SavingStreakCard`, lalu `ChallengeCard` untuk tiap tantangan aktif (`isChallengeActive`) serta yang selesai/gagal ≤ 7 hari terakhir, lalu tombol `+ t('challengeStart')` membuka `ChallengeStartSheet`. `onDeposit` membuka `ContributeSheet` dengan `initialAmount`; setelah `onDone` → `refresh()` goals + challenges, dan `GoalCelebration` bila `crossedTarget` (pola yang sudah ada di layar). `useChallenges(activeWorkspace?.id, goalsVersion)` dengan `goalsVersion = goals.map(g => g.updated_at).join('|')`.
- [ ] **Step 5: Home** — `SavingsGoalCard` prop opsional `streakWeeks?: number`; bila > 0 tampilkan chip kecil "🔥 {n}" di sebelah judul. `app/(tabs)/index.tsx` meneruskan `streak.current` dari `useChallenges` di kedua titik render (mobile ±791 dan desktop ±1415).
- [ ] **Step 6: i18n** (id / en):
  - `challengeSectionTitle` "Tantangan" / "Challenges"; `challengeStart` "Mulai tantangan" / "Start a challenge"; `challengeEnd` "Hentikan" / "Stop"; `challengeEndConfirm` "Hentikan tantangan ini? Progresnya tidak bisa dilanjutkan." / "Stop this challenge? Its progress can't be resumed."
  - `challengeWeekly52Title` "Nabung 52 Minggu" / "52-Week Saving"; `challengeWeekly52Desc` "Minggu ke-1 setor 1×, minggu ke-2 setor 2×, dan seterusnya." / "Week 1 save 1×, week 2 save 2×, and so on."; `challengeWeekLabel` "Minggu {n}/52" / "Week {n}/52"; `challengeTotal52` "Total 52 minggu: {amount}" / "52-week total: {amount}"; `challengeDepositWeek` "Setor {amount}" / "Deposit {amount}".
  - `challengeNoSpendTitle` "Hari Tanpa Jajan" / "No-Spend Days"; `challengeNoSpendDesc` "Hari tanpa pengeluaran (tagihan rutin tidak dihitung)." / "Days with no spending (regular bills don't count)."; `challengeNoSpendProgress` "{n}/{target} hari" / "{n}/{target} days".
  - `challengeDone` "Tantangan selesai! 🎉" / "Challenge complete! 🎉"; `challengeFailed` "Belum berhasil kali ini, coba lagi yuk" / "Not this time — try again?"; `challengeNeedGoal` "Buat target dulu untuk tantangan ini" / "Create a goal first for this challenge".
  - `challengeErrGoalRequired`, `challengeErrUnitRange`, `challengeErrTargetRange`, `challengeErrRangeTooLong` (pesan singkat id/en).
  - `streakWeeks` "🔥 {n} minggu beruntun" / "🔥 {n}-week streak"; `streakBest` "Rekor: {n} minggu" / "Best: {n} weeks"; `streakOtterNone` "Setor sekali minggu ini buat mulai streak!" / "Deposit once this week to start a streak!"; `streakOtterHot` "Streak-mu panas banget! 🔥" / "Your streak is on fire! 🔥"; `streakOtterActive` "Minggu ini aman, lanjutkan!" / "This week's done, keep going!"; `streakOtterAtRisk` "Belum setor minggu ini, streak-mu terancam!" / "No deposit yet this week — your streak is at risk!"; `streakOtterBroken` "Streak-nya putus… mulai lagi yuk" / "Streak broken… let's start again".
- [ ] **Step 7:** test per file → PASS; suite penuh + `npx tsc --noEmit` → exit 0. (Cek visual di web dilakukan manajer.)
- [ ] **Step 8: Commit** `feat(goals): saving streak and challenges on the goals tab`

---

### Task 8 (manajer): Verifikasi, migration, rilis

Dikerjakan manajer, bukan agent eksekutor.

- [ ] Review diff tiap task; jalankan suite penuh, `npx tsc --noEmit`, `npx expo export --platform web` (rute dan bundle lolos).
- [ ] Jalankan `supabase/tests/goals/challenges.sql` + `goals.sql` di Postgres docker.
- [ ] Cek visual web: form tagihan/settle-up terisi, sisihkan dari pemasukan, kontribusi per anggota, section tantangan di tab Goals, chip streak di beranda.
- [ ] Minta konfirmasi user → terapkan migration `20261207000100_savings_challenges.sql` lewat MCP Supabase Hermes (project `uqsgnkgszlnpdfikubpq`), lalu verifikasi tabel/policy/grant/realtime.
- [ ] Minta konfirmasi user → PR ke `master`, merge, `eas update --channel preview` dari `master` (runtime `app.json` 1.3.0, cek `eas update:list` dulu).

## Urutan & ketergantungan

1 → (2, 3 bebas urutan) → 4 → 5 → 6 → 7 → 8. Task 1–3 bisa dirilis OTA lebih dulu tanpa menunggu migration bila user mau.
