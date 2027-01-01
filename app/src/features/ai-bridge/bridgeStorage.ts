import type { SnapshotData } from "./snapshot.types";
import { formatSnapshotMarkdown } from "./snapshot.mapper";

export const SNAPSHOT_MD_FILENAME = "kfblxt_latest.md";
export const SNAPSHOT_JSON_FILENAME = "kfblxt_latest.json";

export interface DirHandleLike {
  name: string;
  queryPermission?: (desc: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (desc: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<{
    createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
  }>;
}

const DB_NAME = "kfblxt-ai-bridge";
const STORE_NAME = "handles";
const HANDLE_KEY = "syncDir";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB 打开失败"));
  });
}

async function saveDirHandle(handle: DirHandleLike): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(handle, HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("句柄保存失败"));
    });
    db.close();
  } catch {
    // IndexedDB 不可用时降级为当前页面内存持有（不阻断本次导出）
  }
}

let memoryDirHandle: DirHandleLike | null = null;

async function loadDirHandle(): Promise<DirHandleLike | null> {
  if (memoryDirHandle) return memoryDirHandle;
  try {
    const db = await openDb();
    const handle = await new Promise<DirHandleLike | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as DirHandleLike | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error("句柄读取失败"));
    });
    db.close();
    memoryDirHandle = handle;
    return handle;
  } catch {
    return null;
  }
}

export function clearSavedDirHandle(): void {
  memoryDirHandle = null;
}

export async function getReusableDirectoryHandle(): Promise<DirHandleLike | null> {
  if (memoryDirHandle) return memoryDirHandle;
  const h = await loadDirHandle();
  memoryDirHandle = h;
  return h;
}

export async function pickDirectory(): Promise<DirHandleLike | null> {
  const w = window as unknown as {
    showDirectoryPicker?: (opts: { mode: "readwrite"; startIn?: string }) => Promise<DirHandleLike>;
  };
  if (typeof w.showDirectoryPicker !== "function") return null;
  try {
    const handle = await w.showDirectoryPicker({ mode: "readwrite" });
    memoryDirHandle = handle;
    await saveDirHandle(handle);
    return handle;
  } catch {
    // 用户取消或权限拒绝返回 null，由调用方走浏览器下载兜底
    return null;
  }
}

export async function writeSnapshotToDirectory(
  dir: DirHandleLike,
  data: SnapshotData,
): Promise<void> {
  if (dir.queryPermission && dir.requestPermission) {
    let state = await dir.queryPermission({ mode: "readwrite" });
    if (state !== "granted") {
      state = await dir.requestPermission({ mode: "readwrite" });
    }
    if (state !== "granted") {
      throw new Error("没有该文件夹的写入权限，请重新选择同步文件夹");
    }
  }
  const md = formatSnapshotMarkdown(data);
  const json = JSON.stringify(data, null, 2);

  const writeFile = async (name: string, content: string) => {
    const fh = await dir.getFileHandle(name, { create: true });
    const writable = await fh.createWritable();
    await writable.write(content);
    await writable.close();
  };

  await writeFile(SNAPSHOT_MD_FILENAME, md);
  await writeFile(SNAPSHOT_JSON_FILENAME, json);
}

export function downloadBlobFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1000);
}

export function downloadSnapshotFiles(data: SnapshotData): void {
  downloadBlobFile(SNAPSHOT_MD_FILENAME, formatSnapshotMarkdown(data), "text/markdown;charset=utf-8");
  setTimeout(() => {
    downloadBlobFile(SNAPSHOT_JSON_FILENAME, JSON.stringify(data, null, 2), "application/json;charset=utf-8");
  }, 300);
}
