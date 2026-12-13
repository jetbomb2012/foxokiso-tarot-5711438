# Foxokiso Google Auth pilot (Cloudflare Worker)

This is a staged pilot implementation for `28825252.top`. It is intentionally isolated on branch `pilot/google-auth-gate`; it does not alter `28825252.vip` or the live site.

## Architecture

- Static reader pages remain on the existing site.
- Cloudflare Worker handles `/api/auth/*` and `/api/chapters/*`.
- Google Identity Services returns an ID token; the Worker validates its audience, issuer, expiry, and verified email with Google's tokeninfo endpoint.
- The Worker issues an HttpOnly, Secure, SameSite=Lax session cookie signed with `SESSION_SECRET`.
- Chapter bodies are served only from the private Cloudflare KV binding `BOOK_CONTENT` after session validation.
- Optional `ALLOWED_EMAILS` can restrict the pilot to an explicit comma-separated allowlist.

## Critical existing-data limitation

The current repository is public and currently contains the Markdown chapters. Those existing files and their public Git history are already readable without signing in. A Worker cannot retroactively make public GitHub files private. Before claiming confidentiality, the chapter files must be migrated into KV and removed from the public website/repository; public Git history must also be addressed (for example, by migrating to a clean repository and retiring the old public source). Do not describe the pilot as secure until direct raw-file and GitHub-history access has been checked.

## Cloudflare setup (no paid plan assumed)

1. Create a KV namespace named `foxokiso-book-content`; copy its namespace ID into `wrangler.toml`.
2. Set the Google OAuth Web Client ID in `wrangler.toml` and add `https://28825252.top` to the OAuth client's authorized JavaScript origins.
3. Add Worker secret `SESSION_SECRET` using a long random value (do not commit it).
4. Optionally set `ALLOWED_EMAILS` as a Worker variable to restrict pilot sign-in.
5. Bind the Worker to route `28825252.top/api/*`. Do not change DNS or the main `.vip` site.
6. Upload the 24 root-level C/G chapter files to KV using Wrangler, with each filename as the KV key. Example:
   `npx wrangler kv key put --binding BOOK_CONTENT --remote C_chapter_01_prologue.md --path ./C_chapter_01_prologue.md`
7. Test unauthenticated chapter requests (must return 401), authenticated requests (must return Markdown), invalid filenames (404), and logout (subsequent requests return 401).

## Google OAuth notes

- Use a Google OAuth 2.0 Web application client.
- Authorized JavaScript origin: `https://28825252.top`.
- This Worker flow does not require a client secret in browser code. Never commit a Google client secret or `SESSION_SECRET`.
- For production-grade high-volume authentication, replace tokeninfo calls with local JWT signature verification against Google's published keys and add rate limiting.

## Status

This branch contains the Worker foundation only. It is not deployed, has no KV namespace ID or secrets configured, and the existing reader pages have not yet been switched to the protected API. Do not merge or route traffic to it until the content migration and end-to-end tests are complete.
