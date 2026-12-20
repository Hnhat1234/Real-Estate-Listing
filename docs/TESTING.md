# Verification

## Build checks

In `backend/`, run `npm run build` to check JavaScript syntax. The backend CI job runs this command after installing dependencies.

In `frontend/main/`, run `pnpm build`, `pnpm lint`, and `pnpm exec tsc --noEmit`.

## Manual API checks

Use the request shapes in [API.md](API.md):

- Check `/health`, registration, login, refresh, and logout.
- Create a draft, edit it, and check that another account cannot modify it.
- Check search filters, pagination, listing details, and Admin operations.
- When AWS is available, upload a JPEG/PNG and confirm labels and image status in the database. Check manual review and reprocessing.

## Offline AWS configuration

From the repository root, run `node scripts/prepare-media.js` to prepare the media configuration without contacting AWS. See [the media setup guide](../aws/media/README.md).
