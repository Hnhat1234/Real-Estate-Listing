# Frontend

Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS. Built as a **static export** and served from S3 behind CloudFront.

## Rendering strategy

`next.config.ts` sets `output: 'export'`, so the build produces plain HTML/JS in `out/`. Consequences and how each is handled:

| Consequence | Handling |
| --- | --- |
| No server-side data fetching | All listing/search data is fetched client-side from the API |
| No Next image optimizer | Use `img` with sizes from the API, `loading="lazy"`, and CloudFront-cached presigned URLs |
| Dynamic routes need `generateStaticParams` | Detail pages use a single SPA fallback (below), not per-listing HTML |
| Limited SEO for dynamic pages | Pre-render home and curated city pages; generate `sitemap.xml` at deploy from the DB via a script |

SPA fallback: a CloudFront Function rewrites any request to `/listings/*` that is not an asset to `/listings/_/index.html`. The page reads the ID from the path at runtime. This keeps shareable URLs without SSR.

If dynamic-page SEO becomes a requirement, move to OpenNext on Lambda + CloudFront (D1 in [PLANS.md](PLANS.md)); the page components stay the same.

## Routes

| Path | Rendering | Description |
| --- | --- | --- |
| `/` | static | Landing page, featured listings loaded client-side |
| `/search` | static shell | Filters, result list, map; filters live in the URL |
| `/listings/[id]` | SPA fallback | Listing detail, gallery, labels, contact block |
| `/login` | static | Email + password form |
| `/register` | static | Account creation form |
| `/forgot-password` | static | Request a reset link |
| `/reset-password` | static | Set a new password using `?token=` |
| `/verify-email` | static | Confirm an email address using `?token=` |
| `/dashboard` | client-guarded | Owner's listings |
| `/dashboard/listings/new` | client-guarded | Create form |
| `/dashboard/listings/[id]/edit` | client-guarded | Edit form + image manager |
| `/dashboard/profile` | client-guarded | Profile |
| `/404` | static | Not found |

Guard client-side only; the API enforces every rule regardless.

## Folder structure

```
frontend/
  app/
    layout.tsx
    page.tsx
    search/page.tsx
    listings/[id]/page.tsx
    login/page.tsx
    register/page.tsx
    forgot-password/page.tsx
    reset-password/page.tsx
    dashboard/...
    globals.css
  components/
    layout/        Header, Footer, Container
    search/        SearchBar, FilterPanel, ResultList, ResultCard, MapView
    listing/       Gallery, LabelChips, PriceBlock, AttributeGrid, OwnerActions
    forms/         ListingForm, ImageUploader, ImageSortGrid, LoginForm, RegisterForm
    ui/            Button, Input, Select, Dialog, Toast, Skeleton
  lib/
    api.ts         Typed fetch client + error mapping
    auth.ts        Token client: login, register, refresh, logout
    auth-context.tsx
    query-client.tsx
    format.ts      Currency, area, date formatting
    validation/    zod schemas for forms
  public/
  next.config.ts
  tailwind.config.ts
```

## Data fetching

- **TanStack Query** for all server state: caching, retries (2, exponential), background refetch on focus.
- Query keys are structured: `['listings', filters]`, `['listing', id]`, `['me']`.
- `lib/api.ts` wraps `fetch`, attaches the bearer token, parses the error envelope into a typed `ApiError`, and handles auth failures (see below).
- Filters are the source of truth in the URL (`searchParams`), so results are shareable and the back button works. The query key is derived from the parsed params.
- Mutations invalidate the affected keys (`listings`, `listing`, `me-listings`) rather than refetching everything.

## Auth

- `AuthProvider` exposes `{ user, role, accessToken, login, register, logout }`.
- `POST /auth/login` returns the user plus tokens only after email verification; `403 EMAIL_NOT_VERIFIED` shows a verification message and resend action on the login page. The access token lives **in memory**; the refresh token is mirrored to `sessionStorage` so a reload keeps the session.
- `POST /auth/register` creates a pending registration and queues a verification email, returns `202` without tokens, and the register page shows a "check your email" notice linking to `/login`.
- On app start, if a refresh token exists, the provider calls `POST /auth/refresh` once (single-flight) to obtain an access token before rendering guarded pages.
- Access tokens are refreshed 60 s before `exp`. All 401 responses with `TOKEN_EXPIRED` trigger one refresh and a retry of the original request.
- `TOKEN_REVOKED`, `TOKEN_INVALID`, `EMAIL_NOT_VERIFIED`, or a failed refresh clears tokens and redirects to `/login?returnTo=…`.
- Logout calls `POST /auth/logout` with the refresh token, then clears local state.
- `RequireRole` wraps dashboard routes; role comes from the `user` object returned by the API, not from decoded token claims. The UI hides create/edit actions for `user`, but the API is authoritative.
- There are no cookies, so no CSRF token is needed; state-changing requests still validate `Origin` server-side.
- `/reset-password` reads the token from the query string, submits it with the new password, then sends the user to `/login`.
- `/verify-email` reads the token from the query string and submits it to `POST /auth/verify-email`.
- Changing the email from `/settings` clears the session and redirects to `/login`; a verification email is sent to the new address.

## Listing form and image upload

- `react-hook-form` + zod resolver; the same schema shape as the API contract.
- Fields: title, description, type, price + currency, bedrooms, bathrooms, area, address, and a map pin (drag to set lat/lng).
- Save as draft at any time; **Publish** is disabled until required fields pass and at least one image is `ready`.
- Image uploader:
  1. Client checks type (`jpeg/png/webp`) and size (≤ 15 MB) before uploading.
  2. `POST /listings/{id}/images` → presigned URL.
  3. Upload with `XMLHttpRequest` (needed for progress events; `fetch` has none).
  4. Poll the image status (2 s interval, max 60 s) or call the `complete` endpoint after 60 s.
  5. Show per-image chips of labels once `ready`; show a clear message if `rejected`.
- Drag-and-drop reordering calls `PATCH .../images/order` on drop.
- Uploads are sequential per listing to avoid hitting the 30-image limit concurrently.

## Map

- MapLibre GL JS loaded via dynamic import (`ssr: false`) so it never enters the initial bundle.
- Raster tiles from an OSM-compatible provider configured by `NEXT_PUBLIC_MAP_TILE_URL`, with visible attribution.
- Markers reflect current results; clicking one selects the corresponding result card.
- No geocoding in MVP: the pin is placed by clicking, and city suggestions come from `/locations/suggest`.

## Styling and UI

- Tailwind CSS v4 with design tokens in `globals.css`: white canvas, deep green-black ink, verdigris accent, light/dark variable sets under `.dark`, and `Instrument Sans` body + `Instrument Serif` display type.
- Components use plain utility classes against the semantic tokens (`bg-surface`, `border-line`, `text-ink`, `bg-accent`, ...); shared class strings live in `lib/ui.ts`.
- Panels use hairline borders with no shadows (shadows only on overlays); radius hierarchy is panels `rounded-lg`, controls `rounded-md`, stamps/labels `rounded-xs`.
- Dark mode is opt-in from the account menu toggle, class-based on `<html>`, and persisted in `localStorage` under `rel-theme`, with an inline script applying it before content paints.
- Loading uses pulse skeletons that respect reduced motion; only hover/color transitions are animated.
- Server-renderable components by default; `"use client"` only where state, effects, or browser APIs are required.
- Skeletons for loading, explicit empty states, and inline error messages with a retry action.

## Performance

- Keep the initial bundle small: split routes and lazy-load MapLibre and the gallery.
- Track Core Web Vitals in CI and fail on regressions rather than fixed numbers.
- Use `@next/bundle-analyzer` and a size-limit check on `out/` to catch bundle growth.
- Cache hashed assets for a long time and keep HTML uncached.
- Give images explicit dimensions and `loading="lazy"` to avoid layout shift.

## Accessibility

- Semantic landmarks, one `h1` per page, labelled inputs, visible focus rings.
- Keyboard-operable gallery and filter panel; dialog focus is trapped and restored.
- Login and register forms expose inline field errors tied with `aria-describedby`.
- Alt text: `"{listing title} — photo {n}"`; label chips are supplementary text, not the only description.
- Target WCAG 2.1 AA contrast; verify with axe in tests.

## SEO

- Pre-rendered home page with metadata, Open Graph, and JSON-LD `RealEstateListing` for the featured items.
- `sitemap.xml` and `robots.txt` generated at deploy time by a script that queries published listings.
- Canonical URLs; the SPA fallback returns `200` only for real listing paths — unknown IDs render a not-found state with `noindex`.

## Build and deploy

```bash
# env is injected at build time for NEXT_PUBLIC_* values
pnpm --filter frontend build          # emits frontend/out
aws s3 sync frontend/out s3://$WEB_BUCKET --delete
aws cloudfront create-invalidation --distribution-id $DIST_ID --paths "/*"
```

Hash-named assets get long cache headers; `index.html` and the SPA fallback get `no-cache`.

## Environment

| Variable | Required | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | yes | API base including `/v1` |
| `NEXT_PUBLIC_MAP_TILE_URL` | yes | Tile template |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | yes | Google Maps API key (Maps JavaScript + Embed APIs) |
| `NEXT_PUBLIC_SITE_URL` | yes | Canonical URL for metadata |

All are public by definition; no secrets exist in the frontend. Password policy constants (minimum length, reset link expiry) are rendered from the API error responses or a small `/health`-style config response, not duplicated as env vars.
