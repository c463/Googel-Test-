# ALPENFLUG Security Spec & Data Invariants

## 1. Data Invariants
- Every document write requires `request.auth != null` and `request.auth.token.email_verified == true`.
- Document IDs must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` chars.
- `users/{userId}` contains NO email/PII; PII (`email`) is strictly isolated in `users/{userId}/private/info`.
- `flightLogs/{logId}` strictly requires `ownerId == request.auth.uid` on read, list, create, and delete. Entries are immutable (no updates).
- `leaderboard/{entryId}` stores only public flight telemetry (`callsign`, `aircraft`, `score`, `landingGrade`). Only `ownerId == request.auth.uid` may create/delete their own entry. Scores are bounded (`0 <= score <= 100000`).
- All timestamps (`createdAt`, `updatedAt`) must equal `request.time`.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/u1`
2. Unverified email write to `/flightLogs/log1`
3. Spoofed `ownerId` in `/flightLogs/log1` (`ownerId: "victim"` while auth is `"attacker"`)
4. Shadow field injection `{ ...validFlightLog, isAdmin: true }`
5. Client-forged timestamp `{ ...validFlightLog, createdAt: "2020-01-01" }`
6. Reading another user's `/users/victim/private/info`
7. Blanket `list` query on `/flightLogs` without `where('ownerId', '==', uid)`
8. Malicious 200-char document ID `/flightLogs/<aaa...>`
9. Invalid `aircraft` enum `{ aircraft: "spaceship" }`
10. Score poisoning `{ score: 999999999 }`
11. Mutating immutable `createdAt` or `uid` on `/users/u1` update
12. Deleting another pilot's `/leaderboard/entry1`
