# Production configuration

## Frontend build and start

Set these process variables in the deployment environment. Replace the example host with the intended HTTPS API host.

```dotenv
APP_DEPLOYMENT=production
NEXT_PUBLIC_API_ORIGIN=https://api.example.org
```

Run `npm ci`, `npm run build`, and `npm run start` from `frontend/` with the deployment variables supplied by the host. Next.js embeds the public API origin in client assets at build time. Rebuild for a different origin. Use the origin only, without a path, trailing slash, credentials, query or fragment. Production mode rejects HTTP and loopback origins. Leave `APP_DEPLOYMENT` unset for local development, TASK-009, and the Windows TEST package. Their existing loopback configuration remains supported. Build deployable artifacts separately from the Windows TEST package.

## API and browser security

Run the frontend and API over HTTPS on the same site, for example `https://learn.example.org` and `https://api.example.org`. Keep the Java origin behind controlled ingress or terminate TLS in Java. If TLS terminates at a proxy, block direct external access to Java, replace incoming forwarding headers at ingress, and configure Spring Boot to recognize the proxy's HTTPS scheme. Verify the backend sees secure requests before exposing authentication. Do not use `local-http` to compensate for incorrect forwarding.

| Backend setting | Production value |
| --- | --- |
| `APP_SECURITY_BROWSER_ALLOWEDORIGINS` | Exact frontend origin(s), with the canonical frontend first. No wildcard or paths. |
| `APP_SECURITY_BROWSER_LOCALHTTP` | `false`. |
| `APP_SECURITY_JWT_PRIVATEKEY`, `APP_SECURITY_JWT_PUBLICKEY` | `file:` resources for the matching signing key pair, mounted with restricted permissions. The private key stays on the backend. |
| `APP_SECURITY_JWT_ISSUER`, `APP_SECURITY_JWT_AUDIENCE` | Deployment-specific values shared by token issuing and verification. Plan key and token rotation before exposing the service. |
| `APP_SECURITY_PASSWORDRESET_HMACSECRET` | A separate protected backend secret. |
| `DATABASE_URL`, `DATABASE_USERNAME`, `DATABASE_PASSWORD` | Approved database, hostname-verified TLS with the trusted CA, credentials from protected configuration. Do not put credentials in the URL. |
| `SPRING_FLYWAY_ENABLED`, `SPRING_JPA_HIBERNATE_DDLAUTO`, `SPRING_SQL_INIT_MODE` | `false`, `none`, and `never` when starting against the separately validated V17 schema. |
| `APP_BANKQR_STORAGEORIGIN`, `APP_BANKQR_BUCKET`, `APP_BANKQR_SERVICEKEY` | Approved Supabase Storage HTTPS origin, the private bank evidence bucket, and a protected backend-only service credential. The private `course-covers` bucket has a separate object namespace. |
| `APP_ASSIGNMENTDOCUMENTS_STORAGEORIGIN`, `APP_ASSIGNMENTDOCUMENTS_SERVICEKEY` | Optional backend-only overrides for assignment Storage. The dedicated `assignment-documents` bucket must remain private. |
| `APP_GOOGLE_CALENDAR_REDIRECT_URI` | When approved, register exactly `https://api.example.org/api/v1/integrations/google-calendar/callback`. The browser return uses the first allowed frontend origin and `/account`. Set the OAuth credentials and encryption key only on the backend. |
| `APP_GOOGLE_CALENDAR_ENABLED`, `APP_GOOGLE_CALENDAR_SYNC_ENABLED`, `APP_GOOGLE_CALENDAR_INVITATIONS_ENABLED`, `APP_SESSION_REMINDERS_ENABLED`, `APP_CONTACT_ENABLED` | Keep off during deployment rehearsal unless separately approved. Use controlled test SMTP if testing registration and password email; these flows use short codes on the platform and do not consume a configured callback. |

The refresh cookie is host-only, `HttpOnly`, `Secure` in HTTPS mode, `SameSite=Lax`, and scoped to `/api/v1/auth`. Use the existing scoped CSRF bootstrap endpoints and send the returned `X-XSRF-TOKEN` on cookie-backed auth, Admin and Calendar writes. The app sends Bearer credentials to protected business APIs. Keep the origin, cookie, CSRF, role and resource checks enabled at ingress and in the API. Preserve cache controls for auth, payment, protected documents and Meet access.

## Before release

Verify exact-origin CORS and preflight, HTTPS redirect and certificate behavior, login and refresh in a real browser, cookie flags, rejection of cookie writes missing CSRF, OAuth callback and same-site return when enabled, and private bucket reads with the right ownership and enrollment. Rehearse backup and rollback with a separately approved database and an isolated environment. Stage no credentials, key files, databases or storage exports. This document prepares configuration only. It does not provision hosting, change Sydney, or deploy.
