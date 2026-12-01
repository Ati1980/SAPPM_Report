# Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default-Deny Baseline**: Every path not explicitly matched is denied (`allow read, write: if false`).
2. **Non-PII Operational Isolation**: Publicly readable `/sapDatasets/{datasetId}`, `/sapDatasets/{datasetId}/chunks/{chunkId}`, and `/sapConfig/{configId}` documents contain zero PII (no emails, phone numbers, or addresses).
3. **Admin-Only Mutations**: Only authenticated, email-verified Admin users (`kku.tum@gmail.com` or UIDs listed in `/admins/{uid}`) may create, update, or delete datasets, chunks, code mappings, or admin grants.
4. **Master Gate Integrity**: Every chunk in `/sapDatasets/{datasetId}/chunks/{chunkId}` must reference an existing parent `/sapDatasets/{datasetId}` whose `uploadVersion` matches the chunk's `uploadVersion` (or is being created in the same batch via `getAfter`).
5. **Bounded Volumetric Guards**: Strings have explicit `.size()` bounds, IDs match `^[a-zA-Z0-9_\-]+$`, `records` arrays on chunks are strictly bounded to `1..250` items (`records[0] is map`), and `updatedAt` / `createdAt` must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads
1. **Unauthenticated Dataset Upload**: Anonymous client sends `setDoc(/sapDatasets/latest, ...)` -> `PERMISSION_DENIED`.
2. **Non-Admin Signed-In Upload**: Regular signed-in Google user (not `kku.tum@gmail.com` and not in `/admins`) attempts `setDoc(/sapDatasets/latest, ...)` -> `PERMISSION_DENIED`.
3. **Unverified Email Spoof**: Signed-in user with `email_verified: false` attempts write -> `PERMISSION_DENIED`.
4. **UID Spoofing on Dataset**: Admin sets `uploadedByUid` to someone else's UID -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: Write payload includes extra field `isVerified: true` -> rejected by `keys().hasOnly(...)` -> `PERMISSION_DENIED`.
6. **ID Poisoning**: Document ID contains `/` or >128 chars or special characters -> rejected by `isValidId()` -> `PERMISSION_DENIED`.
7. **Timestamp Forgery**: Client passes past/future `Date` instead of `serverTimestamp()` (`request.time`) -> `PERMISSION_DENIED`.
8. **Oversized Chunk Array (DoW / >250 items)**: Chunk payload has `records.size() == 300` -> `PERMISSION_DENIED`.
9. **Malformed Array Element**: Chunk `records` is `["invalid"]` instead of `[map]` -> `PERMISSION_DENIED`.
10. **Orphan Chunk Write**: Chunk written for non-existent `/sapDatasets/fake` or mismatched `uploadVersion` -> rejected by Master Gate `getAfter()`/`get()` -> `PERMISSION_DENIED`.
11. **Self-Assigned Admin Escalation**: Non-admin user writes `/admins/$(request.auth.uid)` -> `PERMISSION_DENIED`.
12. **PII / Admin Enumeration**: Unauthenticated or non-admin user tries `list` on `/admins` -> `PERMISSION_DENIED`.
