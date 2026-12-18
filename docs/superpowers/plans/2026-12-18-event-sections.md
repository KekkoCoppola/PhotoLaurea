# Proclamazione / Festa sections Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From 21/12 the home and every album are split into a "Festa" section on top and a "Proclamazione" section under a divider; each item belongs to a day by capture date.

**Architecture:** The backend adds `day` (`YYYY-MM-DD`) to every gallery item; the phone reads the photo's capture day before compressing it and sends it as `takenDay` with the upload. The client maps `day` to an event and groups users/items into sections.

**Tech Stack:** React 19 + TS + Vite, vitest; Apps Script (global functions in `apps-script/src/lib.js`, tested through `node:vm`), deployed with clasp.

**Spec:** `docs/superpowers/specs/2026-12-18-event-sections-design.md`

## Global Constraints

- Festa day: `2026-12-21`; `day >= '2026-12-21'` → festa, else proclamazione. Calendar days are Europe/Rome.
- Sections only appear when today (Rome) >= `2026-12-21`; before that home and album look exactly as now.
- Item `day` = min(capture day, upload day). Capture day order: phone `takenDay` (EXIF DateTimeOriginal → EXIF DateTime → `File.lastModified`), else Drive `imageMediaMetadata.time`, else `createdTime` (Rome day).
- Item without `day` (old cached answer) counts as proclamazione.
- Copy: dividers "Festa" / "Proclamazione"; empty festa block "Ancora nessun post per la festa" / "Tocca la fotocamera e carica il primo!".

## Review Focus

- `takenDay` sent by a client is garbage or in the future → backend ignores it / clamps to the upload day (Task 1 tests).
- EXIF inside a HEIC/PNG or truncated JPEG → `exifDay` returns null, never throws (Task 2 tests).
- A user whose only festa item is private → stays in Proclamazione for others (feed `items` already excludes private items; Task 3 test on `sectionUsers`).
- Own user uploading at the festa with no feed row yet → own local cards appear in the festa section (Task 3).
- Album with only proclamazione items after 21/12 → single "Proclamazione" divider, no empty Festa block (Task 2 `splitByEvent` test).

---

### Task 1: Backend `day` per item and `takenDay` on upload

**Files:** Modify `apps-script/src/lib.js`, `apps-script/src/Code.js`; Test `apps-script/test/lib.test.js`

**Produces:** `itemDay(file) -> 'YYYY-MM-DD'`; `toItem(f).day`; `uploadMeta(kind, original, date, { takenDay })` sets `appProperties.takenDay` when valid and `<=` Rome day of `date`.

- [ ] Tests: `itemDay` uses valid `appProperties.takenDay`; ignores invalid (`'2026-13-40'`, `'x'`); clamps a takenDay after the upload day to the upload day; falls back to `imageMediaMetadata.time` `'2026:12:17 11:30:00'` → `'2026-12-17'`; falls back to `createdTime` `'2026-12-16T23:30:00Z'` → `'2026-12-17'` (Rome). `summarizeUsers(...).items[0].day` and `albumItems(...)[0].day` present. `uploadMeta('media', 'a.jpg', new Date('2026-12-21T10:00:00Z'), { takenDay: '2026-12-17' }).appProperties.takenDay === '2026-12-17'`; future / invalid takenDay → no `takenDay`.
- [ ] Run `npx vitest run apps-script` → FAIL. Implement. Run → PASS.
- [ ] `Code.js`: `imageMediaMetadata(width,height,rotation,time)` in both item queries; pass `takenDay: req.takenDay` to `uploadMeta` in `openResumable_`.
- [ ] Commit.

### Task 2: Client pure modules — events calendar and capture day

**Files:** Create `src/home/events.ts`, `src/home/events.test.ts`, `src/upload/takenDay.ts`, `src/upload/takenDay.test.ts`; Modify `src/home/eventSubtitle.ts` (use `romeDay`), `src/home/items.ts` (`day?: string`).

**Produces:**
- `romeDay(date: Date): string`
- `type EventId = 'festa' | 'proclamazione'`; `FESTA_DAY = '2026-12-21'`; `eventOfDay(day?: string): EventId`; `sectionsOn(now: Date): boolean`; `EVENT_LABEL: Record<EventId, string>`
- `splitByEvent<T extends { day?: string }>(items: T[]): { event: EventId; items: T[] }[]` — festa first, empty groups omitted.
- `exifDay(buf: ArrayBuffer): string | null` (JPEG APP1 Exif: 0x9003 in Exif IFD, else 0x0132 in IFD0; both byte orders)
- `takenDayOf(file: File, now?: Date): Promise<string | null>` — exifDay of first 128 KB, else `romeDay(new Date(file.lastModified))` when set and not after `now`, else null.

- [ ] Tests (events): `eventOfDay('2026-12-20')` proclamazione, `'2026-12-21'`/`'2026-12-22'` festa, `undefined` proclamazione; `sectionsOn` false at `2026-12-20T22:59:00Z`, true at `2026-12-20T23:00:00Z`; `splitByEvent` order + empty-group omission. Existing `eventSubtitle` tests still pass.
- [ ] Tests (takenDay): synthetic little/big-endian JPEG with DateTimeOriginal → day; IFD0 DateTime only → day; non-JPEG / truncated → null; `takenDayOf` falls back to lastModified.
- [ ] FAIL → implement → PASS. Commit.

### Task 3: Upload carries `takenDay`; home sections

**Files:** Modify `src/upload/queue.ts` (`addDraft`), `src/home/Home.tsx`, `src/home/Home.css`; Create `src/home/sections.ts`, `src/home/sections.test.ts`, `src/home/SectionDivider.tsx` (+ css)

**Produces:** `sectionUsers(users: FeedUser[], ownName: string, ownEvent: EventId | null): { event: EventId; users: FeedUser[] }[]` — festa section first (even empty); user in festa if any `items` (or `recent` when `items` missing) has a festa day; returned users have `recent`/`count` restricted to their section; `ownEvent` (from local cards) forces the own user into that section.

- [ ] `addDraft`: `extra: { takenDay }` from `takenDayOf(file)` read before `detach` (errors → no takenDay). Flows to `startUpload` via `extra`.
- [ ] Tests `sectionUsers`: festa item → festa section, `count` festa only; none → proclamazione; nobody → festa `users: []`; order preserved; `ownEvent: 'festa'` moves own user with zero festa items.
- [ ] Home: when `sectionsOn(now)`, render sections with `<SectionDivider>`; empty festa → half-page block. Before 21/12 unchanged.
- [ ] Tests + `npm run build`. Commit.

### Task 4: Album sections

**Files:** Modify `src/home/Album.tsx`, `src/home/Album.css`

- [ ] When `sectionsOn(now)`: `splitByEvent(album.items)`; each group → `SectionDivider` + its own two-column grid. Before: unchanged.
- [ ] `npm test`, `npm run build`. Commit.

### Task 5: Deploy and verify

- [ ] `clasp push` + `clasp update-deployment` (deployment `AKfycbzKQCAr…cS2rsw`) from `apps-script/`; `curl -sL --data '{"action":"feed"}' <exec>` → `BAD_CODE`.
- [ ] Preview with a faked date ≥ 21/12: home sections, empty festa block, album dividers; before 21/12 unchanged.
- [ ] Ask before pushing the frontend (push to main deploys GitHub Pages).
