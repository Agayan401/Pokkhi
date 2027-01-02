# Pokkhi Admin

Separate, authenticated management application for the Pokkhi directory and both Explorer sites. No observation or habitat changes; no Ask Pokkhi changes. Source lives on an independent branch.

## Deploy (Clerk Hobby, no billing)

1. Deploy `worker.mjs` on the separate Cloudflare Worker named `pokkhi-admin`. Set `ASSET_REF` to the exact Git commit that contains the reviewed assets.
2. Create a Clerk application on the free Hobby plan. Do not enable paid plans, SMS, or upgrades. Enable verified email-code sign-in and Google social sign-in only (disable passwords, phone, other strategies). Restrict access to the three authorised addresses where the plan allows; the Worker enforces an independent exact allowlist regardless of Clerk restrictions.
3. Activate a **production** Clerk instance (do not use test credentials for this publishing application). Clerk production requires an owned domain and DNS verification; use the dedicated `admin.pokkhi.in` subdomain and configure only the new admin/auth DNS records. Do not change apex, www, mail or existing Explorer records. Enable Google's production OAuth credentials from that app's Google OAuth project.
4. Set `CLERK_APP_ORIGIN=https://admin.pokkhi.in` and `CLERK_PUBLISHABLE_KEY` (production key beginning pk_live_); the production frontend issuer is derived from the key and restricted to a pokkhi.in subdomain. Set `CLERK_SECRET_KEY` (sk_live_…) as a Cloudflare encrypted secret, never public source. Keep the existing encrypted exact administrator email list in `ADMIN_EMAILS`. Credentials must be provided securely and remain separate from the public source.
5. Add a custom domain for this Worker at `admin.pokkhi.in`; the Worker deliberately rejects authentication and publishing from all other origins, including workers.dev preview URLs.
6. After verifying all approved and unapproved account cases, configure a least-privilege, expiring fine-grained GitHub token, restricted to the two Pokkhi repositories and Contents read/write. Put it in Worker secret `GITHUB_TOKEN`. Set `ENABLE_PUBLISHING=true` only after successful authentication and draft review using production data. Until then users can view/edit drafts in review-only mode after sign-in, but cannot publish.
7. Verify logged-out and unapproved API calls fail; valid sessions must pass signature, origin, issuer, expiry, fresh session status and verified primary email checks. Test actual catalogue load and review. Do not publish test species/photo changes. Confirm Worker CPU usage remains under the free account's limits; if insufficient, move publication processing to a free GitHub Actions workflow rather than upgrading billing.

The Clerk public SDK is loaded only from the instance's configured production frontend domain. The public login shell has no access to data-editing APIs unless the verified account is authorised. Preview URLs cannot administer the public sites. All publication updates are fast-forward only; partial two-repository updates are reported.

## Editor

Search 555 existing directory entries; add accepted species from the 990-species AviList v2026 regional catalogue. Existing stable IDs and crosswalk retained. Correct normalisation and small English spelling errors; reject unverified taxon changes or duplicates. No reference outside the regional catalogue. Local AVIF conversion uses the pinned Apache-2.0 jsquash encoder; supported input depends on browser decoding capabilities (JPEG, PNG, WebP etc.). Valid existing AVIF files within 8 MB / 55 megapixels are preserved byte-for-byte. Other images use quality 85 and a maximum long edge of 4800px. Photo attribution and permission confirmation required; the editor's review step displays actual normalised fields. Explicit confirmation then stages both commits. GitHub version history records changes. No password bypass.

## Tests

Tests use copies of published data, not remote writes. Prepare fixtures with `test/fetch-fixtures.sh`, then `node --test test/admin.test.mjs` (Node 22+, sharp). Browser smoke test: `node test/browser.cjs` (Playwright, Chromium, sharp; set CHROMIUM_PATH if needed). Browser test uses a nonpublishing local mock service. The encoder itself can be tested in Node by supplying the WASM instantiation callback.
