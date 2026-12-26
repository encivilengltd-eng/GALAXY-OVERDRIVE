# Galaxy Overdrive — Pilot Wall Security Spec

## 1. Data Invariants
1. **Identity Binding**: Every `pilot_scores/{userId}` document must have `ownerId == userId == request.auth.uid`. Every `wall_posts/{postId}` document must have `authorId == request.auth.uid`. Every `users/{userId}/private/profile` document must have `ownerId == userId == request.auth.uid`.
2. **Verified Accounts for Writes**: All `create`, `update`, and `delete` operations require `request.auth != null && request.auth.token.email_verified == true`.
3. **Immutable Ownership & Creation Time**: `ownerId`, `authorId`, `visibility`, and `createdAt` can never change on update.
4. **Server Timestamp Enforcement**: `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
5. **Strict Key & Size Bounds**: Every string has min/max `.size()` guards; every numeric stat is clamped to realistic bounds; no extra "ghost" fields are accepted (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update).
6. **PII Isolation**: Public documents (`pilot_scores`, `wall_posts`) never store email addresses, phone numbers, or tokens. Private cloud saves live under `users/{userId}/private/profile` and are strictly owner-only (`allow list: if false`).
7. **Scoped Queries**: `allow list` on `pilot_scores` and `wall_posts` strictly checks `resource.data.visibility == 'public'`, requiring clients to formulate explicit `where('visibility', '==', 'public')` queries with `limit(...)`.

## 2. The "Dirty Dozen" Attack Payloads
1. **Identity Spoofing on Leaderboard**: User A writes `pilot_scores/userA` with `{ ownerId: "userB", ... }` -> DENIED.
2. **Cross-User Score Overwrite**: User A updates `pilot_scores/userB` -> DENIED.
3. **Ghost Field Injection (Shadow Update)**: User A creates or updates `wall_posts/{id}` with extra field `{ isVerified: true }` -> DENIED.
4. **Unverified Email Write**: Authenticated user with `email_verified: false` posts to `wall_posts` -> DENIED.
5. **Poisoned Document ID**: User creates `pilot_scores/` with a 200-char ID or invalid characters (`../../admin`) -> DENIED.
6. **Message Exhaustion (Oversized String)**: User submits a 500-char `message` in `wall_posts` -> DENIED.
7. **Invalid Ship Class**: User writes `{ shipId: "death_star" }` -> DENIED.
8. **Score Overflow / Negative Stat**: User writes `{ score: 999999999999 }` or `{ wave: -5 }` -> DENIED.
9. **Spoofed Client Timestamp**: User writes `{ createdAt: Timestamp(2099-01-01) }` instead of `serverTimestamp()` -> DENIED.
10. **Immutable Field Tampering**: Author updates a `wall_posts/{id}` document attempting to mutate `authorId` or `createdAt` -> DENIED.
11. **Private Profile Snooping**: User A reads `users/userB/private/profile` or lists `users/userB/private` -> DENIED.
12. **Upgrade Level Tampering**: User writes `upgrades: { weapon: 99, ... }` in `users/userA/private/profile` -> DENIED.
