# Brindisi e Impronta Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Double tap on an open photo = Brindisi (SVG glasses clink); long press = Impronta (your avatar on that spot). Counts and marks shared with everyone.

**Architecture:** Reactions live in Script Properties (`r:<fileId>` → `{ b: [names], i: [{ n, x, y }] }`), changed under `LockService` by a new `react` action. `feed` and `album` attach `reactions: { [fileId]: Raw }` live (not cached) and fold it into the version. The phone keeps a small store: server map + optimistic overrides + a retrying send queue.

**Spec:** `docs/superpowers/specs/2026-12-18-reactions-design.md` — deviation: Script Properties instead of a Google Sheet (no new OAuth scope, no manual re-authorisation).

## Global Constraints
- No sound. Vibration only via `navigator.vibrate` when present: brindisi `[12, 40, 8]`, impronta `10`.
- One brindisi and one impronta per person per item (names compared with `nameKey`). x, y in 0–1, 3 decimals.
- Impronta only on photo/video; brindisi on every kind (gesture on photo/video, icon on all).
- Badge on home cards / album tiles only from 3 brindisi.
- Others' private items: `react` answers FORBIDDEN.

## Tasks
- [ ] **1 Backend pure (lib.js + tests):** `applyReaction(raw, name, tipo, x, y) -> raw|null`, `reactionsFrom(props) -> map`.
- [ ] **2 Backend Code.js:** `react` action (validate, lock, read-modify-write property, return raw); `feed`/`album` attach `reactions`; feed version includes reactions hash.
- [ ] **3 Client store `src/home/reactions.ts` (+ tests for `viewOf`):** `applyServer(map, requestedAt)`, `setPeople(users)`, `setSession(code, name)`, `setToast(id, on)`, `mark(id, x, y)`, `unmark(id)`, `useReactions(id)`; queue retries network errors, drops API errors.
- [ ] **4 Wire:** useFeed / useAlbum feed the store; Home sets session.
- [ ] **5 Brindisi UI:** SVG glasses + clink animation layer, reaction row under the card, list popover, badges.
- [ ] **6 Impronta UI:** long press ring, avatars over the photo (staggered drop), name label + Togli, show/hide toggle.
- [ ] **7 Verify:** tests, build, preview with mocked API; clasp deploy; ask before publishing.
