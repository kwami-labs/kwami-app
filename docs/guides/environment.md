# Environment

`.env` is in git, encrypted with git-crypt. The committed blob is ciphertext; the working tree stays plaintext after unlock. On a new machine, install git-crypt and run this once:

```bash
git-crypt unlock ~/.config/git-crypt/kwami.io/kwami-app.key
```

The key file is not in the repo. Without it, copy [`.env.sample`](../../.env.sample) to `.env` and fill it in. Vite only exposes variables prefixed with `VITE_` to the browser bundle. Treat them as public. Plaintext `.env.*` overrides stay gitignored. [`.env.test`](../../.env.test) is the tracked e2e file and stays plaintext.

## Required

| Variable | Example | Used by |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:8080` | [`apiClient.ts`](../../src/lib/apiClient.ts) — token, catalogues, memory, credits, channels, apps |
| `VITE_LIVEKIT_URL` | `wss://xxx.livekit.cloud` | `useKwami` agent config |
| `VITE_SUPABASE_URL` | `https://xxx.supabase.co` | Auth + `user_kwamis` / `user_app_settings` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` | Supabase JS client |

`VITE_API_URL` trailing slashes are stripped. If unset, the client falls back to `http://localhost:8080`. Deployed builds bake it in `cd.yml`: `https://api.kwami.io` for `main`, `https://kwami-lk-api-dev.nexow.workers.dev` for `dev`.

Missing Supabase values fail boot (`isEnvValid` in [`src/lib/env.ts`](../../src/lib/env.ts)). Room JWTs are `POST {VITE_API_URL}/token` — there is no separate token-endpoint env var.

## Optional

| Variable | Example | Used by |
| --- | --- | --- |
| `VITE_AUTH_PROVIDERS` | `google` or `google,github,phantom` | OAuth / wallet buttons. Only list providers enabled in the Supabase dashboard. Email + password is always on and needs no entry |
| `VITE_WALLET_CARD_FUNDING` | `true` | Wallet panel card-funding UI (off unless exactly `true`) |

## Test mode

Playwright and Vitest do **not** read your personal `.env`.

- Vitest injects values in [`vitest.config.ts`](../../vitest.config.ts)
- Playwright starts Vite with `--mode test`, which loads [`.env.test`](../../.env.test)

That keeps CI and local e2e off real projects.

## Common mistakes

| Symptom | Cause |
| --- | --- |
| Welcome screen never ends | Supabase URL/key wrong; `getSession()` rejects and `loading` used to stick — now it clears with an error |
| Connect fails immediately | `VITE_LIVEKIT_URL` empty, `POST /token` down, or CORS |
| “Insufficient credits” toast | Token endpoint returned 402 |
| Memory panel empty, other panels work | Backend `/memory/*` down or Zep unconfigured (503). The store now surfaces that as an error, not an empty graph |
| Auth works, companions vanish on refresh | `user_kwamis` RLS or table missing; the store falls back to an in-memory workspace |

## Secrets

Never put provider API keys, Zep keys, or Stripe secrets in this repo’s `.env`. The backend holds those. See [Backend integration](../architecture/backend-integration.md).
