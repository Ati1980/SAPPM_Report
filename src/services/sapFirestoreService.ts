import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { MORecord, PersistedUploadPayload } from '../types/sap';
import { db, handleFirestoreError, OperationType } from '../firebase';

const DATASET_COLLECTION = 'sapDatasets';
const DATASET_DOC_ID = 'latest';
const CHUNKS_SUBCOLLECTION = 'chunks';
const CONFIG_COLLECTION = 'sapConfig';
const CODE_MAPPING_DOC_ID = 'codeMapping';
const CHUNK_SIZE = 250;
const MAX_CHUNKS_PER_BATCH = 40; // ~40 * 60KB = ~2.4MB per batch, safely under Firestore 10MB batch cap

interface DatasetMetaDoc {
  datasetId: string;
  fileName: string;
  currentSheetName: string;
  uploadedAt: string;
  uploadVersion: string;
  totalRecords: number;
  chunkCount: number;
  matchedColumns: Record<string, string>;
  uploadedByUid: string;
}

interface DatasetChunkDoc {
  datasetId: string;
  uploadVersion: string;
  chunkIndex: number;
  records: MORecord[];
  uploadedByUid: string;
}

function sanitizeRecordsForFirestore(records: MORecord[]): MORecord[] {
  return records.slice(0, 200000).map((r) => ({
    functionalLoc: String(r.functionalLoc ?? '').slice(0, 120),
    plannerGroup: String(r.plannerGroup ?? '').slice(0, 40),
    code: String(r.code ?? '').slice(0, 40),
    systemStatus: String(r.systemStatus ?? '').slice(0, 120),
    equipment: String(r.equipment ?? '').slice(0, 80),
    assembly: String(r.assembly ?? '').slice(0, 80),
    maintenancePlan: String(r.maintenancePlan ?? '').slice(0, 80),
    isClosed: Boolean(r.isClosed),
    isMaintPlan: Boolean(r.isMaintPlan),
    noEq: Boolean(r.noEq),
    noBom: Boolean(r.noBom),
    order: String(r.order ?? '').slice(0, 60),
    orderType: String(r.orderType ?? '').slice(0, 40),
    description: String(r.description ?? '').slice(0, 300),
    createdOn: String(r.createdOn ?? '').slice(0, 40),
  }));
}

function sanitizeMatchedColumns(matched: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(matched || {}).slice(0, 20)) {
    const key = String(k).slice(0, 40);
    if (key) {
      clean[key] = String(v ?? '').slice(0, 80);
    }
  }
  return clean;
}

export async function uploadSapDatasetToFirestore(params: {
  uid: string;
  fileName: string;
  currentSheetName: string;
  uploadedAt: string;
  matchedColumns: Record<string, string>;
  rawRecords: MORecord[];
  onProgress?: (percent: number) => void;
}): Promise<void> {
  const { uid, fileName, currentSheetName, uploadedAt, matchedColumns, rawRecords, onProgress } = params;
  const sanitizedRecords = sanitizeRecordsForFirestore(rawRecords);
  if (sanitizedRecords.length === 0) {
    throw new Error('ไม่พบรายการข้อมูลสำหรับบันทึกลงฐานข้อมูล');
  }

  const uploadVersion = `v_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const chunks: MORecord[][] = [];
  for (let i = 0; i < sanitizedRecords.length; i += CHUNK_SIZE) {
    chunks.push(sanitizedRecords.slice(i, i + CHUNK_SIZE));
  }

  const parentPath = `${DATASET_COLLECTION}/${DATASET_DOC_ID}`;
  const chunksPath = `${parentPath}/${CHUNKS_SUBCOLLECTION}`;
  const parentRef = doc(db, DATASET_COLLECTION, DATASET_DOC_ID);

  const safeFileName = (fileName || 'SAP_PM_Upload.xlsx').trim().slice(0, 160) || 'SAP_PM_Upload.xlsx';
  const safeSheetName = (currentSheetName || 'Sheet1').trim().slice(0, 100) || 'Sheet1';
  const safeUploadedAt = (uploadedAt || new Date().toISOString()).trim().slice(0, 64);
  const cleanMatched = sanitizeMatchedColumns(matchedColumns);

  // Batch 1 includes parent metadata doc + first batch of chunks so existsAfter/getAfter Master Gate passes atomically
  let batchIndex = 0;
  for (let start = 0; start < chunks.length; start += MAX_CHUNKS_PER_BATCH) {
    const slice = chunks.slice(start, start + MAX_CHUNKS_PER_BATCH);
    const batch = writeBatch(db);

    if (batchIndex === 0) {
      batch.set(parentRef, {
        datasetId: DATASET_DOC_ID,
        fileName: safeFileName,
        currentSheetName: safeSheetName,
        uploadedAt: safeUploadedAt,
        uploadVersion,
        totalRecords: sanitizedRecords.length,
        chunkCount: chunks.length,
        matchedColumns: cleanMatched,
        uploadedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    }

    slice.forEach((chunkRecords, offset) => {
      const idx = start + offset;
      const chunkId = `${uploadVersion}_c${idx}`;
      const chunkRef = doc(db, DATASET_COLLECTION, DATASET_DOC_ID, CHUNKS_SUBCOLLECTION, chunkId);
      batch.set(chunkRef, {
        datasetId: DATASET_DOC_ID,
        uploadVersion,
        chunkIndex: idx,
        records: chunkRecords,
        uploadedByUid: uid,
        createdAt: serverTimestamp(),
      });
    });

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, batchIndex === 0 ? parentPath : chunksPath);
    }

    batchIndex++;
    onProgress?.(Math.min(100, Math.round(((start + slice.length) / chunks.length) * 100)));
  }

  // Best-effort background cleanup of stale chunks from previous uploads
  try {
    const existingChunksSnap = await getDocs(
      query(collection(db, DATASET_COLLECTION, DATASET_DOC_ID, CHUNKS_SUBCOLLECTION), where('datasetId', '==', DATASET_DOC_ID))
    );
    const staleDocs = existingChunksSnap.docs.filter((d) => d.data().uploadVersion !== uploadVersion);
    for (let i = 0; i < staleDocs.length; i += 200) {
      const delBatch = writeBatch(db);
      staleDocs.slice(i, i + 200).forEach((d) => delBatch.delete(d.ref));
      await delBatch.commit();
    }
  } catch {
    // Non-fatal: active uploadVersion query isolates new data cleanly
  }
}

export async function clearSapDatasetInFirestore(): Promise<void> {
  const parentPath = `${DATASET_COLLECTION}/${DATASET_DOC_ID}`;
  const chunksPath = `${parentPath}/${CHUNKS_SUBCOLLECTION}`;
  try {
    const snap = await getDocs(
      query(collection(db, DATASET_COLLECTION, DATASET_DOC_ID, CHUNKS_SUBCOLLECTION), where('datasetId', '==', DATASET_DOC_ID))
    );
    for (let i = 0; i < snap.docs.length; i += 200) {
      const batch = writeBatch(db);
      snap.docs.slice(i, i + 200).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, chunksPath);
  }

  try {
    await deleteDoc(doc(db, DATASET_COLLECTION, DATASET_DOC_ID));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, parentPath);
  }
}

export function subscribeToLatestSapDataset(callbacks: {
  onDataset: (payload: PersistedUploadPayload | null) => void;
  onSyncing?: (syncing: boolean) => void;
  onError?: (err: Error) => void;
}): Unsubscribe {
  const parentPath = `${DATASET_COLLECTION}/${DATASET_DOC_ID}`;
  let unsubChunks: Unsubscribe | null = null;
  let activeVersion = '';

  const unsubMeta = onSnapshot(
    doc(db, DATASET_COLLECTION, DATASET_DOC_ID),
    (metaSnap) => {
      if (!metaSnap.exists()) {
        if (unsubChunks) {
          unsubChunks();
          unsubChunks = null;
        }
        activeVersion = '';
        callbacks.onSyncing?.(false);
        callbacks.onDataset(null);
        return;
      }

      const meta = metaSnap.data() as DatasetMetaDoc;
      if (!meta.uploadVersion || meta.uploadVersion === activeVersion) {
        return;
      }

      activeVersion = meta.uploadVersion;
      if (unsubChunks) {
        unsubChunks();
        unsubChunks = null;
      }

      callbacks.onSyncing?.(true);
      const chunksPath = `${parentPath}/${CHUNKS_SUBCOLLECTION}`;
      const chunksQuery = query(
        collection(db, DATASET_COLLECTION, DATASET_DOC_ID, CHUNKS_SUBCOLLECTION),
        where('datasetId', '==', DATASET_DOC_ID),
        where('uploadVersion', '==', meta.uploadVersion)
      );

      unsubChunks = onSnapshot(
        chunksQuery,
        (chunksSnap) => {
          if (chunksSnap.size < meta.chunkCount) {
            // Wait until remaining chunk batches from upload finish committing
            return;
          }

          const sortedChunks = chunksSnap.docs
            .map((d) => d.data() as DatasetChunkDoc)
            .sort((a, b) => a.chunkIndex - b.chunkIndex);

          const mergedRecords: MORecord[] = [];
          for (const c of sortedChunks) {
            if (Array.isArray(c.records)) {
              mergedRecords.push(...c.records);
            }
          }

          callbacks.onSyncing?.(false);
          callbacks.onDataset({
            fileName: meta.fileName,
            currentSheetName: meta.currentSheetName,
            uploadedAt: meta.uploadedAt,
            matchedColumns: meta.matchedColumns || {},
            rawRecords: mergedRecords,
          });
        },
        (error) => {
          callbacks.onSyncing?.(false);
          try {
            handleFirestoreError(error, OperationType.LIST, chunksPath);
          } catch (wrapped) {
            callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
          }
        }
      );
    },
    (error) => {
      callbacks.onSyncing?.(false);
      try {
        handleFirestoreError(error, OperationType.GET, parentPath);
      } catch (wrapped) {
        callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  return () => {
    unsubMeta();
    if (unsubChunks) {
      unsubChunks();
    }
  };
}

export function subscribeToSharedCodeMapping(
  onMapping: (mapping: Record<string, string>) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `${CONFIG_COLLECTION}/${CODE_MAPPING_DOC_ID}`;
  return onSnapshot(
    doc(db, CONFIG_COLLECTION, CODE_MAPPING_DOC_ID),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as { mapping?: Record<string, string> };
      if (data.mapping && typeof data.mapping === 'object') {
        onMapping(data.mapping);
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveSharedCodeMappingToFirestore(
  uid: string,
  mapping: Record<string, string>
): Promise<void> {
  const path = `${CONFIG_COLLECTION}/${CODE_MAPPING_DOC_ID}`;
  const cleanMap: Record<string, string> = {};
  for (const [k, v] of Object.entries(mapping).slice(0, 1000)) {
    const code = String(k).trim().toUpperCase().slice(0, 40);
    const dept = String(v).trim().slice(0, 120);
    if (code && dept) {
      cleanMap[code] = dept;
    }
  }

  try {
    await setDoc(doc(db, CONFIG_COLLECTION, CODE_MAPPING_DOC_ID), {
      mapping: cleanMap,
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
