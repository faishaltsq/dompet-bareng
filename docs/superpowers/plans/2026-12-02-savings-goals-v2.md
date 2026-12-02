# Savings Goals v2 (Target Nabung) Implementation Plan

> **For agentic workers (DeepSeek harness / Hermes):** Kerjakan task satu per satu, urut. Tiap task punya test sendiri; jangan lanjut ke task berikutnya sebelum `npm test` hijau dan task sudah di-commit. Steps pakai checkbox (`- [ ]`). Baca docs Expo v57 (https://docs.expo.dev/versions/v57.0.0/) untuk API `expo-router` / `expo-image-picker` sebelum menulis kode (aturan dari AGENTS.md).

**Goal:** User bisa membuat target nabung (nominal + rentang waktu + gambar), menabung ke target tersebut, dan melihat menu khusus Goals yang memisahkan target aktif / tercapai / lewat waktu — dengan ekspresi Otter yang berubah sesuai progres dan pace.

**Architecture:** Skema `savings_goals` + `savings_goal_contributions` sudah ada (migration `20261030000300`) tapi belum dipakai dengan benar. Plan ini: (1) menambah kolom & trigger supaya `current_amount` / `is_achieved` dihitung DB dari tabel contributions, (2) menambah bucket privat `goal-images`, (3) logika status + mood Otter murni di `lib/goals.ts` (mudah dites), (4) tab baru `goals`, layar detail, dan form create/edit.

**Tech Stack:** Expo SDK 57, expo-router (typed routes), React Native 0.86, Reanimated 4, Supabase (Postgres + Storage + RLS), Vitest 5.

**Spec:** Permintaan user (2026-12-02): "goals nabung berapa juta dalam rentang waktu tertentu, bisa upload gambar, menu khusus untuk goals tercapai atau belum, pakai emotion otter". Plan ini sekaligus spec-nya; keputusan desain ada di bagian "Keputusan Desain".

---

## Temuan Analisis (kondisi sekarang)

| # | Temuan | Lokasi | Dampak |
|---|--------|--------|--------|
| A1 | Tabel `savings_goals` & `savings_goal_contributions` sudah ada beserta RLS | `supabase/migrations/20261030000300_savings_goals.sql` | Bisa dipakai ulang, cukup di-extend |
| A2 | **Tidak ada UI untuk membuat goal.** `SavingsGoalCard` punya prop `onAddGoal` tapi home tidak pernah mengopernya | `app/(tabs)/index.tsx:765`, `components/SavingsGoalCard.tsx:47` | Goal hanya bisa dibuat lewat SQL manual |
| A3 | **Tombol "Nabung" tidak menambah progres goal.** Ia membuka form transaksi *expense* "Nabung untuk X"; `current_amount` tidak pernah berubah, tabel contributions tidak pernah diisi | `app/(tabs)/index.tsx:767-779` | Progress bar goal selamanya 0% |
| A4 | **Bug prefill form transaksi.** Home mengirim param `duplicateType/duplicateAmount/duplicateCategory/duplicateDescription/duplicateDate`, tapi `app/modal.tsx:93-98` hanya membaca `type/amount/category/description` | `app/(tabs)/index.tsx:186-190, 277-281, 770-775` | "Bayar tagihan", "Settle up", dan "Nabung" membuka form kosong |
| A5 | Model "envelope": uang goal tetap di saldo dompet tapi dikunci (`reservedInGoals`). Kalau setoran dicatat sebagai expense **dan** `current_amount` naik, uang terhitung dua kali | `lib/envelopeAccounting.ts:24-45` | Menentukan keputusan D1 |
| A6 | `getGoalOtterMood(percent)` sudah ada tapi hanya dari persen, tidak memperhitungkan tanggal target | `lib/envelopeAccounting.ts:71` | Diganti dengan mood berbasis pace |
| A7 | 8 varian otter tersedia: welcome, happy, rich, thinking, crying, panic, reminder, sleeping; `OtterMascot` mendukung `speech` bubble | `components/OtterMascot.tsx:24-45` | Semua emosi goal dipetakan ke varian yang ada — tidak perlu aset baru |
| A8 | Pola upload gambar privat + signed URL sudah matang untuk struk | `lib/receipts.ts`, `inspectReceiptImage` di `lib/transactionInput.cjs:86`, migration `20261030000100` | Ditiru untuk gambar goal |
| A9 | Otter chat sudah membaca goals aktif (`fetchOtterExtras`) | `lib/otterData.ts:55-59`, `lib/otterQuery.ts:719` | Bisa diperkaya info pace (nice-to-have N3) |
| A10 | Tab bar (`ClayTabBar`) me-render `state.routes` dinamis; `DesktopSidebar` hardcode 3 item | `components/ClayTabBar.tsx:21`, `components/DesktopSidebar.tsx:40-60` | Tab baru otomatis muncul di mobile, sidebar desktop harus ditambah manual |

## Keputusan Desain

- **D1 — Setoran goal BUKAN transaksi.** Menabung ke goal = insert baris `savings_goal_contributions`. Uang tetap di saldo dompet, hanya bertambah di "Terkunci di Goals" (`reservedInGoals`). Ini konsisten dengan model envelope yang sudah ada dan menghindari hitung dua kali (A5). Transaksi lama "Nabung untuk X" dibiarkan apa adanya.
- **D2 — `current_amount` & `is_achieved` dihitung trigger DB** dari SUM contributions (signed: deposit positif, withdraw negatif). Klien tidak pernah menulis `current_amount` langsung → tidak ada race antar anggota dompet.
- **D3 — Status goal diturunkan di klien** (`lib/goals.ts`), bukan disimpan: `achieved` | `active` | `overdue`. `achieved` juga ditandai `achieved_at` oleh trigger (untuk urutan & perayaan).
- **D4 — Gambar di bucket privat `goal-images`**, path `<workspace_id>/<goal_id>.<ext>`, max 2 MB, jpg/png/webp, dibaca lewat signed URL (TTL 300 detik). Upload ulang memakai `upsert: true` (satu gambar per goal).
- **D5 — Menu Goals = tab baru** `app/(tabs)/goals.tsx` (antara Statistik dan Pengaturan) dengan filter segmen **Aktif / Tercapai / Lewat Waktu**.
- **D6 — Emosi Otter berbasis progres + pace waktu** (tabel di Task 2), dengan speech bubble id/en.

## Global Constraints

- Semua copy UI lewat `useLanguage().t(key)`; tambah key di **kedua** bahasa `id` dan `en` di `context/LanguageContext.tsx`.
- Nominal pakai `formatRupiah` dari `@/lib/utils`; input nominal pakai helper format input yang sudah dipakai `app/modal.tsx` (`formatCurrencyInput`).
- Warna/radius/shadow hanya dari `@/constants/theme` (`Colors`, `Radius`, `Shadows`). Animasi dari `@/components/Animated` / Reanimated, hormati `useReducedMotion` dan anggaran di `lib/__tests__/animationBudget.test.ts` (animasi loop harus finite).
- Migration baru: `supabase/migrations/20261202000100_savings_goals_v2.sql`, replay-safe (`if not exists`, `drop policy if exists` + `create policy`), gaya sama dengan migration `20261030000100`.
- Batas nominal: `target_amount` > 0 dan ≤ 1.000.000.000.000 (numeric(15,2)); setoran > 0.
- `target_date` wajib ≥ `start_date`; `start_date` default hari ini.
- Tanggal dihitung sebagai string `YYYY-MM-DD` zona lokal (pola `lib/billReminderEngine.ts`), bukan `toISOString()` (yang UTC dan bisa geser sehari di WIB).
- Test: `npm test` (vitest, hanya `lib/__tests__/**/*.test.ts`). Komponen dites lewat harness di `test/` seperti test komponen yang sudah ada.

## Review Focus

1. **Dua anggota menabung bersamaan** → total harus = jumlah kedua setoran (dijamin trigger SUM, bukan read-modify-write klien). Test SQL di Task 1.
2. **Setoran melewati target** (target 5jt, sudah 4,8jt, setor 500rb) → status `achieved`, persen tampil 100%, `achieved_at` terisi sekali saja; withdraw sampai di bawah target → kembali `active`, `achieved_at` jadi null. Test di Task 1 & 2.
3. **Goal tanpa `target_date`** → tidak pernah `overdue`, tidak ada "per bulan", mood hanya dari persen. Test di Task 2.
4. **Hari terakhir / zona waktu** — goal dengan `target_date` = hari ini masih `active` (bukan overdue) sampai besok. Test di Task 2.
5. **Gagal upload gambar** → goal tetap tersimpan tanpa gambar, user dapat alert + bisa coba lagi dari layar edit; gambar >2 MB / format lain ditolak sebelum upload. Test di Task 3.

---

## File Map

| File | Status | Tanggung jawab |
|------|--------|----------------|
| `supabase/migrations/20261202000100_savings_goals_v2.sql` | Create | Kolom baru, constraint, trigger recompute, bucket + policy `goal-images`, realtime |
| `supabase/tests/goals/goals.sql` | Create | Assertion SQL trigger & RLS |
| `lib/goals.ts` | Create | Tipe `Goal`, `computeGoalStatus`, `pickGoalOtter`, `groupGoals` (murni, tanpa Supabase) |
| `lib/goalImages.ts` | Create | Upload / resolve signed URL / hapus gambar goal |
| `lib/goalsApi.ts` | Create | CRUD Supabase: list, get, create, update, delete, contribute, listContributions |
| `hooks/useGoals.ts` | Create | State list goal per workspace + realtime refresh |
| `components/GoalOtterHero.tsx` | Create | Otter + speech bubble + progress ring untuk satu goal |
| `components/GoalListItem.tsx` | Create | Baris goal di tab Goals (gambar, judul, progres, badge status, otter kecil) |
| `components/ContributeSheet.tsx` | Create | Sheet input setoran / tarik dana |
| `components/GoalCelebration.tsx` | Create | Overlay perayaan saat goal tercapai |
| `app/(tabs)/goals.tsx` | Create | Menu Goals (filter Aktif/Tercapai/Lewat Waktu) |
| `app/goal/[id].tsx` | Create | Detail goal + riwayat setoran |
| `app/goal-form.tsx` | Create | Form create/edit (modal) |
| `app/(tabs)/_layout.tsx` | Modify | Daftarkan tab `goals` |
| `components/DesktopSidebar.tsx` | Modify | Item menu Goals |
| `app/_layout.tsx` | Modify | `Stack.Screen` untuk `goal/[id]` dan `goal-form` |
| `components/SavingsGoalCard.tsx` | Modify | Tap → detail, "+ Target Baru" → form, "Nabung" → ContributeSheet, otter mini |
| `app/(tabs)/index.tsx` | Modify | Pakai `useGoals`, hapus fetch manual & navigasi expense "Nabung untuk" |
| `lib/envelopeAccounting.ts` | Modify | `SavingsGoal` jadi alias `Goal`; hapus `getGoalOtterMood` setelah semua pemanggil pindah |
| `context/LanguageContext.tsx` | Modify | Key copy baru (id + en) |
| `app/modal.tsx` | Modify | (Task 8) baca juga param `duplicate*` |

---

### Task 1: Migration DB — kolom, trigger, bucket gambar

**Files:**
- Create: `supabase/migrations/20261202000100_savings_goals_v2.sql`
- Create: `supabase/tests/goals/goals.sql`

**Interfaces:**
- Produces (kolom baru di `public.savings_goals`): `description text null`, `start_date date not null default current_date`, `image_path text null`, `achieved_at timestamptz null`.
- Produces (kolom baru di `public.savings_goal_contributions`): `kind text not null default 'deposit' check (kind in ('deposit','withdraw'))`.
- Produces: bucket privat `goal-images`.

- [ ] **Step 1: Tulis migration** dengan bagian:
  - A. `alter table ... add column if not exists` untuk kolom di atas.
  - B. Constraint (guarded `pg_constraint`): `savings_goals_dates_ordered check (target_date is null or target_date >= start_date)`; `savings_goals_target_max check (target_amount <= 1000000000000)`; `savings_goals_image_path_matches_row check (image_path is null or image_path ~ '^<uuid>/<uuid>\.(jpg|png|webp)$' and split_part(image_path,'/',1)::uuid = workspace_id and left(split_part(image_path,'/',2),36)::uuid = id)` — pakai pola `case when` seperti `transactions_receipt_path_matches_row` supaya cast tidak error.
  - C. Function `public.recompute_savings_goal(p_goal_id uuid)` (`security definer`, `set search_path = public`): hitung `total = coalesce(sum(case kind when 'deposit' then amount else -amount end),0)`; update `current_amount = greatest(total,0)`, `is_achieved = total >= target_amount`, `achieved_at = case when total >= target_amount then coalesce(achieved_at, now()) else null end`, `updated_at = now()`.
  - D. Trigger `after insert or update or delete on savings_goal_contributions for each row` → panggil recompute untuk `coalesce(new.goal_id, old.goal_id)`. Trigger `after update of target_amount on savings_goals` → recompute (target diubah bisa mengubah status). Hindari rekursi: trigger kedua hanya `when (old.target_amount is distinct from new.target_amount)`.
  - E. Trigger `before insert on savings_goal_contributions`: tolak withdraw yang membuat total < 0 (`raise exception 'withdraw exceeds goal balance'`), dan paksa `new.workspace_id` = workspace goal-nya (jangan percaya klien), `new.user_id = auth.uid()`.
  - F. Revoke update kolom `current_amount, is_achieved, achieved_at` dari role `authenticated` (`revoke update (...) on public.savings_goals from authenticated;` lalu `grant update (title, description, target_amount, start_date, target_date, icon, color, image_path) ...`). Contributions: drop policy `sgc_update` (setoran tidak diedit, hanya dihapus).
  - G. Backfill: `select public.recompute_savings_goal(id) from public.savings_goals;` — **hanya** jika goal punya contributions; goal tanpa contributions tapi `current_amount > 0` (data manual lama) dimigrasi dengan insert satu contribution `deposit` senilai `current_amount`, note `'saldo awal'`, sebelum recompute.
  - H. Bucket `goal-images` (private, 2097152 bytes, jpeg/png/webp) — salin blok bucket dari migration `20261030000100` bagian B. Policy `storage.objects` select/insert/update/delete untuk `bucket_id = 'goal-images'` dan `split_part(name,'/',1)::uuid in (select public.user_workspace_ids(auth.uid()))`.
  - I. Tambah `savings_goals` dan `savings_goal_contributions` ke publication `supabase_realtime` (guarded, pola `20261019000300_qr_join_cutover.sql:43`).

- [ ] **Step 2: Tulis `supabase/tests/goals/goals.sql`** (pola `supabase/tests/receipts/assertions.sql`), assertion:
  - dua insert deposit 100000 + 250000 → `current_amount = 350000`.
  - target 500000, deposit hingga 520000 → `is_achieved = true`, `achieved_at is not null`; deposit lagi → `achieved_at` tidak berubah.
  - withdraw 100000 → `is_achieved = false`, `achieved_at is null`.
  - withdraw melebihi saldo → exception `withdraw exceeds goal balance`.
  - `update savings_goals set current_amount = 1` sebagai `authenticated` → permission denied.
  - user non-anggota tidak bisa select goal/contribution workspace lain.
  - `target_date < start_date` → check violation.

- [ ] **Step 3: Jalankan** di Supabase lokal/branch: `psql "$SUPABASE_DB_URL" -f supabase/migrations/20261202000100_savings_goals_v2.sql && psql "$SUPABASE_DB_URL" -f supabase/tests/goals/goals.sql`. Expected: tanpa error, semua assertion lolos. Jalankan migration dua kali untuk cek replay-safe.

- [ ] **Step 4: Commit** — `feat(db): savings goals v2 – dates, images, contribution-driven totals`

---

### Task 2: `lib/goals.ts` — status, pace, dan emosi Otter

**Files:**
- Create: `lib/goals.ts`
- Create: `lib/__tests__/goals.test.ts`
- Modify: `lib/envelopeAccounting.ts` (ganti `SavingsGoal` jadi `export type SavingsGoal = Goal` re-export dari `lib/goals.ts`)

**Interfaces:**
- Produces:
```ts
export type Goal = {
  id: string; workspace_id: string; created_by: string | null;
  title: string; description: string | null;
  target_amount: number; current_amount: number;
  start_date: string; target_date: string | null;   // 'YYYY-MM-DD'
  icon: string; color: string; image_path: string | null;
  is_achieved: boolean; achieved_at: string | null;
  created_at: string; updated_at: string;
};
export type GoalStatus = 'active' | 'achieved' | 'overdue';
export type GoalPace = 'ahead' | 'on_track' | 'behind' | 'no_deadline';
export type GoalSummary = {
  status: GoalStatus; percent: number;            // 0..100, dibulatkan
  remaining: number; daysLeft: number | null;     // null tanpa target_date; 0 = hari ini
  expectedPercent: number | null;                 // persen ideal hari ini menurut garis lurus start→target
  pace: GoalPace;
  perMonthNeeded: number | null;                  // remaining / sisa bulan (min 1), dibulatkan ke atas ke 1000
  perDayNeeded: number | null;
};
export function computeGoalStatus(goal: Goal, today?: string /* 'YYYY-MM-DD' lokal */): GoalSummary;
export type GoalOtter = { variant: OtterVariant; speechKey: GoalSpeechKey };
export type GoalSpeechKey =
  | 'goalOtterAchieved' | 'goalOtterOverdue' | 'goalOtterFresh' | 'goalOtterSleepy'
  | 'goalOtterAhead' | 'goalOtterOnTrack' | 'goalOtterBehind' | 'goalOtterUrgent' | 'goalOtterNoDeadline';
export function pickGoalOtter(summary: GoalSummary, lastContributionDate: string | null, today?: string): GoalOtter;
export function groupGoals(goals: Goal[], today?: string): Record<GoalStatus, Goal[]>;
export function localToday(now?: Date): string; // 'YYYY-MM-DD' zona lokal
```

**Aturan (nilai dikunci di sini):**
- `status`: `is_achieved` → `achieved`; else `target_date` != null dan `target_date < today` → `overdue`; else `active`.
- `pace` (hanya bila ada `target_date`): `delta = percent - expectedPercent`; `delta >= 10` → `ahead`; `delta >= -10` → `on_track`; selain itu `behind`.
- `pickGoalOtter` — dicek berurutan, pertama yang cocok menang:

| Kondisi | variant | speechKey |
|---|---|---|
| status `achieved` | `rich` | `goalOtterAchieved` |
| status `overdue` | `crying` | `goalOtterOverdue` |
| percent = 0 dan belum ada setoran | `welcome` | `goalOtterFresh` |
| setoran terakhir > 30 hari lalu | `sleeping` | `goalOtterSleepy` |
| `daysLeft <= 14` dan `percent < 75` | `panic` | `goalOtterUrgent` |
| pace `behind` | `reminder` | `goalOtterBehind` |
| pace `ahead` | `happy` | `goalOtterAhead` |
| pace `on_track` | `thinking` | `goalOtterOnTrack` |
| pace `no_deadline` | percent ≥ 60 → `happy`, else `thinking` | `goalOtterNoDeadline` |

- `groupGoals` urutan: `active` berdasarkan `daysLeft` naik (null paling akhir); `achieved` berdasarkan `achieved_at` turun; `overdue` berdasarkan `target_date` naik.

- [ ] **Step 1: Tulis test gagal** `lib/__tests__/goals.test.ts`, minimal:
  - `computeGoalStatus` goal 10jt, 3jt terkumpul, start `2026-01-01`, target `2026-12-31`, today `2026-07-02` → `percent 30`, `expectedPercent 50`, `pace 'behind'`, `daysLeft 182`, `perMonthNeeded 1000000` (7jt / ceil(182/30)=7 bulan). Kasus pembulatan: target_date 180 hari lagi → 6 bulan → `1167000` (1.166.667 di-ceil ke 1000).
  - target_date = today → `status 'active'`, `daysLeft 0`. target_date = kemarin → `'overdue'`.
  - tanpa target_date → `pace 'no_deadline'`, `daysLeft null`, `perMonthNeeded null`, tidak pernah overdue.
  - current 5.2jt / target 5jt, `is_achieved true` → `percent 100`, `status 'achieved'`.
  - setiap baris tabel `pickGoalOtter` di atas punya satu test (9 test), termasuk prioritas: goal overdue yang juga tidur → `crying`.
  - `groupGoals` urutan sesuai aturan.
  - `localToday(new Date(2026, 11, 2, 23, 30))` → `'2026-12-02'`.
- [ ] **Step 2:** `npx vitest run lib/__tests__/goals.test.ts` → FAIL (module not found).
- [ ] **Step 3:** Implementasi. Selisih hari dihitung dari parse `YYYY-MM-DD` ke `Date.UTC` (pola `computeDaysUntilDue` di `lib/billReminderEngine.ts`). Sisa bulan = `max(1, ceil(daysLeft / 30))`.
- [ ] **Step 4:** Ubah `lib/envelopeAccounting.ts`: `SavingsGoal` = `Goal`. Pertahankan `getGoalOtterMood` sementara (dihapus di Task 7). `npm test` → PASS semua (termasuk `envelopeAccounting.test.ts` — sesuaikan fixture bila tipe baru mewajibkan field; gunakan helper `makeGoal(partial)` di test).
- [ ] **Step 5: Commit** — `feat(goals): status, pace and otter mood rules`

---

### Task 3: Data layer — `lib/goalsApi.ts`, `lib/goalImages.ts`, `hooks/useGoals.ts`

**Files:**
- Create: `lib/goalsApi.ts`, `lib/goalImages.ts`, `hooks/useGoals.ts`
- Create: `lib/__tests__/goalsApi.test.ts`, `lib/__tests__/goalImages.test.ts`

**Interfaces:**
- Consumes: `Goal` (Task 2), `inspectReceiptImage`, `ReceiptImage` dari `lib/transactionInput.cjs`, `supabase` dari `lib/supabase.ts`.
- Produces:
```ts
// lib/goalsApi.ts
export type GoalInput = { title: string; description?: string | null; target_amount: number;
  start_date: string; target_date: string | null; color?: string; icon?: string };
export type GoalContribution = { id: string; goal_id: string; user_id: string | null;
  amount: number; kind: 'deposit' | 'withdraw'; note: string | null; created_at: string };
export function validateGoalInput(input: GoalInput): { ok: true } | { ok: false; errorKey: string };
export async function listGoals(workspaceId: string): Promise<Goal[]>;
export async function getGoal(goalId: string): Promise<Goal | null>;
export async function createGoal(workspaceId: string, input: GoalInput): Promise<Goal>;
export async function updateGoal(goalId: string, patch: Partial<GoalInput> & { image_path?: string | null }): Promise<Goal>;
export async function deleteGoal(goal: Goal): Promise<void>;      // hapus gambar dulu (best-effort), lalu row
export async function addContribution(goalId: string, amount: number, kind: 'deposit' | 'withdraw', note?: string): Promise<Goal>; // return goal ter-refresh
export async function listContributions(goalId: string): Promise<GoalContribution[]>; // terbaru dulu, limit 100
export async function deleteContribution(id: string): Promise<void>;

// lib/goalImages.ts
export const GOAL_IMAGE_BUCKET = 'goal-images';
export function buildGoalImagePath(workspaceId: string, goalId: string, ext: 'jpg' | 'png' | 'webp'): string;
export async function uploadGoalImage(image: ReceiptImage, workspaceId: string, goalId: string): Promise<string>; // upsert:true, throw bila gagal
export async function resolveGoalImageUrl(path: string | null): Promise<string | null>; // signed URL TTL 300s
export async function removeGoalImage(path: string | null): Promise<void>;

// hooks/useGoals.ts
export function useGoals(workspaceId: string | undefined): {
  goals: Goal[]; loading: boolean; error: string | null; refresh: () => Promise<void>;
};
```

- `validateGoalInput` errorKey: `goalErrTitle` (judul kosong / > 60 char setelah trim), `goalErrAmount` (≤0 atau > 1e12), `goalErrDates` (target < start).
- `useGoals`: fetch `listGoals`, subscribe realtime channel `goals:<workspaceId>` pada `savings_goals` filter `workspace_id=eq.<id>`, panggil `refresh` saat ada event; unsubscribe saat unmount/ganti workspace.
- Signed URL **tidak boleh** disimpan ke DB/AsyncStorage (sama seperti `lib/receipts.ts`).

- [ ] **Step 1:** Test gagal: `validateGoalInput` (3 errorKey + kasus valid), `buildGoalImagePath('ws','g','png') === 'ws/g.png'`, `uploadGoalImage` memanggil `storage.from('goal-images').upload(path, bytes, { contentType, upsert: true })` (mock `supabase` seperti di `lib/__tests__/receipts.test.ts`), `uploadGoalImage` throw bila Supabase mengembalikan error, `resolveGoalImageUrl(null) === null`, `addContribution` menolak `amount <= 0` tanpa memanggil Supabase.
- [ ] **Step 2:** `npx vitest run lib/__tests__/goalsApi.test.ts lib/__tests__/goalImages.test.ts` → FAIL.
- [ ] **Step 3:** Implementasi.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** — `feat(goals): supabase data layer, private goal images, useGoals hook`

---

### Task 4: Komponen UI goal

**Files:**
- Create: `components/GoalOtterHero.tsx`, `components/GoalListItem.tsx`, `components/ContributeSheet.tsx`, `components/GoalCelebration.tsx`
- Create: `lib/__tests__/goalComponents.test.ts`
- Modify: `context/LanguageContext.tsx`

**Interfaces:**
- Consumes: `computeGoalStatus`, `pickGoalOtter` (Task 2); `resolveGoalImageUrl`, `addContribution` (Task 3); `OtterMascot`, `SwipeableModal`, `AnimatedProgressBar`.
- Produces:
```ts
<GoalOtterHero goal={Goal} lastContributionDate={string|null} size?: 'md'|'lg' />  // otter + speech + persen + "Rp X / Rp Y" + "Rp Z/bulan lagi"
<GoalListItem goal={Goal} onPress={() => void} />                                    // thumbnail (gambar / ikon fallback), judul, progress bar, badge status, otter sm
<ContributeSheet visible goal onClose onDone={(updated: Goal, crossedTarget: boolean) => void} />
<GoalCelebration visible goal onClose />                                             // otter 'rich' xl + confetti finite (≤ 1.5 s) + tombol "Mantap!"
```
- `crossedTarget` = `!before.is_achieved && after.is_achieved`.
- ContributeSheet: toggle Setor/Tarik, input nominal (format rupiah), chip cepat 50rb / 100rb / 500rb / 1jt, catatan opsional; tombol disabled saat submit; Tarik dibatasi ≤ `current_amount` di UI juga.
- Copy baru (id / en) — salin persis:

| key | id | en |
|---|---|---|
| `tabGoals` | Goals | Goals |
| `goalsActive` / `goalsAchieved` / `goalsOverdue` | Aktif / Tercapai / Lewat Waktu | Active / Achieved / Overdue |
| `goalNew` | Target Baru | New Goal |
| `goalDeposit` / `goalWithdraw` | Setor / Tarik | Deposit / Withdraw |
| `goalPerMonth` | {amount}/bulan lagi | {amount}/month to go |
| `goalDaysLeft` | {n} hari lagi | {n} days left |
| `goalOtterAchieved` | Yeay, target tercapai! Kamu keren banget 🎉 | You did it! Goal reached 🎉 |
| `goalOtterOverdue` | Waktunya lewat... tapi belum terlambat buat lanjut, yuk! | Time's up... but it's not too late to keep going! |
| `goalOtterFresh` | Target baru! Setoran pertama paling berkesan lho | New goal! The first deposit is the best one |
| `goalOtterSleepy` | Zzz... udah lama nggak nabung ke sini | Zzz... it's been a while since your last deposit |
| `goalOtterUrgent` | Tinggal sebentar lagi! Gas nabung sekarang! | Almost out of time! Let's save now! |
| `goalOtterBehind` | Agak ketinggalan nih, butuh {amount}/bulan | A bit behind — you need {amount}/month |
| `goalOtterAhead` | Lebih cepat dari jadwal, mantap! | Ahead of schedule, nice! |
| `goalOtterOnTrack` | Sesuai jalur, pertahankan ya | Right on track, keep it up |
| `goalOtterNoDeadline` | Pelan-pelan asal konsisten 💪 | Slow and steady wins 💪 |
| `goalErrTitle` / `goalErrAmount` / `goalErrDates` | Judul wajib diisi (maks 60 huruf) / Nominal target tidak valid / Tanggal target harus setelah tanggal mulai | Title is required (max 60 chars) / Invalid target amount / Target date must be after start date |
| `goalImageFailed` | Gambar gagal diunggah. Target tetap tersimpan, coba lagi dari menu edit. | Image upload failed. Goal saved — retry from edit. |
| `goalEmptyActive` / `goalEmptyAchieved` / `goalEmptyOverdue` | Belum ada target. Yuk bikin satu! / Belum ada target yang tercapai — semangat! / Tidak ada target yang lewat waktu 👍 | No goals yet. Create one! / No achieved goals yet — keep going! / Nothing overdue 👍 |

  Jika `t()` belum mendukung placeholder `{amount}`/`{n}`, lakukan `.replace('{amount}', ...)` di pemanggil — jangan ubah signature `t`.

- [ ] **Step 1:** Test gagal (pola `lib/__tests__/commandCenterComponents.test.ts` / `savingsGoal` render harness): `GoalOtterHero` me-render `OtterMascot` dengan `variant` hasil `pickGoalOtter`; `GoalListItem` menampilkan badge `goalsOverdue` untuk goal overdue; `ContributeSheet` withdraw > current_amount → tombol disabled; `GoalCelebration` tidak memakai animasi `withRepeat(-1)` (cek dengan aturan di `animationBudget.test.ts`); setiap key copy di atas ada di `id` dan `en` (pola `uiCopyAndCategories.test.ts`).
- [ ] **Step 2:** `npx vitest run lib/__tests__/goalComponents.test.ts` → FAIL.
- [ ] **Step 3:** Implementasi. Gambar goal: `Image` dengan URI signed; refresh URL saat komponen fokus lagi bila >4 menit (TTL 5 menit). Fallback tanpa gambar: lingkaran `goal.color` + `Ionicons goal.icon`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** — `feat(goals): otter hero, list item, contribute sheet, celebration`

---

### Task 5: Layar — tab Goals, detail, form

**Files:**
- Create: `app/(tabs)/goals.tsx`, `app/goal/[id].tsx`, `app/goal-form.tsx`
- Modify: `app/(tabs)/_layout.tsx` (Tabs.Screen `goals` di antara `statistics` dan `two`, ikon `flag-outline` / `flag`, title `t('tabGoals')`), `components/DesktopSidebar.tsx` (item Goals, aktif bila `pathname.includes('goal')`), `app/_layout.tsx` (`<Stack.Screen name="goal/[id]" options={{ headerShown: false }} />`, `<Stack.Screen name="goal-form" options={{ headerShown: false, presentation: 'modal' }} />`)
- Test: `lib/__tests__/goalScreens.test.ts`

**Interfaces:**
- Consumes: `useGoals`, `groupGoals`, semua komponen Task 4, `createGoal`/`updateGoal`/`deleteGoal`/`uploadGoalImage`/`listContributions`/`deleteContribution`.
- Route params: `goal-form?id=<uuid>` (edit) atau tanpa param (create); `goal/[id]`.

**Perilaku:**
- **Tab Goals:** header berisi ringkasan total terkunci (`computeEnvelopeBalance(...).reservedInGoals`) + otter kecil; segmen Aktif/Tercapai/Lewat Waktu dengan jumlah tiap segmen; `FlatList` `GoalListItem`; FAB "+ Target Baru" → `goal-form`; empty state per segmen pakai `EmptyState` + otter (`welcome` / `thinking` / `happy`). Pull-to-refresh → `refresh()`.
- **Detail:** gambar hero (aspect 16:9, fallback warna), `GoalOtterHero size="lg"`, info tanggal mulai → target, `perMonthNeeded`, tombol Setor/Tarik → `ContributeSheet`; `onDone` dengan `crossedTarget` → tampilkan `GoalCelebration`. Riwayat setoran (nama anggota dari profil workspace yang sudah ada di `WorkspaceContext`), long-press → hapus setoran (confirm). Menu ⋯: Edit, Hapus goal (confirm, menjelaskan uang kembali "bebas dipakai").
- **Form:** field judul, deskripsi opsional, target nominal, tanggal mulai (default `localToday()`), tanggal target (opsional — toggle "Tanpa batas waktu"; pakai `CalendarDropdownModal` yang sudah ada), preset durasi chip 3/6/12 bulan mengisi target_date, pilih warna (6 swatch dari `Colors`), pilih gambar (`expo-image-picker`, `base64: true`, `quality 0.7`, lalu `inspectReceiptImage`). Pratinjau live `GoalOtterHero` + teks "Kamu perlu nabung Rp X/bulan". Simpan: `validateGoalInput` → `createGoal` → bila ada gambar `uploadGoalImage` → `updateGoal({ image_path })`; upload gagal → alert `goalImageFailed`, tetap navigate ke detail.

- [ ] **Step 1:** Test gagal: helper murni yang diekstrak dari form, `durationPresetToDate(start: string, months: 3|6|12): string` (`'2026-01-31' + 1 bulan` → `'2026-02-28'`, clamp akhir bulan), dan `buildGoalFormInitial(goal?: Goal, today: string): GoalFormState`. Taruh helper di `lib/goals.ts` (append) supaya bisa dites tanpa render layar.
- [ ] **Step 2:** `npx vitest run lib/__tests__/goalScreens.test.ts` → FAIL.
- [ ] **Step 3:** Implementasi layar + helper.
- [ ] **Step 4:** `npm test` → PASS; `npx tsc --noEmit` → 0 error (typed routes); jalankan `npx expo start --web`, buat goal dengan gambar, setor sampai tercapai, pastikan perayaan muncul dan goal pindah ke segmen Tercapai. Cek tab bar mobile (lebar < 768) dan sidebar desktop.
- [ ] **Step 5: Commit** — `feat(goals): goals tab, goal detail and create/edit form`

---

### Task 6: Integrasi home (`SavingsGoalCard`)

**Files:**
- Modify: `components/SavingsGoalCard.tsx`, `app/(tabs)/index.tsx`
- Test: `lib/__tests__/commandCenterComponents.test.ts` (update)

**Interfaces:**
- `SavingsGoalCardProps` baru: `{ goals: Goal[]; onAddGoal: () => void; onOpenGoal: (goal: Goal) => void; onContribute: (goal: Goal) => void; onSeeAll: () => void }`.

- [ ] **Step 1:** Update test: card tetap tampil ketika tidak ada goal aktif tapi menampilkan CTA "Target Baru" dengan otter `welcome` (sebelumnya `return null` → user tidak pernah menemukan fitur); tiap item menampilkan otter `sm` dari `pickGoalOtter`; "Lihat semua" memanggil `onSeeAll`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implementasi. Di `index.tsx`: ganti `useState`+`useEffect` fetch manual (baris ~194-212) dengan `useGoals(activeWorkspace?.id)` dan filter `status === 'active' || 'overdue'` untuk card; `onContribute` membuka `ContributeSheet` (bukan `router.push('/modal', ... 'Nabung untuk ...')` — hapus kedua blok di baris ~767 dan ~1383); `onAddGoal` → `router.push('/goal-form')`; `onOpenGoal` → `/goal/[id]`; `onSeeAll` → `/(tabs)/goals`. `computeEnvelopeBalance` tetap dipakai dengan goals non-achieved.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** — `feat(home): goal card opens goals, deposits via sheet`

---

### Task 7: Bersih-bersih + Otter chat tahu pace

**Files:**
- Modify: `lib/envelopeAccounting.ts` (hapus `getGoalOtterMood`), `lib/__tests__/envelopeAccounting.test.ts`, `lib/otterData.ts:55-59` (select tambah `start_date`), `lib/otterQuery.ts` (`OtterGoal` tambah `start_date?`; fakta goals tambah `perMonth` dari `computeGoalStatus`; baris jawaban `goals` menambah "butuh Rp X/bulan" bila ada target_date)
- Test: `lib/__tests__/otterQuery.test.ts`

- [ ] **Step 1:** Test gagal di `otterQuery.test.ts`: pertanyaan "target nabungku gimana?" dengan goal 10jt/3jt, target_date 180 hari dari today → jawaban memuat `Rp 1.167.000/bulan` (format sesuai `formatRp` yang ada).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implementasi; hapus `getGoalOtterMood` + test-nya (grep pastikan tidak ada pemakai). **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** — `feat(otter): goal pace in answers; drop percent-only goal mood`

---

## Nice-to-have (fase berikutnya — urut prioritas)

Masing-masing berdiri sendiri; kerjakan sebagai task terpisah setelah Task 1-7 selesai, dengan pola TDD yang sama.

### Task 8 (BUG, prioritas tinggi): Prefill form transaksi tidak jalan
`app/(tabs)/index.tsx` mengirim `duplicateType/Amount/Category/Description/Date` tapi `app/modal.tsx:93-98` membaca `type/amount/category/description` — "Bayar tagihan" dan "Settle up" membuka form kosong. Perbaikan: di `modal.tsx` baca keduanya (`params.type ?? params.duplicateType`, dst.) dan dukung `date`/`duplicateDate` untuk tanggal awal. Ekstrak `resolveModalPrefill(params): { type, amount, category, description, date }` ke `lib/` dan tes keempat field + fallback default. Commit: `fix(modal): honor duplicate* prefill params`.

### N1: Pengingat nabung (local notification)
Di `lib/notifications.native.ts` tambah `scheduleGoalReminder(goal: Goal, summary: GoalSummary)` — satu notifikasi per goal aktif dengan target_date, tanggal 1 & 15 jam 19:00, isi "Otter: {title} butuh Rp X bulan ini". Batalkan saat goal tercapai/dihapus (identifier `goal-<id>`). Toggle per goal di detail. No-op di web (`lib/notifications.ts`).

### N2: Kontribusi per anggota ("bareng")
Di detail goal: bar bertumpuk kontribusi per anggota + "Top penabung bulan ini". Fungsi murni `summarizeContributorsByUser(contributions): Array<{ userId; total; share }>`. Cocok dengan identitas app (dompet bersama).

### N3: Auto-sisihkan dari pemasukan
Saat menyimpan transaksi `income`, tawarkan chip "Sisihkan 10% ke {goal}" (goal aktif paling mendesak dari `groupGoals`). Menekan chip = `addContribution` setelah transaksi tersimpan.

### N4: Kartu pencapaian bisa dibagikan
Di `GoalCelebration`, tombol "Bagikan" → render kartu (gambar goal + otter rich + nominal) ke PNG via `react-native-view-shot` lalu `expo-sharing`. **Butuh 2 dependency baru** — cek versi kompatibel SDK 57 dulu.

### N5: Widget Android menampilkan goal terdekat
`widgets/MediumOtterWidget.tsx` + `lib/widgetPayload.ts`: tambah field opsional `topGoal { title, percent }`. Jaga kontrak payload (`lib/__tests__/widgetPayload.test.ts`) dan jangan import gambar di bundel widget (lihat komentar `lib/mascotMoods.ts`).

### N6: Arsip goal tercapai
Kolom `archived_at`; segmen Tercapai bisa disembunyikan setelah >90 hari. Kecil, tapi baru berguna kalau goal sudah banyak — terakhir.

---

## Self-review

- Coverage permintaan: goals nominal + rentang waktu (Task 1 `start_date/target_date`, Task 2 pace, Task 5 form) ✔; upload gambar (Task 1 bucket, Task 3 `goalImages`, Task 5 form) ✔; menu khusus tercapai/belum (Task 5 tab + segmen) ✔; emosi otter (Task 2 tabel, Task 4 hero/celebration, Task 6 card) ✔; nice-to-have ✔.
- Konsistensi nama: `Goal`, `GoalSummary`, `computeGoalStatus`, `pickGoalOtter`, `groupGoals`, `localToday`, `useGoals`, `addContribution`, `uploadGoalImage`, `resolveGoalImageUrl` dipakai sama di semua task.
- Risiko terbesar: Task 1 (revoke kolom + trigger) — wajib dites di DB non-production dulu sebelum deploy.
