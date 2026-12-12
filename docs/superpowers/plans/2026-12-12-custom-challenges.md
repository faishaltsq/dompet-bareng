# Tantangan Custom Implementation Plan

> **For agentic workers:** Dieksekusi inline oleh Claude (superpowers:executing-plans) — user minta langsung dikerjakan ("gas bikin"). Langkah memakai checkbox (`- [ ]`).

**Goal:** Semua pilihan tetap di fitur tantangan & sisihkan bisa diisi sendiri, dan user bisa bikin tantangan sendiri (nama + aturan + angka + tanggal) yang progresnya tetap dihitung otomatis.

**Architecture:** Sama dengan fitur tantangan sebelumnya: DB hanya menyimpan definisi tantangan, progres diturunkan dari setoran goal dan transaksi lewat fungsi murni di `lib/`. Dua jenis baru (`save_regular`, `spend_cap`) + `no_spend` diperluas (kategori, rentang ≤ 1 tahun); tiga kolom baru `title`, `category`, `period`. Form custom adalah route penuh `/challenge-form` (pola `goal-form`), preset di sheet mendapat chip "Lainnya" dengan input sendiri.

**Tech Stack:** Expo SDK 57 (expo-router typed routes), React Native 0.86, Supabase (Postgres + RLS), Vitest 5 + react-test-renderer.

**Spec:** percakapan 2026-12-12 — "buat fitur terbaru bisa dibuat custom, kita bisa input sendiri" → user memilih tantangan buatan sendiri ("kalo bisa bikin custom, gas bikin"). Keputusan desain di bawah adalah keputusan Claude, dilaporkan ke user di akhir.

## Keputusan desain

- **Jenis tantangan custom** (semuanya tetap terlacak otomatis, tanpa check-in manual):
  - `save_regular` "Nabung Rutin": setor Rp X tiap hari/minggu/bulan, N kali, ke satu goal. `end_date` diturunkan dari start + N periode − 1 hari (bulan: tanggal dijepit ke akhir bulan, berpatokan pada tanggal start).
  - `no_spend` custom "Tanpa Belanja": N hari bersih di kategori tertentu (atau semua kecuali `Tagihan`) dalam rentang start–end pilihan sendiri.
  - `spend_cap` "Batas Belanja": total belanja di kategori tertentu (atau semua kecuali `Tagihan`) ≤ Rp X selama start–end.
- **Batas:** nama 1–40 huruf (wajib di form custom), nominal custom Rp 1.000 – Rp 1.000.000.000, rentang maks 1 tahun (`end - start ≤ 365`), target hari 1–366 dan ≤ panjang rentang, jumlah setoran 1–366 (tetap dalam 1 tahun). Tanggal mulai ≥ hari ini (boleh di masa depan → status `upcoming`).
- **Preset tetap 1-tap**, tapi ada chip "Lainnya": nominal 52 minggu diketik sendiri (Rp 1.000 – 10.000.000), target Hari Tanpa Jajan diketik sendiri (≤ 30 hari, jendela tetap akhir bulan / 30 hari).
- **Sisihkan pemasukan:** chip "Lainnya" → nominal diketik sendiri (Rp 1.000 – jumlah pemasukan). Nominal tidak valid → simpan diblokir dengan pesan, bukan dilewati diam-diam.
- **Kartu hasil:** tantangan yang selesai karena tanggal (≤ 7 hari lalu) sekarang ikut dihitung progresnya, jadi kartu hasilnya menampilkan berhasil/gagal (sebelumnya hanya rentang tanggal).
- **Klien lama:** app versi lama membaca jenis baru sebagai 52 minggu (tampilan salah, data aman). Klien baru membuang jenis yang tidak dikenal. Urutan rilis wajib: **migration dulu, baru OTA** — klien baru memilih kolom `title, category, period`.

## Global Constraints

- Docs Expo v57 dibaca dulu (AGENTS.md). Route baru butuh typed routes diperbarui (`npx expo customize tsconfig.json` atau dev server).
- Tidak ada dependency npm baru. Tidak mengubah `app.json`, `eas.json`, `android/`, `plugins/`.
- Tidak menjalankan SQL ke Supabase staging/production tanpa persetujuan user. Migration diuji di Postgres lokal (docker).
- Semua copy baru di `context/LanguageContext.tsx` dalam **id dan en**. Tanggal = `'YYYY-MM-DD'` lokal (`localToday()`), bukan `toISOString()`.
- Warna dari `Colors.*`, rupiah via `formatRupiah`, input rupiah via `formatCurrencyInput`/`parseCurrencyInput`.
- Commit hanya setelah user minta.

## Review Focus

- **Bulan pendek:** Nabung Rutin bulanan mulai 31 Jan → periode 28/29 Feb, 31 Mar; `end_date` = sehari sebelum periode ke-(N+1). Test di Task 2.
- **Mulai di masa depan:** tantangan yang belum mulai tidak boleh gagal/berhasil; sisa hari dihitung dari tanggal mulai, bukan hari ini. Test di Task 2.
- **Setoran setelah tanggal selesai:** tidak mengubah hasil Nabung Rutin yang sudah lewat. Test di Task 5.
- **Data terpotong:** rentang 1 tahun bisa > 1000 transaksi; scan pengeluaran dipaginasi (urutan stabil `transaction_date, id`). Test di Task 3.
- **Replay migration lama setelah migration baru** tidak boleh memasang lagi check lama yang ketat (nama constraint sama). Test SQL di Task 1.

---

### Task 1: Migration `custom_challenges` + test SQL

**Files:** Create `supabase/migrations/20261212000100_custom_challenges.sql`, `supabase/tests/goals/custom_challenges.sql`

- Kolom baru nullable: `title text`, `category text`, `period text`.
- `drop constraint if exists` + `add` dengan **nama sama**: `savings_challenges_kind_valid` (4 jenis), `savings_challenges_no_spend_valid` (target 1–366, `end-start ≤ 365`, `target ≤ end-start+1`, tanpa goal/unit/period).
- Constraint baru: `savings_challenges_save_regular_valid` (goal wajib, unit 1000–1e9, target 1–366, period wajib, `end-start ≤ 365`), `savings_challenges_spend_cap_valid` (tanpa goal/target, unit 1000–1e9, `end-start ≤ 365`), `savings_challenges_period_valid` (`(kind='save_regular') = (period is not null)`, period ∈ day/week/month), `savings_challenges_category_valid` (null atau jenis belanja + 1–40 huruf), `savings_challenges_title_valid` (null atau 1–40 huruf setelah trim).
- Grant update tetap hanya `ended_at`.
- [ ] Test SQL: insert valid tiap jenis; tolak tiap pelanggaran; goal workspace lain → 42501; `title` tidak bisa di-update (42501); hapus goal → `save_regular` ikut terhapus; replay migration baru → jumlah check tetap 9; replay `20261207…` setelahnya tidak menolak baris custom.
- [ ] Jalankan di docker `postgres:16` → semua lulus; `challenges.sql` lama tetap lulus.

### Task 2: Logika murni

**Files:** Modify `lib/challenges.ts`, `lib/goals.ts`; Test `lib/__tests__/challenges.test.ts`

**Produces:**
- `ChallengeKind` + `'save_regular' | 'spend_cap'`, `CHALLENGE_KINDS`, `ChallengePeriod = 'day'|'week'|'month'`, `CHALLENGE_PERIODS`; `Challenge` + `title`, `category`, `period`.
- `addMonthsClamped(start, months): string` di `lib/goals.ts` (`durationPresetToDate` memakainya).
- `shiftDays(date, days)` di-export dari `lib/challenges.ts`.
- `saveRegularEndDate(start, period, count): string`.
- `computeSaveRegular(challenge, netSaved, today): SaveRegularProgress` — `{ periodNumber, totalPeriods, completedPeriods, amountPerPeriod, amountToCatchUp, savedSoFar, grandTotal, status: 'upcoming'|'on_track'|'behind'|'done'|'failed' }`; `failed` = lewat `end_date` dan belum `done`.
- `computeSpendCap(challenge, spent, today): SpendCapProgress` — `{ cap, spent, remaining, daysLeft, dailyAllowance, usedRatio, status: 'upcoming'|'on_track'|'done'|'failed' }`; `failed` begitu `spent > cap`; `dailyAllowance` dibulatkan ke bawah ke ratusan.
- `computeNoSpend`: status `'upcoming'` sebelum start; `daysLeft` dihitung dari `max(today, start)`.
- `CHALLENGE_RESULT_DAYS = 7`, `isChallengeVisible(c, today)`; `challengeTitleKey(kind)`.
- [ ] Test: end date harian/mingguan/bulanan (31 Jan, kabisat), progres Nabung Rutin (on_track/behind/done/failed/upcoming), Batas Belanja (sisa, per hari, lewat batas, selesai, upcoming), no_spend upcoming, visibilitas 7 hari.

### Task 3: Data layer

**Files:** Modify `lib/challengesApi.ts`; Test `lib/__tests__/challengesApi.test.ts`

**Produces:** `CHALLENGE_COLUMNS` + `title, category, period`; `CHALLENGE_AMOUNT_MIN/MAX`, `CHALLENGE_TITLE_MAX = 40`, `CHALLENGE_LONG_TARGET_MAX = 366`, `CHALLENGE_LONG_SPAN_DAYS = 365`; `ChallengeInput` + `title?`, `category?`, `period?`; `validateChallengeInput` untuk 4 jenis (error key baru `challengeErrTitle`, `challengeErrAmountRange`, `challengeErrCountRange`, `challengeErrCategory`); `toWritableColumns` per jenis (`save_regular` menurunkan `end_date` sendiri); baris jenis tak dikenal dibuang; `listExpenseDates(ws, start, end, category?)` dan `sumExpenses(ws, start, end, category?)` dipaginasi `range` 1000/halaman, maks 20 halaman, urut `transaction_date desc, id asc`.
- [ ] Test: payload tiap jenis, validasi tiap aturan, kategori `eq` vs `not in`, paginasi berhenti di halaman < 1000.

### Task 4: Logika form custom

**Files:** Create `lib/challengeForm.ts`; Test `lib/__tests__/challengeForm.test.ts`

**Produces:** `ChallengeFormRule`, `CHALLENGE_FORM_RULES`, `ChallengeFormState`, `CHALLENGE_WINDOW_PRESETS = [7, 14, 30]`, `buildChallengeFormInitial(today)`, `challengeFormEndDate(state)`, `shiftChallengeStart(state, start)` (menjaga panjang rentang), `resolveChallengeForm(state, activeGoalIds) → { ok: true; input } | { ok: false; errorKey }`.
- [ ] Test: nama kosong → `challengeErrTitle`; tiap aturan menghasilkan `ChallengeInput` yang lolos validasi; goal tidak aktif → goal aktif pertama; tanpa goal aktif → `challengeErrGoalRequired`.

### Task 5: Hook

**Files:** Modify `hooks/useChallenges.ts`; Test `lib/__tests__/useChallenges.test.ts`
- Progres dihitung untuk tantangan yang **terlihat** (`isChallengeVisible`). Tambah `saveRegularById`, `spendCapById`. `save_regular`: ledger sejak start, hanya baris dengan tanggal lokal ≤ `end_date`. `no_spend`/`spend_cap` meneruskan `category`.
- [ ] Test: progres kedua jenis baru, kategori diteruskan, setoran setelah selesai tidak dihitung, tantangan yang selesai 3 hari lalu tetap dihitung.

### Task 6: Kartu tantangan + tab Goals

**Files:** Modify `components/ChallengeCard.tsx`, `app/(tabs)/goals.tsx`, `context/LanguageContext.tsx`; Test `lib/__tests__/challengeComponents.test.ts`
- Judul = `title` atau judul jenis; subjudul = goal (jenis tabungan) atau kategori (jenis belanja custom). Nabung Rutin: bar, "Hari/Minggu/Bulan n/N", tombol setor (kejar/periode ini). Batas Belanja: bar terpakai, sisa + per hari, lewat batas. No-spend > 31 hari: bar, bukan grid. `upcoming`: "Mulai {date}".

### Task 7: Sheet preset — "Lainnya" + pintu ke form custom

**Files:** Modify `components/ChallengeStartSheet.tsx`, `context/LanguageContext.tsx`; Test `lib/__tests__/challengeComponents.test.ts`
- Chip `challengeUnit-custom` → input berlabel `t('challengeUnitCustomLabel')` (Rp 1.000–10 juta); chip `challengeTarget-custom` → input berlabel `t('challengeTargetCustomLabel')` (maks 30); tombol `challengeCustomCta` → tutup sheet, `router.push({ pathname: '/challenge-form' })`.

### Task 8: Layar form custom

**Files:** Create `app/challenge-form.tsx`; Modify `app/_layout.tsx`, `components/DesktopSidebar.tsx`, `context/LanguageContext.tsx`; Test `lib/__tests__/challengeFormScreen.test.ts`
- Pola `goal-form`: header tutup, `KeyboardAwareScrollView`, `GoalDatePicker` (min hari ini / min start), chip rentang 7/14/30 hari, ringkasan, error, tombol "Mulai tantangan" → `createChallenge` → `router.back()`.

### Task 9: Sisihkan nominal sendiri

**Files:** Modify `lib/goals.ts`, `components/SetAsidePicker.tsx`, `app/modal.tsx`, `context/LanguageContext.tsx`; Test `lib/__tests__/goals.test.ts`, `lib/__tests__/goalComponents.test.ts`
- `SetAsideSelection = { percent: SetAsidePercent } | { percent: 'custom'; customAmount: number }`, `SetAsideValue = ({ goalId } & SetAsideSelection) | null`; `resolveSetAsideAmount(income, selection): number` (0 bila nominal ketik < `SET_ASIDE_MIN` = 1.000 atau > pemasukan); modal memblokir simpan dengan `setAsideCustomInvalid` sebelum `setSubmitting(true)`.

### Task 10: Verifikasi

- [x] `npx vitest run` (baseline: 6 test `widgetPayload` gagal karena tanggal; hasil akhir 1165 lulus, 6 gagal yang sama), `npx tsc --noEmit` bersih, `npx expo export --platform web` sukses (rute `/challenge-form` ikut), test SQL di docker (Postgres 16) ketiganya exit 0.
- [ ] Laporkan ke user; minta persetujuan sebelum migration ke Supabase production, commit/PR, dan OTA.
