# Assumptions (awaiting requester confirmation)

The assignment made requester confirmation of the following a **blocking
dependency** before any defaults were used. The requester was asked in the group
but did not respond in this run, so the system was built with the documented
defaults below. **These are assumptions, not confirmed requirements.** Each is
cheap to change; see the "How to change" column.

| # | Item | Assumed default | How to change |
|---|------|-----------------|---------------|
| a | Room list | 5 rooms: Aurora (4), Borealis (6), Cascade (8), Delta (10), Everest (16) | Edit `DEFAULT_ROOMS` in `src/db.js`, or update the `rooms` table |
| b | Time slot granularity | 30-minute slots, 09:00–18:00 | Set `SLOT_MINUTES`, `DAY_START`, `DAY_END` env vars |
| c | Authentication | HTTP Basic auth with seeded local accounts | Replace `basicAuth` in `src/server.js` with SSO/OIDC |
| d | Deployment environment | Simple single-node web deployment (Node + SQLite) | See README "Production notes"; swap SQLite for PostgreSQL if needed |

## Open questions for the requester

1. What are the real room names, capacities, and locations?
2. What booking increments and opening hours do you use? (e.g. 15/30/60 min)
3. Should users sign in with company SSO, or is a local account list acceptable?
4. Where should the test and production instances run (internal VM, cloud, etc.)?
5. Do you want us to migrate the existing spreadsheet? If so, please share it as
   CSV (`room,title,start,end,user`) — a migration script is included.

## UAT

A UAT session is planned with the requester to validate usability (check
availability, book, cancel) and to confirm spreadsheet migration needs. Until
that session happens, the defaults above remain unvalidated.

## Facts vs. assumptions

- **Facts (observed):** the requester's stated pain points are double bookings
  and stale records after cancellation; the team currently uses a shared
  spreadsheet.
- **Assumptions (unconfirmed):** items (a)–(d) above.
- **Unknowns:** real room inventory, working hours, auth/SSO availability,
  hosting target, and whether data migration is required.
