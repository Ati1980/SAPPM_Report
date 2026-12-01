/**
 * Security Rules Verification Spec (Dirty Dozen Test Matrix)
 * Matches security_spec.md invariants against firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  guard: string;
}

export const DIRTY_DOZEN_SECURITY_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated dataset upload',
    collectionPath: '/sapDatasets/latest',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'isAdmin() requires request.auth != null',
  },
  {
    id: 2,
    name: 'Non-admin signed-in upload',
    collectionPath: '/sapDatasets/latest',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'isAdmin() requires primary admin email or /admins/{uid}',
  },
  {
    id: 3,
    name: 'Unverified email spoof',
    collectionPath: '/sapDatasets/latest',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    guard: 'isVerifiedUser() requires request.auth.token.email_verified == true',
  },
  {
    id: 4,
    name: 'UID spoofing on dataset upload',
    collectionPath: '/sapDatasets/latest',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'isValidDataset() enforces uploadedByUid == request.auth.uid',
  },
  {
    id: 5,
    name: 'Shadow / ghost field injection',
    collectionPath: '/sapDatasets/latest',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    guard: 'keys().hasOnly(...) and affectedKeys().hasOnly(...) reject unknown fields',
  },
  {
    id: 6,
    name: 'Document ID poisoning',
    collectionPath: '/sapDatasets/bad$id',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'isValidId() enforces ^[a-zA-Z0-9_\\-]+$ and <= 128 chars',
  },
  {
    id: 7,
    name: 'Client timestamp forgery',
    collectionPath: '/sapDatasets/latest',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'updatedAt == request.time',
  },
  {
    id: 8,
    name: 'Oversized chunk array (> 250 items)',
    collectionPath: '/sapDatasets/latest/chunks/c_0',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'records.size() >= 1 && records.size() <= 250',
  },
  {
    id: 9,
    name: 'Malformed chunk array element',
    collectionPath: '/sapDatasets/latest/chunks/c_0',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'records[0] is map',
  },
  {
    id: 10,
    name: 'Orphan chunk write with mismatched uploadVersion',
    collectionPath: '/sapDatasets/latest/chunks/c_0',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'getAfter(/sapDatasets/latest).data.uploadVersion == incoming().uploadVersion',
  },
  {
    id: 11,
    name: 'Self-assigned admin escalation',
    collectionPath: '/admins/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'isPrimaryAdmin() restricts /admins writes to verified primary admin',
  },
  {
    id: 12,
    name: 'Unauthorized admin registry enumeration',
    collectionPath: '/admins',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    guard: 'allow list: if isAdmin() && existing().uid is string',
  },
];
