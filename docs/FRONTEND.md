# Frontend

Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4, located in [`frontend/main/`](../frontend/main/). Built as a **static export** (`output: "export"`, `trailingSlash: true`) and served from S3 behind CloudFront.

## Rendering strategy

All data is fetched client-side from the API. `next.config.ts` emits plain HTML/JS into `out/`; the CloudFront distribution maps `403`/`404` to `/index.html` with status `200` for client-side routes. The listing detail page is a static route at `/listings/view` that reads `?id=` at runtime instead of generating per-listing HTML.

## Routes

| Path | Rendering | Description |
| --- | --- | --- |
| `/` | static shell | Landing page with featured listing, search, filters, nearby search, cursor pagination, how-it-works, FAQ, and contact sections |
| `/listings/view?id=` | static shell | Listing detail: gallery, attributes, labels, description, agent contact, embedded map |
| `/login` | static | Email/password sign-in; `EMAIL_NOT_VERIFIED` offers resend |
| `/register` | static | Account registration (creates pending registration) |
| `/forgot-password` | static | Request a reset link |
| `/reset-password` | static | Set a new password using `?token=` |
| `/verify-email` | static | Confirm email using `?token=` |
| `/dashboard` | client-guarded | Agent/admin dashboard: own listings with publish, archive, delete, edit links; admin sees admin cards |
| `/dashboard/listings/new` | client-guarded | Create listing draft |
| `/dashboard/listings/edit?id=` | client-guarded | Edit listing fields and manage photos |
| `/dashboard/listings` | client-guarded (admin) | Admin listing archive/unarchive moderation |
| `/dashboard/users` | client-guarded (admin) | Admin account role/status management |
| `/profile` | client-guarded | Signed-in account details |
| `/settings` | client-guarded | Update display name/email and change password |
| `/about`, `/contact`, `/faq`, `/privacy`, `/terms` | static | Informational pages |
| `not-found.tsx` | static | Not found page |

Client guards are UI-only; the API enforces every authorization rule.

## Folder structure

```
frontend/main/
  app/                      pages (App Router), layout.tsx, globals.css, fonts/, not-found.tsx
  components/
    Header.tsx, Footer.tsx, Menu.tsx
    ListingCard.tsx, ListingForm.tsx, ListingImageManager.tsx, ListingLabels.tsx, ListingStatusBadge.tsx
    LocationPicker.tsx, NearbyFilter.tsx
    RequireAuth.tsx, AdminNav.tsx, LoadingStatus.tsx, ListingSkeletonGrid.tsx
    LiquidGlass.tsx, GlidePane.tsx, icons.tsx, FaqList.tsx, InfoPage.tsx, LegalPage.tsx
  lib/
    api.ts            fetch wrapper, ApiError, refresh-and-retry
    auth.ts           auth, email, reset, profile API helpers
    auth-context.tsx  React auth provider
    token-store.ts    in-memory access token + sessionStorage refresh token
    theme-context.tsx light/dark theme provider
    types.ts          API response types
    validation.ts     client-side email/password/display-name checks
    format.ts, ui.ts, faq.ts
  next.config.ts
  eslint.config.mjs
  tsconfig.json
```

## Data fetching

- `lib/api.ts` wraps `fetch` using `NEXT_PUBLIC_API_URL` (default `http://localhost:3001/v1`), attaches the bearer token, parses the API error envelope into `ApiError` (`code`, `status`, `message`, `details`, `requestId`), and performs a single-flight refresh on `401 TOKEN_EXPIRED` before retrying once.
- `TOKEN_REVOKED`, `TOKEN_INVALID`, or `EMAIL_NOT_VERIFIED` clear local tokens.
- `apiUpload` posts raw image bytes with the file's content type.
- Pages use local React state and effects directly; there is no data-fetching or form library.
- The home page debounces search input (300 ms), builds `GET /listings` query parameters, and paginates with `nextCursor` stored per page. Filters and nearby selection are component state.
- Listing detail reads the `id` query parameter and loads `GET /listings/{id}`.

## Auth

- `token-store.ts` keeps the access token and user in memory and mirrors only the refresh token to `sessionStorage` (`rel_refresh_token`).
- `AuthProvider` restores a session on mount by calling `POST /auth/refresh` when a refresh token exists.
- Login stores the returned session and redirects to `returnTo` (validated as a relative path) or `/dashboard`.
- Registration returns `202`; the register page shows a "check your email" notice and links to `/login`.
- Logout calls `POST /auth/logout` (refreshing once if the access token expired) and always clears local state.
- `RequireAuth` and `RequireRole` redirect anonymous or unverified users to `/login?returnTo=...`; wrong roles redirect to `/profile`.
- `/settings` updates display name/email (`PATCH /me`) and password (`PATCH /me/password`). Changing email triggers a verification email, signs out, and redirects to login; password change also signs out.
- There are no cookies or CSRF tokens; bearer tokens are used for all protected requests.

## Listing form and images

- `ListingForm` uses controlled inputs with native `required`/`min`/`max` attributes. Fields: title, description, property type, listing type (`for_rent`, `for_sale`, `transfer`), price, currency, bedrooms, bathrooms, area, address, and coordinates.
- Creating sends `POST /listings` and navigates to the edit page; editing sends `PATCH /listings/{id}`.
- `LocationPicker` loads the Google Maps JavaScript API with `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`; clicking the map places/moves a marker and fills latitude/longitude. Manual coordinate inputs remain available if the map fails to load.
- `ListingImageManager` accepts `image/jpeg` or `image/png` up to 5 MiB, uploads with `POST /listings/{id}/images/upload`, then calls `POST /listings/{id}/images/{imageId}/complete` and displays status and labels. Deletion uses `DELETE /listings/{id}/images/{imageId}`.
- Publishing from the dashboard surfaces `details.missing` from `409 INVALID_STATE_TRANSITION` as a human-readable list of missing requirements.

## Map

- Google Maps is used throughout: dynamic JS API loading in `LocationPicker`, browser geolocation plus `google.maps.Geocoder` in `NearbyFilter` for the "nearby" radius search, and the Google Maps Embed API iframe on the listing detail page for `lat,lng`.
- The map key is optional at build time; when missing, the picker shows a manual coordinate error message and the detail page omits the map section.

## Styling and UI

- Tailwind CSS v4 via `@import "tailwindcss"` in `globals.css`, with design tokens for light and dark themes (`--canvas`, `--surface`, `--wash`, `--ink`, `--ink-soft`, `--line`, `--accent`, `--lilac`, etc.).
- The liquid-glass visual system uses translucent panels, rim highlights, and gradient fills: `glass-panel`, `glass-action`, `glass-button`, `glass-chip`, `glass-field`, `glass-stagger`, and the `LiquidGlass` component.
- Typography uses the local variable font Outfit (`--font-outfit`); display headings use `font-display`.
- Dark mode toggles the `.dark` class on `<html>`, persists in `localStorage` under `rel-theme`, and applies before paint via an inline script in `layout.tsx`.
- Skeletons use `animate-pulse` with `motion-reduce:animate-none`; layout includes a skip link, labels for inputs, and `aria-invalid`/`aria-describedby` on form errors.

## Build and deploy

```bash
cd frontend/main
pnpm install --frozen-lockfile
pnpm build        # emits frontend/main/out
pnpm lint
pnpm exec tsc --noEmit
```

The site and production GitHub Actions workflows build with `NEXT_PUBLIC_*` values from repository variables/secrets, then sync `out/` to the S3 website bucket (long cache for hashed assets, no-cache for documents). CloudFront serves the bucket through OAC.

## Environment

| Variable | Required | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | yes | API base including `/v1` |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | yes for maps | Google Maps JavaScript, Geocoding, and Embed APIs |
| `NEXT_PUBLIC_SITE_URL` | yes | Canonical URL for metadata |

All `NEXT_PUBLIC_*` values are public and baked in at build time; no secrets exist in the frontend.
