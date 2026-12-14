# Parish Management System

Development milestone for a Philippine diocesan pilot. Next.js serves the public portal and parish desk. Express owns permissions, service rules, and writes. PostgreSQL stores the parish and diocesan records. The included demo uses two synthetic parishes and three staff accounts.

## Start locally

Use Node.js 20.9 or newer and PostgreSQL. The Compose file provides a local PostgreSQL instance. You can also point `DATABASE_URL` at an empty PostgreSQL database you control.

```powershell
npm install
Copy-Item .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Paste the generated secret into `CONTACT_SECRET` in `.env`. Set `DEMO_PASSWORD` to a separate development password of at least 12 characters.

```powershell
docker compose up -d --wait
npm run db:migrate
npm run db:seed
npm run dev
```

Open [the portal](http://127.0.0.1:3000), [the public request form](http://127.0.0.1:3000/request), or [the staff desk](http://127.0.0.1:3000/desk). For separate processes, use `npm run dev:api` and `npm run dev:web`. `GET /api/health` checks the PostgreSQL connection.

The Compose credentials and `CONTACT_DELIVERY=development` are for a local demo. The public form displays the verification code in this mode. Use synthetic requests. For a real delivery integration, set `CONTACT_DELIVERY=webhook`, `CONTACT_WEBHOOK_URL`, and `CONTACT_WEBHOOK_TOKEN`. The API sends a server-side HTTPS request with `to`, `code`, and `expiresInMinutes` to the configured relay. The relay is responsible for delivery. Production mode requires HTTPS for both the portal and relay, and disables displayed codes. Review deployment controls and parish data policies before onboarding actual parishioners.

## Demo walkthrough

1. Submit a public request for Demo Central Parish. Verify the contact, save the request reference and private tracking key, and check the status using both values.
2. Sign in as `central@example.test` with your `DEMO_PASSWORD`. Open the request, start review, save the checklist, and confirm an available venue and time. The date entered by the guest is a preference. Verify the updated public status.
3. Create a separate desk request and refer it to Demo Coastal Parish before confirming a booking or recording a collection. Sign in as `coastal@example.test` to see the new request and review intake details.
4. Sign in as `diocese@example.test` to see parish totals. Use a parish admin account to grant that reviewer time-limited access to an individual case. Verify the case appears and disappears on revocation.
5. Open **Collections**, record a cash or verified external transfer entry, and review the day’s totals. An administrator can void an entry with a reason. In **Settings**, publish a service version or set the parish’s register authority and transition date.

For a populated demo with clerk accounts, realistic cases, collections, and diocesan grants, run `npm run db:demo`. See [DEMO.md](DEMO.md). `npm run db:seed` preserves existing demo accounts and their passwords. `npm test` runs the domain tests. `npm run build` builds the portal after packages are installed.

## Milestone boundaries

The service catalog covers baptism, wedding, Confirmation, First Communion, certificate requests, Mass intentions, funerals, blessings, and pastoral visits. Parish administrators can revise intake fields and ordered review checklists. Each request keeps the service version used at intake. The core request states are shared across parishes for reporting. The booking and collection screens use Philippine time and PHP.

Working defaults for review are an email-based contact proof, seven-day read-only case grants scoped to one reviewer and request, venue-based booking conflicts, and referrals that preserve the original case and open a linked destination case before a booking or active collection. The grant and referral policies, role assignments, and scheduling exceptions should be reviewed with the pilot staff.

The full MVP still requires sacramental register entry and certificate issuance, historical record import, public checkout and gateway reconciliation, formal daily sign-off, and production onboarding. Certificate requests can already be managed in the request queue. Desk collections support cash and verified external payments. Parish register settings capture the chosen policy for use by the upcoming register workflow.
