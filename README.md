# ReadLoop

**Read more. Remember more.**

ReadLoop is a personal reading companion: keep a shelf of the books you are reading, save short notes in your own words, turn any note into a five-slide AI concept lesson with a quiz, and answer spaced reviews on **Day 1, Day 7 and Day 30**. Retention scores (overall, per book and per interval) are computed by the database from your own review history.

Built with **Next.js 16 (App Router) + React 19 + TypeScript (strict)**, **Tailwind CSS + shadcn/ui + Radix + lucide-react + framer-motion**, **Supabase (Postgres, Auth, RLS)**, **Zod** and server-only **OpenAI-compatible LLM** calls. Designed for one-pass deployment on **Vercel**.

---

## Table of contents

1. [Features](#features)
2. [Routes and screens](#routes-and-screens)
3. [Tech stack](#tech-stack)
4. [Project structure](#project-structure)
5. [Quick start](#quick-start)
6. [Environment variables](#environment-variables)
7. [Supabase setup](#supabase-setup)
8. [Google OAuth](#google-oauth)
9. [LLM configuration](#llm-configuration)
10. [Book search (Open Library + Google Books fallback)](#book-search)
11. [Discover and Sarvam speech](#discover-and-sarvam-speech)
12. [Seed script](#seed-script)
13. [Database test harness](#database-test-harness)
14. [API surface](#api-surface)
15. [Security model](#security-model)
16. [Product behaviour and design decisions](#product-behaviour-and-design-decisions)
17. [Accessibility and responsiveness](#accessibility-and-responsiveness)
18. [Deploying to Vercel](#deploying-to-vercel)
19. [Scripts](#scripts)
20. [Troubleshooting](#troubleshooting)
21. [Known limitations](#known-limitations)

---

## Features

- **Auth** — email + password sign-up / sign-in, Google OAuth, optional server-side **Try the demo** sign-in (`DEMO_EMAIL` / `DEMO_PASSWORD`), email-confirmation handling, cookie-based sessions via `@supabase/ssr`, protected app routes, safe `?next=` redirects, POST-only sign out.
- **Shelf** (`/shelf`) — every book with status badge and retention badge. Filter by status (with counts), search by title/author, sort by recently added or title A–Z, change status or delete from the card menu (with confirmation). Empty, filtered-empty and loading states.
- **Add a book** (`/books/new` or the modal on the shelf) — search-as-you-type against Open Library (400 ms debounce, stale requests cancelled, 5 s timeout, up to 8 results), optional Google Books fallback, or enter the book manually. Title, author, status and a one-line reason are validated with Zod; duplicates are blocked.
- **Book page** (`/books/[id]`) — cover, retention ring, inline-editable "why you are reading this", status selector, and **Notes** / **Lessons** tabs with full CRUD.
- **Notes** — add a note (up to 8000 characters) with an optional chapter/page reference, edit inline, delete with confirmation. Lessons made from a deleted note are kept; their *Regenerate* action is disabled.
- **AI lessons** — generate a five-slide concept lesson (Main idea, Why it matters, Example, Practical tip, Quick check) from a note. The quiz's four options are shuffled server-side with a seeded Fisher–Yates pass with the answer key updated. Invalid model output is retried once. Vague notes return a helpful message shown in the UI. Rate limit: **10 generations per user per rolling hour** (HTTP 429 with a clear message and `Retry-After`).
- **Full-screen lesson viewer** — 5 slides, progress dots, left/right arrow keys, framer-motion transitions, view/edit modes, Save, Discard (with confirmation), Regenerate (with confirmation when there are unsaved changes) and an explanation on the quiz slide.
- **Today** (`/today`) — due reviews oldest first, one question at a time. Answers are graded on the server (`answer_review` RPC); the client only sends which option was chosen. Handles double submits, already-answered reviews (409), removed reviews (404), retry on network errors, correct/incorrect feedback with explanation, an end-of-session summary, onboarding empty state for new users and a "caught up" state with the next review time.
- **Account** (`/account`) — profile, overall retention ring, accuracy by interval (Day 1 / 7 / 30 with "No quizzes yet" when empty), library stats, CSV export of every answered review and sign out.
- **Polish** — dark Perplexity-style palette, Inter via `next/font`, desktop sidebar + mobile bottom tabs, skeletons (`loading.tsx`), empty states with CTAs, error boundaries with retry, inline errors and sonner toasts, keyboard-friendly focus rings, ARIA labels, reduced-motion support, responsive from 360 px to 1440 px+.

---

## Routes and screens

| Route | Type | Purpose |
| --- | --- | --- |
| `/` | Server | Redirects to `/today` (signed-in) or `/login` via middleware |
| `/login`, `/signup` | Client form | Email/password auth and Google OAuth |
| `/auth/callback` | Route handler | Exchanges a PKCE `code` or email `token_hash` for a session |
| `POST /auth/demo` | Route handler | Server-side sign-in to `DEMO_EMAIL` / `DEMO_PASSWORD`, HttpOnly session cookies | `503` if demo env missing, `502` if Supabase rejects |
| `POST /auth/signout` | Route handler | Clears the session and redirects (303) to `/login` |
| `/shelf` | App page | Shelf with filters, search, sort, card menu, add-book modal |
| `/books/new` | App page | Full-page add-book form (same `BookForm` as the modal) |
| `/books/[id]` | App page | Book header, notes CRUD, lessons list, lesson generation and viewer |
| `/today` | App page | Due review queue, quiz session and summary |
| `/account` | App page | Profile, retention, interval accuracy, stats, CSV export, sign out |

Each app page has a colocated `loading.tsx` skeleton, and `app/(app)/error.tsx` provides a retry boundary. `app/not-found.tsx` and `app/global-error.tsx` cover 404s and root errors.

---

## Tech stack

- **Next.js 16.5** (App Router, Route Handlers), **React 19.3**, **TypeScript 5.9** with `strict: true`
- **Tailwind CSS 3.4** + `tailwindcss-animate`, **shadcn/ui**-style primitives on **Radix UI** (`dialog`, `alert-dialog`, `dropdown-menu`, `select`, `tabs`, `label`, `separator`, `slot`), **lucide-react**, **framer-motion** (respects `prefers-reduced-motion`), **sonner**
- **Supabase**: `@supabase/supabase-js`, `@supabase/ssr`, Postgres with Row Level Security, triggers and `SECURITY DEFINER` RPCs
- **Zod** for every request body, LLM response and external API response
- **tsx** for the seed script

---

## Project structure

```text
app/
  (app)/                    protected pages (shared AppShell layout)
    account/                page, loading, account-client
    books/[id]/             page, loading, book-detail-client
    books/new/              page, loading, new-book-client
    shelf/                  page, loading, shelf-client
    today/                  page, loading, today-client
    error.tsx, layout.tsx
  api/
    account/export/         GET  CSV export
    books/                  POST add book
    books/[id]/             PATCH status/reason, DELETE book
    books/search/           GET  Open Library (+ Google Books fallback) proxy
    concepts/               POST save lesson + 3 reviews (RPC)
    concepts/[id]/          PATCH edit lesson, DELETE lesson
    concepts/generate/      POST generate draft (rate limited, server-only LLM)
    notes/                  POST add note
    notes/[id]/             PATCH edit note, DELETE note
    reviews/answer/         POST grade answer (RPC)
  auth/callback/, auth/signout/
  login/, signup/, layout.tsx, globals.css, error pages
components/
  account/, auth/, books/, lessons/, shelf/, today/   feature components
  ui/                      shadcn-style primitives
  app-shell.tsx, book-cover.tsx, empty-state.tsx, error-state.tsx,
  logo.tsx, providers.tsx, retention-ring.tsx, status-badge.tsx
lib/
  supabase/{client,server,middleware}.ts
  data.ts                  server-only page data fetchers (RSC)
  llm.ts                   system prompt, user message, shuffle, retry, fetch
  validation.ts            Zod schemas, error codes, constants
  openlibrary.ts           Open Library + Google Books search
  concepts.ts, csv.ts, http.ts, auth.ts, api-client.ts, rpc-errors.ts, utils.ts
supabase/
  migrations/001_init.sql  complete schema, RLS, triggers, RPCs
  tests/                   local Postgres harness (stub + RLS/RPC assertions)
scripts/seed.ts            demo data seeder (service role, local use)
types/database.ts          typed Supabase schema
middleware.ts              session refresh + route protection
```

---

## Quick start

**Prerequisites:** Node.js 20+ (tested on Node 24), npm, a Supabase project (free tier is fine). Optional: a local PostgreSQL 15+ to run the SQL test harness.

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env.local      # Windows: copy .env.example .env.local
#    then fill in the Supabase keys, and the LLM keys

# 3. Apply the database migration
#    Supabase Dashboard -> SQL Editor -> paste supabase/migrations/001_init.sql -> Run
#    (or `supabase db push` with the Supabase CLI)

# 4. Enable Google OAuth (optional but recommended) - see below

# 5. Start the dev server
npm run dev                     # http://localhost:3000

# 6. (Optional) Fill the app with demo data
#    First set SEED_PASSWORD (required, 8+ characters) and optionally SEED_EMAIL
#    in .env.local (see .env.example), then:
npm run seed                    # sign in with the SEED_EMAIL / SEED_PASSWORD you chose
```

First-run path: `/signup` → add a book → open the book → save a note → **Generate lesson** → review the draft → **Save lesson** → the three reviews are created atomically → sign in again on Day 1 (or seed data) to see the queue on `/today`.

---

## Environment variables

Copy `.env.example` to `.env.local`. Add the same variables in **Vercel → Project → Settings → Environment Variables**. Only `NEXT_PUBLIC_*` values reach the browser.

| Variable | Required | Scope | Description |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | public | Supabase project URL (`https://<ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | public | Supabase anon/publishable key (RLS protects all data) |
| `SUPABASE_SERVICE_ROLE_KEY` | only for seeding | **server/script only** | Bypasses RLS. Used by `scripts/seed.ts`; never referenced by app code and must never be prefixed with `NEXT_PUBLIC_` |
| `LLM_API_KEY` | yes for lessons | **server only** | API key for any OpenAI-compatible chat completions provider |
| `LLM_BASE_URL` | yes for lessons | **server only** | Base URL, e.g. `https://api.openai.com/v1`. A full `.../chat/completions` URL also works |
| `LLM_MODEL` | yes for lessons | **server only** | Model name, e.g. `gpt-4o-mini` |
| `SARVAM_API_KEY` | yes for speech | **server only** | Sarvam AI subscription key for Discover transcription (`saaras:v4`) and TTS (`bulbul:v3`) |
| `GOOGLE_BOOKS_API_KEY` | no | **server only** | Enables the Google Books fallback when Open Library fails, times out or returns no results |
| `SEED_EMAIL` | no | script only | Demo account email for `npm run seed` (default `demo@readloop.app`) |
| `SEED_PASSWORD` | only for seeding | **script only** | Private password you choose for the demo account (at least 8 characters). No default; keep it in `.env.local` only. Each seed run sets the existing demo user's password to this value |
| `DEMO_EMAIL` | no | **server only** | Email of the shared demo account for `POST /auth/demo` (default `demo@readloop.app`). Set to the same email you seeded |
| `DEMO_PASSWORD` | no | **server only** | Password of the shared demo account. No default; set it to `SEED_PASSWORD`. **Try the demo** is hidden unless `DEMO_PASSWORD` is set (`DEMO_EMAIL` defaults to `demo@readloop.app`) |
| `DEMO_GENERATION_LIMIT` | no | **server only** | Shared demo lesson-generation cap per rolling hour (integer 1–10, default `3`), layered under the database's 10/hour ledger |

Notes:

- The app builds and starts even if the LLM variables are missing; generation then returns a typed `llm_not_configured` error (HTTP 500) that the UI shows politely.
- `scripts/seed.ts` loads `.env.local` and `.env` itself and refuses to run when `NODE_ENV=production`. It never prints `SEED_PASSWORD`.
- Only `.env.example` (placeholder values) is committed. All `.env` / `.env.*` files are gitignored so real keys never reach GitHub.

---

## Supabase setup

1. **Create a project** at [supabase.com](https://supabase.com) and open **Project Settings → API** to copy the project URL, `anon` key and `service_role` key.
2. **Run the migration** — open **SQL Editor**, paste the full contents of [`supabase/migrations/001_init.sql`](supabase/migrations/001_init.sql) and click **Run**. The script is idempotent and safe to re-run. With the Supabase CLI you can instead run `supabase link --project-ref <ref>` and `supabase db push`.
3. **Auth URL configuration** — in **Authentication → URL Configuration**:
   - **Site URL:** `http://localhost:3000` for local development, or your production URL.
   - **Redirect URLs:** add `http://localhost:3000/auth/callback` and `https://<your-domain>/auth/callback`.
4. **Email sign-up** — under **Authentication → Providers → Email**, either keep *Confirm email* enabled (users see a "Check your inbox" screen and the email link returns to `/auth/callback`) or disable it for instant sign-in during development. The callback supports both the PKCE `code` flow and `token_hash` + `type` links.

### What the migration creates

- `profiles` (`id` = `auth.users.id`), `books`, `notes`, `concepts`, `reviews`, and `lesson_generations` (rate-limit ledger).
- **RLS enabled on every table** with owner-only policies (`auth.uid() = user_id`, or `auth.uid() = id` for profiles). `reviews` is **SELECT-only** for `authenticated`: answers can only be written through the `answer_review` RPC.
- Triggers:
  - `on_auth_user_created` → `handle_new_user()` creates a profile and copies `full_name` / `name` from user metadata.
  - `set_updated_at()` on `books`, `notes`, `concepts`.
- Functions / RPCs (all with `set search_path = ''` and explicit grants):
  - `book_retention(book_id uuid)` → `{ answered_count, correct_count, retention_percent }` for one owned book.
  - `overall_retention()` → the same shape across all of the caller's reviews.
  - `interval_retention()` → one row per interval (`1, 7, 30`) with counts and percent.
  - `create_concept_with_reviews(...)` → inserts a concept and its three reviews (Day 1, Day 7, Day 30 from `now()`) in one transaction; returns the new concept id. Validates ownership, option uniqueness and limits.
  - `answer_review(p_review_id uuid, p_selected_index smallint)` → grades on the server from the stored answer key, records `answered_at = now()`, `selected_index`, `is_correct`, and returns `{ is_correct, correct_index, explanation }`. Rejects a second answer (`PT409`) and foreign/missing reviews (`PT404`).
- Retention is `round(correct / answered * 100)` and `null` (shown as **"No quizzes yet"**) when nothing has been answered.

---

## Google OAuth

1. In [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services → OAuth consent screen**, configure an external consent screen (app name, support email, scopes `email` and `profile`). Add test users while the app is in *Testing* mode.
2. **Credentials → Create credentials → OAuth client ID → Web application**.
   - **Authorised JavaScript origins:** `http://localhost:3000` and `https://<your-vercel-domain>`.
   - **Authorised redirect URI:** `https://<project-ref>.supabase.co/auth/v1/callback` (this is Supabase's callback, not the app's).
3. In Supabase → **Authentication → Providers → Google**: enable it, paste the **Client ID** and **Client Secret**, and save.
4. Confirm the app callback URLs are in Supabase's **Redirect URLs** allowlist (see above). The app sends `redirectTo = <origin>/auth/callback?next=<safe path>`; after exchanging the code, `/auth/callback` redirects to the sanitised `next` path or `/today`.

The Google button on `/login` and `/signup` calls `supabase.auth.signInWithOAuth({ provider: 'google' })` in the browser. If the provider is not enabled, Supabase's error message is shown inline.

---

## LLM configuration

Lesson generation runs **only on the server** in `app/api/concepts/generate/route.ts` via `lib/llm.ts`:

- `POST {LLM_BASE_URL}/chat/completions` (or the exact URL if it already ends in `/chat/completions`) with `Authorization: Bearer $LLM_API_KEY`, `model: $LLM_MODEL`, `temperature: 0.4`, JSON response mode (`response_format: { type: 'json_object' }`), 60-second timeout.
- **System prompt** (exact, `LESSON_SYSTEM_PROMPT` in `lib/llm.ts`):

  ```text
  You are a learning-design assistant inside a reading app. You turn a reader's notes from a book into one short, memorable concept lesson of exactly five slides. Each slide takes about one minute to read.
  Rules:
  - Use ONLY the concept in the notes provided. Do not add facts about the book that the notes do not support. If the notes are too vague to build a lesson, return {"error": "Notes too vague. Add more detail."}.
  - Write in plain, simple English at a high-school reading level.
  - Keep each slide to 40-70 words, except the quiz.
  - Be concrete. Avoid filler.
  - The example must be a realistic everyday situation, preferably relevant to a student in India.
  - The practical tip must be one specific action doable today in under 10 minutes.
  - The quiz is one multiple-choice question with 4 plausible options and exactly one correct answer. It must test understanding, not word-for-word recall.
  Output ONLY valid JSON: {"concept_title": "...", "slides": {"main_idea": "...", "why_it_matters": "...", "example": "...", "practical_tip": "...", "quiz": {"question": "...", "options": ["...","...","...","..."], "correct_index": 0, "explanation": "..."}}}
  ```

- **User message:**

  ```text
  Book: <title> by <author>
  Why the reader is reading it: <reason>

  Reader's notes:
  <note>

  Create the five-slide concept lesson.
  ```

- **Validation and retries:** the response is parsed as JSON (code fences and surrounding prose are tolerated), validated with Zod (`concept_title`, slide texts, limits, four distinct options, `correct_index` 0–3). Invalid JSON or a wrong shape triggers **one retry**; repeated failure returns `502 llm_invalid_output`. `{"error": "..."}` is detected first and returned as HTTP `400 notes_too_vague` with the model's message, which the UI displays on the note card and in the viewer.
- **Shuffle:** after validation, the four quiz options are shuffled server-side with Fisher–Yates and `correct_index` is remapped, so the model's answer position is never exposed in the draft.
- **Rate limit:** before calling the model, the route inserts a reservation row in `lesson_generations`, counts the caller's rows in the last rolling hour, and if the count exceeds **10** deletes the reservation and returns `429 rate_limited` with `retryAfterSeconds` and a `Retry-After` header. Reservations are released on vague notes and on LLM failures, and kept on success.
- **Error mapping:** `500 llm_not_configured` (missing env), `502 llm_failed` (upstream error/timeout/AI-side 429), `502 llm_invalid_output` (invalid after retry), `400 notes_too_vague`.

Any OpenAI-compatible provider works (OpenAI, Azure OpenAI-compatible gateways, OpenRouter, Groq, local servers). If a provider rejects `response_format`, point `LLM_BASE_URL` at a gateway that accepts it or adapt `callChatCompletion` in `lib/llm.ts`.

---

## Book search

`GET /api/books/search?q=...` (authenticated):

- Query must be 2–100 characters after trimming.
- Calls Open Library search (`https://openlibrary.org/search.json`) with a **5-second timeout**, normalising up to 8 deduplicated results (title, author, first publish year, `https://covers.openlibrary.org` cover if available, `externalId = ol:<key>`).
- If `GOOGLE_BOOKS_API_KEY` is set and Open Library errors, times out or returns no results, it falls back to the Google Books API (`externalId = gb:<id>`, covers upgraded to HTTPS).
- If everything fails the route returns `200 { results: [], unavailable: true, message }`; the form shows the message with a **Retry search** button and the user can always add the book manually.
- The `BookForm` debounces input by 400 ms, aborts stale requests with `AbortController`, and displays at most 8 results.

---

## Discover and Sarvam speech

`/discover` suggests real published books from your mood, 1–3 interests, reading time, language (English, Hindi, Marathi) and optional preferences:

- `POST /api/recommendations` asks the configured LLM (`lib/llm.ts`) for 8 books as JSON, treats `freeText` strictly as reading-preference data, verifies every suggestion in parallel with `searchBooks()` (normalised title **and** author must match), takes cover/metadata only from the book search, drops books already on your shelf, and returns up to 3. If none survive, it retries once and returns a clear empty state. Descriptions are labelled **AI-generated**.
- `POST /api/recommendations/shelf` asks the model to pick one `want_to_read` book from your shelf for the current mood and validates the returned id against your own books.
- `POST /api/speech/transcribe` accepts audio only (max 2 MB) and uses Sarvam `saaras:v4` in `translate` mode to produce English text for the preferences field. Recordings are never stored; WAV conversion via Web Audio is used as a fallback if a browser's WebM/MP4 container is rejected.
- `POST /api/speech/tts` uses Sarvam `bulbul:v3` (`shubh`, MP3) with `en-IN`, `hi-IN` or `mr-IN`. **Listen** buttons on recommendation cards and lesson slides generate only on tap, cache audio in browser memory for the session, and stop when the slide or page changes. No autoplay.
- Set the server-only `SARVAM_API_KEY` for speech features. All upstream calls have timeouts and friendly 402 (no credits), 403 (bad key) and 429 (rate limit) errors.
- Apply `supabase/migrations/002_ai_usage.sql` before using these routes: `ai_usage` has RLS with no direct client writes, and `reserve_ai_usage()` / `release_ai_usage()` atomically cap recommendations at 10/day, TTS at 40/day and STT at 20/day per user. The shared demo account has lower server-side caps (`DEMO_AI_DAILY_CAPS` in `lib/ai-usage.ts`).

---

## Seed script

`npm run seed` (via `tsx scripts/seed.ts`) creates a ready-to-explore demo account:

- Requires `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SEED_PASSWORD` (at least 8 characters), read from the environment or `.env.local` / `.env`; `SEED_EMAIL` defaults to `demo@readloop.app`. Refuses to run when `NODE_ENV=production`.
- Finds or creates the auth user `SEED_EMAIL` (email pre-confirmed, display name *Demo Reader*). If the user already exists, its password and profile are synced to `SEED_PASSWORD` / *Demo Reader*.
- Wipes that user's `books` (cascading notes, concepts, reviews) and `lesson_generations`, so the script is idempotent.
- Inserts **Atomic Habits**, **Deep Work** and **The Psychology of Money** with reasons, covers, statuses, 6 notes, 6 five-slide lessons and 18 reviews (3 per lesson):
  - **3 reviews due now** (Day 1 / Day 7 pending from the past) for the Today queue
  - **1 review already answered today** (correct)
  - earlier answered reviews (Day 1 correct, Day 7 wrong) so Account shows real numbers: overall 75% (3/4), Day 1 100% (3/3), Day 7 0% (0/1), Day 30 "No quizzes yet"
  - upcoming Day 7 / Day 30 reviews for the next-review card
- Prints a summary only — the password is never printed or stored in the repository. Sign in at `/login` with the `SEED_EMAIL` and `SEED_PASSWORD` from your private `.env.local`.

Because it uses the service role key, it bypasses RLS by design — run it only against development projects.

### Seeding the shared demo account for "Try the demo"

1. Add `DEMO_EMAIL` and `DEMO_PASSWORD` (matching `SEED_EMAIL` / `SEED_PASSWORD`, or the defaults `demo@readloop.app` + your chosen password) to `.env.local` and to **Vercel → Project → Settings → Environment Variables**. Never commit real values and never add `SUPABASE_SERVICE_ROLE_KEY` to the Vercel app.
2. Run `npm run seed` locally (requires `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SEED_PASSWORD`). This creates/confirms the auth user, sets its password to `SEED_PASSWORD` and fills the shelf with sample books, notes, lessons and reviews.
3. The **Try the demo** button appears on `/login` only when `DEMO_PASSWORD` (and optionally `DEMO_EMAIL`) is present on the server. It calls `POST /auth/demo`, which signs in server-side using the anon key (never the service role key) and stores **HttpOnly** Supabase session cookies, so browser JS cannot use the demo token to call Supabase Auth or PostgREST directly.
4. The demo account is blocked server-side from deleting books, notes and lessons (`403 forbidden`), and has a stricter generation cap (default 3/hour) on top of the database's 10/hour ledger. No account-editing or password-change endpoint exists in the app.

**What would need database / Supabase Auth rules for full defence in depth:** RLS `DELETE` policies excluding the demo user id on `books`, `notes`, `concepts`; an RLS `UPDATE` policy excluding it on `profiles`; an Auth hook (or disabling email recovery for the demo address) to stop Supabase's hosted recovery flow changing its password; and a demo-specific branch inside `reserve_lesson_generation()` for a globally enforced low hourly cap. None of these are required for the app-level protections above, and no migration was applied here.

---

## Database test harness

`supabase/tests/` contains a local-Postgres harness that proves the schema, RLS isolation, RPCs, double-answer rejection and retention maths without needing a Supabase project or Docker:

- `00_local_supabase_stub.sql` — minimal stand-ins for Supabase's `auth` schema/roles (`authenticated`, `anon`, `service_role`, `auth.users`, `auth.uid()` reading `request.jwt.claim.sub`), extension `pgcrypto` for `gen_random_uuid()`.
- `01_rls_rpc_test.sql` — assertions using two users: profile trigger, CRUD under RLS, cross-user isolation for every table, select-only reviews, `create_concept_with_reviews` atomicity/validation, `answer_review` server-side grading and double-answer rejection, retention RPCs and "no quizzes yet" values.

Run with a local PostgreSQL (15+; verified on PostgreSQL 18.6):

```powershell
# PowerShell (Windows)
$env:PGPASSWORD = 'postgres'
createdb -U postgres -h localhost readloop_test         # once
psql -w -U postgres -h localhost -d readloop_test -v ON_ERROR_STOP=1 -f supabase/tests/00_local_supabase_stub.sql
psql -w -U postgres -h localhost -d readloop_test -v ON_ERROR_STOP=1 -f supabase/migrations/001_init.sql
psql -w -U postgres -h localhost -d readloop_test -v ON_ERROR_STOP=1 -f supabase/tests/01_rls_rpc_test.sql
```

```bash
# bash / macOS / Linux
PGPASSWORD=postgres createdb -U postgres -h localhost readloop_test
PGPASSWORD=postgres psql -w -U postgres -h localhost -d readloop_test -v ON_ERROR_STOP=1 -f supabase/tests/00_local_supabase_stub.sql
PGPASSWORD=postgres psql -w -U postgres -h localhost -d readloop_test -v ON_ERROR_STOP=1 -f supabase/migrations/001_init.sql
PGPASSWORD=postgres psql -w -U postgres -h localhost -d readloop_test -v ON_ERROR_STOP=1 -f supabase/tests/01_rls_rpc_test.sql
```

Every check raises an exception on failure, so a non-zero exit code means something broke. The migration can be re-applied on top of itself (the harness runs it again to prove idempotency).

---

## API surface

All routes are dynamic, `Cache-Control: no-store`, authenticate themselves with `supabase.auth.getUser()` (never trusting the client), validate input with Zod, and return typed JSON errors:

```json
{ "error": { "code": "bad_request", "message": "…", "fieldErrors": { "title": ["…"] }, "retryAfterSeconds": 123 } }
```

Codes: `bad_request`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `duplicate_book`, `already_answered`, `notes_too_vague`, `rate_limited`, `llm_failed`, `llm_invalid_output`, `llm_not_configured`, `search_unavailable`, `server_error` (plus client-side `network_error`, `invalid_response`).

| Method & path | Body / query | Success | Notable errors |
| --- | --- | --- | --- |
| `GET /api/books/search` | `?q=` (2–100 chars) | `200 { results, unavailable, message? }` | `400` invalid query, `401` |
| `POST /api/books` | `{ title, author, status?, reason, coverUrl?, externalId? }` | `201 { book }` | `400` validation, `409 duplicate_book`, `401` |
| `PATCH /api/books/[id]` | `{ status? , reason? }` (at least one) | `200 { book }` | `400`, `401`, `404` |
| `DELETE /api/books/[id]` | — | `200 { deleted: true }` | `400`, `401`, `404` |
| `POST /api/notes` | `{ bookId, content, reference? }` | `201 { note }` | `400`, `401`, `404` (book not owned/missing) |
| `PATCH /api/notes/[id]` | `{ content, reference? }` | `200 { note }` | `400`, `401`, `404` |
| `DELETE /api/notes/[id]` | — | `200 { deleted: true }` | `400`, `401`, `404` |
| `POST /api/concepts/generate` | `{ noteId }` | `200 { draft }` (unsaved) | `400 notes_too_vague`, `401`, `404`, `429 rate_limited`, `500 llm_not_configured`, `502 llm_*` |
| `POST /api/concepts` | `{ ...conceptDraft, bookId, noteId }` (strict) | `201 { conceptId }` | `400`, `401`, `404` (book/note not owned) |
| `PATCH /api/concepts/[id]` | `conceptDraft` (strict) | `200 { concept }` | `400`, `401`, `404` |
| `DELETE /api/concepts/[id]` | — | `200 { deleted: true }` | `400`, `401`, `404` |
| `POST /api/reviews/answer` | `{ reviewId, selectedIndex }` (strict — extra keys rejected) | `200 { isCorrect, correctIndex, explanation }` | `400`, `401`, `404`, `409 already_answered` |
| `GET /api/account/export` | — | `200 text/csv` attachment | `401`, `500` |
| `POST /auth/demo` | — (same-origin POST) | `200 { ok: true }` (HttpOnly session cookies) | `403`, `502`, `503` |
| `POST /auth/signout` | — (form post) | `303 → /login` | — |
| `GET /auth/callback` | `?code=` or `?token_hash=&type=&next=` | `302` to safe `next` | `302 → /login?error=auth_callback` |

A "draft" shape (`conceptDraftSchema`) is:

```ts
{
  conceptTitle: string;        // 1–200
  mainIdea: string;            // 1–4000
  whyItMatters: string;        // 1–4000
  example: string;             // 1–4000
  practicalTip: string;        // 1–4000
  quiz: {
    question: string;          // 1–1000
    options: [string, string, string, string]; // each 1–300, four distinct (case-insensitive)
    correctIndex: 0 | 1 | 2 | 3;
    explanation: string;       // 1–2000
  };
}
```

Saving a lesson (`POST /api/concepts`) is the only action that creates reviews; rate limiting applies to generation (`POST /api/concepts/generate`), which is the only route that calls the LLM.

---

## Security model

- **RLS on every table.** Policies restrict `select`, `insert`, `update`, `delete` to rows where `auth.uid() = user_id` (profiles: `id`). `reviews` has **no insert/update/delete policy or grant** for `authenticated`; reviews are written only by `SECURITY DEFINER` functions that check ownership.
- **Never trust the client** for ownership, correctness or dates:
  - Every route re-checks `auth.getUser()` and filters by `user_id`.
  - Quiz correctness is computed in `answer_review` from `concepts.quiz_correct_index`; the client sends only `selectedIndex`, and `answerReviewSchema` is `.strict()` so `isCorrect` / `correctIndex` cannot be injected.
  - Review dates (`due_at` = `now() + interval`), `answered_at`, `is_correct` and generated IDs are all set in the database.
  - Retention scores are computed by the database (`book_retention`, `overall_retention`, `interval_retention`), never in the browser.
  - `create_concept_with_reviews` re-verifies that the book and note belong to the caller and that a concept's reviews are unique per interval; review answers cannot be changed once set.
- **RPC errors** are raised as custom SQLSTATEs `PT400/PT401/PT403/PT404/PT409` and mapped by `lib/rpc-errors.ts` to typed JSON with matching HTTP statuses; unknown database errors return a generic 500 without leaking internals.
- **No secrets in the client.** Only `NEXT_PUBLIC_SUPABASE_URL` and the anon key are exposed. The LLM key, Google Books key and service role key are read only in server code / scripts; `lib/llm.ts`, `lib/data.ts`, `lib/http.ts`, `lib/auth.ts`, `lib/rpc-errors.ts` and the server Supabase helper import `server-only`.
- **XSS safety.** No `dangerouslySetInnerHTML` anywhere; all user and model text is rendered as React text nodes. CSV export guards against spreadsheet formula injection (cells starting with `= + - @`, tab or CR are prefixed with `'`) and prepends a UTF-8 BOM.
- **Auth hardening.** Sessions are refreshed by middleware with `getUser()` (validated with Supabase Auth); redirect targets pass through `sanitizeRedirectPath` (must start with a single `/`, no `\`, never `/login`, `/signup` or `/auth`); sign out is POST-only with a 303 redirect.
- **Input limits** mirror database constraints in both Zod and SQL (title 200, author 160, reason 200, note 8000, reference 120, slide texts 4000, quiz question 1000, options 300 × 4 distinct, explanation 2000, concept title 200).
- **Rate limiting:** 10 lesson generations per user per rolling hour, enforced server-side with the `lesson_generations` ledger (see above). The shared demo account additionally uses an HMAC-signed HttpOnly counter plus a per-instance check (default 3/hour, configurable via `DEMO_GENERATION_LIMIT`), always bounded by the database's 10/hour ledger.
- **Demo isolation:** demo sessions are established only through `POST /auth/demo` with server-only `DEMO_EMAIL` / `DEMO_PASSWORD`, use HttpOnly auth cookies, and delete routes return `403 forbidden` for the demo user. Changing the password via Supabase's own hosted recovery flow would require a Supabase Auth hook; see [Seeding the shared demo account](#seeding-the-shared-demo-account-for-try-the-demo).
- **LLM prompt hygiene:** only the user's own book title/author/reason and note are sent; output is parsed as JSON, never evaluated, and strictly validated before being shown or saved.
- **Type safety:** TypeScript `strict`, no `any` (ESLint `no-restricted-syntax` on `TSAnyKeyword`), ESLint clean, typed Supabase schema in `types/database.ts`.

---

## Product behaviour and design decisions

Some requirements left room for interpretation; here is how ReadLoop resolves them.

- **Timezone.** All timestamps are stored and compared in UTC (`due_at <= now()`), and the quiz "due" logic never depends on the browser clock. For **display** (dates, "done today", next-review time) the server reads `x-vercel-ip-timezone` (falling back to UTC) and passes the zone to client components. Local development therefore shows UTC unless you send that header.
- **"Done today" / "Correct today"** count reviews answered since midnight in the display time zone; the due queue itself is purely `due_at <= now() and answered_at is null`, oldest first.
- **Saving reviews atomically.** `create_concept_with_reviews` creates exactly three reviews at `now() + 1 day`, `+ 7 days`, `+ 30 days` inside one transaction. If saving fails, nothing is created.
- **Editing lessons.** Lessons can be edited in place (`PATCH /api/concepts/[id]`, a strict `conceptDraftSchema`). The three reviews keep their original schedule and any past results; **pending** reviews automatically use the new quiz. (This endpoint goes slightly beyond the minimal API list so saved lessons are truly CRUD-able.)
- **Regenerating.**
  - From a **note**: generates a new unsaved draft and opens the viewer. Nothing is saved until the user clicks **Save lesson**.
  - From a **saved lesson** (in the list or in the viewer): generates a new draft and opens the viewer showing it as unsaved changes relative to the saved lesson. **Save changes** updates the lesson in place; **Discard changes** reverts to the saved version; closing without saving keeps the saved lesson untouched. Regenerate asks for confirmation if there are unsaved edits.
  - If the note a lesson was generated from was deleted, Regenerate is disabled with an explanation (there is no source text to regenerate from).
- **Viewer modes.** Drafts open in **view** mode; **Edit** switches to the form for the current slide; **Preview** returns to reading mode without losing edits. Arrow keys move between slides unless focus is in an input, textarea, select or contenteditable element. Closing with unsaved changes asks for confirmation. Errors from Zod are mapped to the slide that contains the invalid field, and the viewer jumps there.
- **Vague notes** are a normal user-facing outcome: the LLM's `{"error": "..."}` message is shown inline (warning style) on the note or lesson card and in the viewer when regenerating, and the generation reservation is released so it does not count toward the rate limit.
- **Duplicate books** are prevented by a unique `(user_id, title, author)` constraint. The API maps PostgreSQL `23505` to `409 duplicate_book` with a friendly message (`?` exact match is case-sensitive by design).
- **Deleting a note** keeps its lessons (`concepts.note_id on delete set null`) and their reviews. **Deleting a lesson** removes its reviews. **Deleting a book** removes notes, lessons and reviews.
- **Summary after a session.** The end-of-session summary is kept in client state (`router.refresh()` runs so the next visit starts fresh) and shows the session score, each item's verdict, the correct answer and explanation for wrong answers, and the next review time.
- **Already-answered reviews.** If a review is answered in another tab, `answer_review` rejects the second attempt (`409 already_answered`); the UI marks it as skipped, refreshes and moves on.
- **Empty states.** `/today` shows a three-step onboarding guide when the user has no lessons at all, and a caught-up summary (done today, next review, "Go to shelf") otherwise. `/account` shows "No quizzes yet" for overall and per-interval retention when there are no answered reviews, and disables CSV export with a hint when there are no answered rows.
- **Retention colours.** 80%+ green (`#34D399`), 50–79% amber (`#FBBF24`), below 50% red (`#F87171`), neutral grey for no data.

---

## Accessibility and responsiveness

- Semantic landmarks (`aside`, `nav`, `header`, `main`, `footer`), a skip link to `#main-content`, and `aria-current="page"` on active navigation.
- Every icon-only button has an `aria-label`; decorative icons are `aria-hidden`; charts/covers use `role="img"` with descriptive labels; form controls have labels, `aria-invalid` and `aria-describedby` error wiring; error boxes use `role="alert"` and quiz feedback uses a polite live region.
- Dialogs are built on Radix primitives (focus trap, Escape to close, focus return). The lesson viewer's internal confirmation overlay uses `role="alertdialog"` and cycles Tab between its two buttons while it is open. Focus-visible rings (`ring-ring`) are present on all interactive elements.
- The quiz radiogroup keeps the native radio input in the accessibility tree (visually hidden) with the whole option row as its label and a `:has(:focus-visible)` ring on the row.
- Quiz options are never colour-only: selection, correctness and "Your answer" are also indicated by icons/badges/labels.
- Dark palette: background `#0B0B0C`, surface `#141416`, elevated `#1B1B1F`, accent `#20B8CD`, success `#34D399`, error `#F87171`, warning `#FBBF24`, Inter throughout.
- `MotionConfig reducedMotion="user"` plus a CSS `prefers-reduced-motion` block disable non-essential motion. `color-scheme: dark` is set globally.
- Layouts are fluid from 360 px (single column, bottom tab bar, stacked footer buttons) up to 1440 px+ (240 px sidebar, 1100 px content column, multi-column grids), with `100dvh` for the full-screen viewer and `safe-area-inset-bottom` padding for mobile tab bars.

---

## Deploying to Vercel

1. Push the repository to GitHub/GitLab/Bitbucket and **Import** it in Vercel (framework preset: Next.js; no custom build settings needed).
2. Add environment variables for Production and Preview: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`, and optionally `GOOGLE_BOOKS_API_KEY`. **Do not** add `SUPABASE_SERVICE_ROLE_KEY` to the Vercel app unless you intentionally want to run the seed script from a trusted CI job.
3. In Supabase → **Authentication → URL Configuration**, set the Site URL to your Vercel domain and add `https://<your-domain>/auth/callback` (and preview URLs if you use them) to the Redirect URLs. If you use a custom domain, add its callback too.
4. Google Cloud OAuth client: no change needed for the redirect URI (it stays Supabase's `/auth/v1/callback`), but add the production origin to **Authorised JavaScript origins** if you use a popup flow.
5. Apply `supabase/migrations/001_init.sql` to the production Supabase project (once).
6. Deploy. Verify: `/login` → Google/email sign-in → `/shelf` → add book (search + manual) → add note → generate lesson → save → `/today` → `/account` → export CSV → sign out.
7. Optional checks after deploy: the viewer opens full-screen on a phone, keyboard arrows change slides, and `NEXT_PUBLIC_*` keys are the only Supabase values visible in the browser bundle.

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js dev server on `http://localhost:3000` |
| `npm run build` | Production build (type-checks and lints) |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint (`next lint`, includes the no-`any` rule) |
| `npm run typecheck` | `tsc --noEmit` in strict mode |
| `npm run seed` | Seed the demo account and data with the service role key |

---

## Troubleshooting

- **"Supabase is not configured"** — `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` are missing in `.env.local`; restart `npm run dev` after editing it.
- **Auth redirects to `localhost` in production** — the Supabase Site URL / Redirect URLs still point at localhost; update them and add the production `/auth/callback`.
- **"Sign in with Google" fails** — the provider is not enabled in Supabase, or the Google redirect URI is not exactly `https://<project-ref>.supabase.co/auth/v1/callback`.
- **"Lesson generation is not configured"** — set `LLM_API_KEY`, `LLM_BASE_URL` and `LLM_MODEL` on the server and redeploy/restart.
- **"Hourly limit reached"** — 10 successful generations happened in the last rolling hour; the message says how many minutes remain. Failed/vague generations do not count.
- **Search shows "unavailable"** — Open Library timed out or errored and no Google Books fallback is configured; the form still allows manual entry, and **Retry search** repeats the query.
- **Dates look like UTC locally** — `x-vercel-ip-timezone` is only set on Vercel; this affects display only, never scheduling or due logic.
- **Seed fails with "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY"** — add them to `.env.local`; the seed script reads `.env.local` and `.env` automatically.
- **Seed fails with "Missing or too-short SEED_PASSWORD"** — choose a private password of at least 8 characters, add it as `SEED_PASSWORD=...` in `.env.local`, and re-run `npm run seed`.

---

## Known limitations

- There is no password-reset or change-password screen; users can sign in with email/password (created via sign-up) or Google. Supabase's dashboard can send recovery links, and `/auth/callback` already supports the `recovery` OTP type if a reset page is added later.
- Tablets between 768 px and 1023 px use the mobile bottom tabs (the sidebar appears at `lg` and above).
- Book search depends on public Open Library / Google Books availability; the UI is designed to keep working with manual entry when they are down.
- The LLM request uses JSON mode (`response_format`); if you use a provider that does not support it, adjust `callChatCompletion` in `lib/llm.ts` or use an OpenAI-compatible gateway.
- The seed script is intended for development projects because it uses the service role key and wipes only the demo user's data.
