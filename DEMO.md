# Demo data

`npm run db:demo` loads a working day in two synthetic parishes. It runs `db:seed` first, adds more staff accounts, publishes version 2 intake forms for five services, and loads 28 cases and 14 collection entries. Every person, address, and payment reference is fictional. Dates are relative to the day you load the data, so upcoming bookings stay in the future. Load the data again the next day to refresh it.

```powershell
npm run db:demo
```

A second run changes nothing. To restore the starting state after testing, run the reset command. It **deletes every request, collection, and access grant in the Demo Diocese**, including requests you created yourself.

```powershell
npm run db:demo -- --reset
```

## Staff accounts

All accounts use the `DEMO_PASSWORD` value in `.env`. Sign in at <http://127.0.0.1:3000/desk>.

| Email | Role | Use it to |
| --- | --- | --- |
| `central@example.test` | Parish administrator, Demo Central Parish | Confirm bookings, void collections, grant diocesan access, publish service versions |
| `central.clerk@example.test` | Clerk (Ana Dizon, Parish Secretary) | Run the daily queue and record collections. Admin-only actions are refused. |
| `coastal@example.test` | Parish administrator, Demo Coastal Parish | Receive the referred wedding, manage the boat blessing |
| `coastal.clerk@example.test` | Clerk (Ramon Bautista, Parish Secretary) | Coastal daily queue |
| `diocese@example.test` | Diocese observer | Parish totals plus one active case grant (the mixed-marriage wedding) |
| `chancery@example.test` | Diocese observer | Parish totals only. Its earlier grant was revoked. |
| `former.clerk@example.test` | Deactivated clerk | Sign-in is refused. Covers staff who have left the parish. |

## Scenarios

### Demo Central Parish (town parish, 20 cases)

| Scenario | Status | What to try |
| --- | --- | --- |
| Baptism submitted online today (Gabriel Miguel) | Received | Open review and work through the five-step baptism checklist |
| Baptism with PSA certificate and seminar done (Althea Faith) | In review, 2 of 5 steps | Finish the checklist, then book the Baptistry |
| Baptism missing a legible PSA copy (Lance Adrian) | Action needed | Read the reason and intake correction in the activity log, then reopen the review |
| Walk-in baptism this Sunday 10:30 AM | Confirmed | Try another booking that overlaps it in the Baptistry to see the conflict check |
| Baptism on the **old v1 form** (Sophia Isabelle) | Completed | Shows that a case keeps the form version used at intake |
| Wedding in about six weeks, Main church | Confirmed | ₱8,000 GCash transfer recorded today |
| Mixed-marriage wedding | In review, 3 of 6 steps | Granted to `diocese@example.test` for 7 days. Revoke the grant as admin. |
| Wedding where the bride lives in the coastal parish | Referred | Track it publicly. The status follows the coastal case. |
| Wedding three weeks ago | Completed | Has a revoked Chancery grant in its history |
| Baptismal certificate for a passport | Completed | No booking. Shows the certificate checklist. |
| Confirmation certificate for a marriage | Received | ₱100 fee recorded today |
| Duplicate certificate request | Canceled | Cancellation reason recorded |
| 40th-day Mass intention, Sunday 6:00 AM | Confirmed | ₱300 offering recorded |
| Thanksgiving Mass intention for the **same Sunday 6:00 AM Mass** | In review, checklist complete | Confirming it is refused because the venue overlaps. See the first finding below. |
| Funeral Mass **yesterday** that is still open | Confirmed | Mark completed. This is the end-of-day close-out step. |
| Funeral Mass in two days | Confirmed | Release the booking for rescheduling |
| House blessing in three days | Confirmed | Uses the free-text venue for an address |
| Anointing of the sick yesterday | Completed | Staff-entered pastoral visit with no email |
| Walk-in Confirmation candidate | Received | Edit the intake details |
| First Communion candidate | In review, 1 of 2 steps | |

**Central collections today:** cash ₱2,200 and verified transfers ₱8,000. These include a ₱3,000 cash entry that was voided as an encoding error and re-entered as ₱300. Yesterday's totals are also loaded, so change the date on the Collections screen.

### Demo Coastal Parish (fishing-town parish, 8 cases)

| Scenario | Status |
| --- | --- |
| Wedding referred in from Central | In review, intake answers carried over |
| Blessing of about 40 fishing boats before the fiesta, at the port in five days | Confirmed |
| Baptism submitted online | Received |
| Funeral at a barangay chapel six days ago | Completed. Its diocesan grant has already expired. |
| Sunday Mass intention for fishermen's safety | Completed |
| Baptismal certificate for employment abroad, record not found | Action needed |
| Wedding in about four weeks | Confirmed. Maya transfer ₱2,500 recorded today. |
| Monthly Communion to the sick | Received |

## Public tracking

Use these at <http://127.0.0.1:3000/track>. The references and keys are deterministic, so they stay the same after a reset.

| Case | Reference | Private tracking key |
| --- | --- | --- |
| Central baptism, received | `PR-A9A50DBCA57949EF` | `9AHevQ7l6CX32MmIRL5GFaBs7Un0ZpR3IUN_D5eoA6k` |
| Central baptism, action needed | `PR-17B5445088D325C5` | `1pUPt8mEJ0J86dYZ8USo4qsqkdNA5cxje7lQSPsk1KQ` |
| Central wedding, confirmed (shows date and venue) | `PR-F26B0E7090B2314E` | `wNf86eT8sfoF969GlUoFH5zEZ6LNjErF2TbYI83Z7Yg` |
| Central wedding referred to Coastal (shows Coastal's status) | `PR-65193DF483694E24` | `6CKqXAChNSxYPwc848--LTAJ4iOKdogYtCXyy2Ux5Tg` |
| Central certificate, completed | `PR-2D32CBE259E7025D` | `fV10T9aN0lD3z_GkRh-43o96YmFVimXSuRlzcm0oAPo` |
| Coastal certificate, action needed | `PR-CCC2CF449D182420` | `HclEK_dc6rX7J2V7SzvsKl_itFFZix2yJmcEfjozqVI` |

`npm run db:demo` prints the full list of 17 public cases when it loads.

## Findings from the scenarios

1. **Mass intentions conflict with each other.** Booking conflicts are checked by venue and time. A second intention for the same Sunday Mass is refused, even though a parish normally reads many intentions at one Mass. Intentions probably need a "Mass slot" model rather than an exclusive venue booking.
2. **Group baptisms have the same problem.** Several baptisms in one Sunday ceremony would conflict in the Baptistry.
3. **Collections have no free-text note.** The walk-in donation and the funeral donation can't record purpose or donor, which parish bookkeeping usually expects.
