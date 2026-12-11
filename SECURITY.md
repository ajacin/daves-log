# Security runbook

This app was built as a single-household Appwrite application. The December
2026 hardening pass closes the known exploitation paths, but it does not turn
it into a multi-tenant product. Read this before exposing the site.

## Do this first: block new signups in Appwrite

Removing the registration page stops the UI path, but anyone can call the
Appwrite REST API directly with the public project ID. The authoritative switch
is the project **Users limit** policy:

1. Open the Appwrite console → your project → **Auth → Security**.
2. Set **Users limit** to the current number of users.
3. Delete any account you do not recognize.

Or run the script (requires a server API key with user/policy access):

```bash
APPWRITE_ENDPOINT=https://cloud.appwrite.io/v1 \
APPWRITE_PROJECT_ID=... \
APPWRITE_API_KEY=... \
CONFIRM_DISABLE_SIGNUP=yes \
node scripts/disable-signup.mjs
```

Existing users can still sign in. Server-side user creation with an API key
still works. Appwrite has no separate "sign-up only" toggle because enabling an
auth method enables both sign-up and sign-in.

Reference: <https://appwrite.io/docs/products/auth/users#user-limit>

## What the hardening pass changed

### AI task extraction

- The Netlify function no longer accepts a `userId` in the request body.
- The caller must send a short-lived Appwrite JWT (`X-Appwrite-JWT`); the
  function verifies it against `GET /account` and derives the user from the
  response.
- Access is restricted to accounts carrying one of `AI_ALLOWED_LABELS`
  (default `admin`). Set `AI_ALLOWED_LABELS=*` to allow any authenticated
  account.
- Per-user quotas: `AI_DAILY_LIMIT` (default 20) is stored in Netlify Blobs;
  `AI_MINUTE_LIMIT` (default 6) is a per-instance burst limit. A durable
  quota-read/write error fails closed.
- `AI_ENABLED=false` is an immediate kill switch.
- Prompt and body limits are enforced, `max_tokens` is capped, and upstream
  error details are no longer returned to the client.

If the DeepSeek key was ever exposed while the old endpoint was public, rotate
it in the DeepSeek dashboard.

### Workspace sharing

- Sharing still requires the caller's JWT and workspace ownership.
- The target account must have `emailVerification === true` and must be active.
  This closes the attack where someone registers a victim's email address
  before the victim does.
- Teams now use server-generated random IDs instead of predictable workspace
  IDs. Existing teams are rotated if the owner does not actually control them.
- Every share prunes team members who are not the owner or an explicitly shared
  user, evicting a squatter.
- The workspace owner cannot be removed from the sharing list.

Recipients must verify their email before they can be shared with. Configure
email delivery and the verification URL in Appwrite.

Any new share or unshare prunes the team automatically. If a workspace was
shared before this patch and you have not touched its sharing since, invoke
the one-shot `audit` action with an owner session JWT:

```bash
curl -X POST https://<site>/.netlify/functions/workspace-admin \
  -H 'content-type: application/json' \
  -H "x-appwrite-jwt: $JWT" \
  -d '{"action":"audit"}'
```

It prunes every team member who is not the workspace owner or an explicitly
shared user.

### Workspace deletion

- `Personal` and `Work` cannot be deleted. Their `Delete` action is hidden, the
  workspace store and the `workspace-admin` function both reject the call, and
  their Appwrite row permissions omit `delete(...)` for the owner (RLS).
- Every other workspace requires typing its exact name — same case, same
  spaces — before deletion. The client gates the button and `workspace-admin`
  re-checks `confirmName` against the stored name.
- Appwrite does not separate "update row" from "update row permissions", so an
  owner with `update` access could re-grant `delete` through the raw API. RLS is
  defense in depth; the server-side ownership and protection checks are the
  authoritative boundary.

### Hosting and browser

- `public/_headers` adds CSP, HSTS, frame denial, MIME sniffing protection,
  a no-referrer policy, and `X-Robots-Tag: noindex`.
- The service worker no longer imports Workbox from a CDN; it uses only the
  Cache API and `fetch`.
- `public/robots.txt` disallows all crawlers.
- The offline shopping cache is scoped to the signed-in user and is deleted on
  logout.
- Highlight overlays escape user text before using
  `dangerouslySetInnerHTML`.

### Known limitation: tenant isolation

Household and Shopping tasks still grant `read`/`update`/`delete` to Appwrite's
`users` role, which is every authenticated account in the project. With signups
disabled and unknown accounts removed, that is the intended single-household
model. It is **not** safe to sell as a multi-tenant SaaS without a workspace/
tenant boundary in the data model and permissions.

## Environment checklist

- `APPWRITE_API_KEY` and `DEEPSEEK_API_KEY` exist only in Netlify's function
  environment. Never put them in `REACT_APP_*`.
- `ALLOWED_ORIGINS` only needs entries if the site is served from an origin
  other than Netlify's `URL`/`DEPLOY_PRIME_URL`.
- If you use a custom Appwrite endpoint, add its origin to `connect-src` in
  `public/_headers`.
- `@netlify/blobs` is installed for the durable AI quota. On Netlify it works
  automatically.
