# Pokkhi Admin

Separate, authenticated management application for the Pokkhi directory and both Explorer sites. No observation or habitat changes; no Ask Pokkhi changes. Source lives on an independent branch.

## Deploy

1. Create a separate Cloudflare Worker named `pokkhi-admin` and upload `worker.mjs`. Do not replace the existing assistant Worker.
2. Set `ASSET_REF` to the exact Git commit containing this directory. Assets and AVIF encoder are loaded from that immutable GitHub revision, never from a moving branch.
3. Protect the Worker (including preview URLs) with Cloudflare Access. Configure Google as an identity provider and email one-time PIN; configure the Access application's Allow rule with **only** the approved individual emails and no bypass rule. Set the Worker variables `ACCESS_ISSUER` (https://TEAM.cloudflareaccess.com) and `ACCESS_AUD` (application audience tag), and secret `ADMIN_EMAILS` (comma-separated exact emails). Worker verifies RS256 signature, issuer, audience, expiry and the separate allowlist. With any configuration missing, the Worker refuses access.
4. Create a least-privilege, expiring fine-grained GitHub token, restricted to the two Pokkhi repositories and Contents read/write. Put it **only** in the Worker secret `GITHUB_TOKEN`. Never commit or paste the token in chat. A GitHub App with equivalent scoped permissions and short-lived tokens would be preferable for long-term operation.
5. Verify logged-out access fails, approved Google and PIN logins work, all other addresses are denied; test actual catalogue load and review. Do not publish a test species/photo to production. Confirm Worker CPU usage stays under the account's limits; no paid upgrade is necessary to configure the app, but large publication requests may require a different execution architecture if the free CPU quota is insufficient.
6. Publish a real approved edit only after completing the above. GitHub Pages deployment is asynchronous. The Worker uses fast-forward updates only; a partial two-repository publication is reported explicitly.

## Editor

Search 555 existing directory entries; add accepted species from the 990-species AviList v2026 regional catalogue. Existing stable IDs and crosswalk retained. Correct normalisation and small English spelling errors; reject unverified taxon changes or duplicates. No reference outside the regional catalogue. Local AVIF conversion uses the pinned Apache-2.0 jsquash encoder; supported input depends on browser decoding capabilities (JPEG, PNG, WebP etc.). Valid existing AVIF files within 8 MB / 55 megapixels are preserved byte-for-byte. Other images use quality 85 and a maximum long edge of 4800px. Photo attribution and permission confirmation required; the editor's review step displays actual normalised fields. Explicit confirmation then stages both commits. GitHub version history records changes. No password bypass.

## Tests

Tests use copies of published data, not remote writes. Prepare fixtures with `test/fetch-fixtures.sh`, then `node --test test/admin.test.mjs` (Node 22+, sharp). Browser smoke test: `node test/browser.cjs` (Playwright, Chromium, sharp; set CHROMIUM_PATH if needed). Browser test uses a nonpublishing local mock service. The encoder itself can be tested in Node by supplying the WASM instantiation callback.
