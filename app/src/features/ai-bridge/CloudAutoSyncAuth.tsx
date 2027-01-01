import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabase, getSupabaseProjectRef } from "../../lib/supabase";
import { readStoredConfig } from "../../components/SetupWizard";
import { getSession } from "../../lib/session";
import { LoginDialog } from "../../components/auth/LoginDialog";
import { EXAM_CATALOG } from "../exam/exam-catalog";
import { INTERVENTIONS_CATALOG } from "../treatment/interventions-catalog";
import {
  BRAIN_REGION_DEFS,
  REGION_SEVERITY_LABELS,
} from "../assessments/scales/brain-region";
import { downloadBlobFile, type DirHandleLike } from "./bridgeStorage";

const AUTH_DB = "kfblxt-cloud-auth";
const AUTH_STORE = "kv";
const AUTH_DIR_KEY = "authDir";

interface AuthConfigPayload {
  version: 1;
  url: string;
  anonKey: string;
  refreshToken: string;
  savedAt: string;
}

function buildCatalogMap() {
  return {
    exam: Object.fromEntries(
      EXAM_CATALOG.map((d) => [
        d.id,
        { name: d.name, unit: d.unit ?? "", subItems: d.subItems ?? [] },
      ]),
    ),
    intervention: Object.fromEntries(
      INTERVENTIONS_CATALOG.map((d) => [d.id, d.name]),
    ),
    brainRegion: Object.fromEntries(
      BRAIN_REGION_DEFS.map((d) => [d.id as string, d.label]),
    ),
    severity: REGION_SEVERITY_LABELS,
  };
}

function openAuthDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(AUTH_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(AUTH_STORE)) {
        req.result.createObjectStore(AUTH_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB 打开失败"));
  });
}

async function saveAuthDir(dir: DirHandleLike): Promise<void> {
  try {
    const db = await openAuthDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(AUTH_STORE, "readwrite");
      tx.objectStore(AUTH_STORE).put(dir, AUTH_DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("保存目录句柄失败"));
    });
    db.close();
  } catch {
    // 忽略持久化失败，不影响本次写入
  }
}

let cachedAuthDir: DirHandleLike | null = null;

async function loadAuthDir(): Promise<DirHandleLike | null> {
  if (cachedAuthDir) return cachedAuthDir;
  try {
    const db = await openAuthDb();
    const h = await new Promise<DirHandleLike | null>((resolve, reject) => {
      const tx = db.transaction(AUTH_STORE, "readonly");
      const req = tx.objectStore(AUTH_STORE).get(AUTH_DIR_KEY);
      req.onsuccess = () => resolve((req.result as DirHandleLike | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error("读取句柄失败"));
    });
    db.close();
    cachedAuthDir = h;
    return h;
  } catch {
    return null;
  }
}

async function pickAuthDir(): Promise<DirHandleLike | null> {
  const w = window as unknown as {
    showDirectoryPicker?: (opts: { mode: "readwrite" }) => Promise<DirHandleLike>;
  };
  if (typeof w.showDirectoryPicker !== "function") return null;
  try {
    const dir = await w.showDirectoryPicker({ mode: "readwrite" });
    cachedAuthDir = dir;
    await saveAuthDir(dir);
    return dir;
  } catch {
    return null;
  }
}

async function writeJsonToDir(dir: DirHandleLike, name: string, obj: unknown): Promise<void> {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(JSON.stringify(obj, null, 2));
  await w.close();
}

async function tryGetRefreshToken(sb: SupabaseClient): Promise<string | null> {
  try {
    const s1 = await sb.auth.getSession();
    if (s1.data.session?.refresh_token) return s1.data.session.refresh_token;
    const s2 = await sb.auth.refreshSession();
    return s2.data.session?.refresh_token ?? null;
  } catch {
    return null;
  }
}

export function CloudAutoSyncAuth() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const pendingDirRef = { current: null as DirHandleLike | null };

  const writeAuthFiles = async (dir: DirHandleLike | null, sb: SupabaseClient, refreshToken: string) => {
    const stored = readStoredConfig();
    const projRef = getSupabaseProjectRef();
    const url = stored?.url || (projRef ? `https://${projRef}.supabase.co` : "");
    const anonKey = stored?.anonKey || "";
    if (!url || !anonKey) {
      throw new Error("未能从浏览器配置读取 Supabase 地址或公开密钥，请先在系统云端设置里确认已保存配置");
    }
    const payload: AuthConfigPayload = {
      version: 1,
      url,
      anonKey,
      refreshToken,
      savedAt: new Date().toISOString(),
    };
    const catalog = buildCatalogMap();
    if (dir) {
      await writeJsonToDir(dir, "cloud_token_private.json", payload);
      await writeJsonToDir(dir, "catalog_map.json", catalog);
      setErr(false);
      setMsg("已授权成功！以后每天9点小卡片自动拉取云端病历和随访，不用再点同步。请回AI聊天说一句「测试云端直连」。");
    } else {
      downloadBlobFile("cloud_token_private.json", JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
      setTimeout(() => {
        downloadBlobFile("catalog_map.json", JSON.stringify(catalog, null, 2), "application/json;charset=utf-8");
      }, 300);
      setErr(false);
      setMsg("已下载2个授权文件到「下载」文件夹（含私密令牌勿外传），请回AI聊天说「我把授权文件下载好了」，我帮你移进目录。");
    }
  };

  const startAuthorize = async () => {
    setBusy(true);
    setErr(false);
    setMsg("正在准备...");
    try {
      const sb = getSupabase();
      if (!sb) {
        setErr(true);
        setMsg("当前是浏览器单机模式（未连 Supabase）。请先在页面顶部/设置里连接你自己的 Supabase 并登录，再点本授权。");
        return;
      }

      // 先拿到本地保存文件夹（趁用户点击手势新鲜）
      let dir = await loadAuthDir();
      if (!dir) {
        dir = await pickAuthDir();
      }

      let rt = await tryGetRefreshToken(sb);
      if (!rt) {
        // 需要登录：记录本次 dir 目标并弹系统自带 LoginDialog
        pendingDirRef.current = dir;
        setLoginOpen(true);
        setMsg("请先在弹出的系统登录框里登录你的账号，登录成功后会自动继续写入授权。");
        return;
      }

      await writeAuthFiles(dir, sb, rt);
    } catch (e) {
      setErr(true);
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleLoginDialogClose = () => {
    setLoginOpen(false);
    void (async () => {
      setBusy(true);
      try {
        const sb = getSupabase();
        if (!sb) {
          setErr(true);
          setMsg("未连接 Supabase，授权取消（未写入文件）。");
          return;
        }
        const rt = await tryGetRefreshToken(sb);
        if (!rt) {
          setMsg("你关闭了登录框且尚未登录，本次未写入任何授权文件；需要时可再点授权。");
          return;
        }
        await writeAuthFiles(pendingDirRef.current, sb, rt);
      } catch (e) {
        setErr(true);
        setMsg(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    })();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
      <button
        type="button"
        className="btn btn--ghost"
        style={{ fontSize: 12, padding: "4px 10px" }}
        disabled={busy}
        onClick={startAuthorize}
        title="一次授权后，本地电脑每天自动拉取你云端病历随访数据，日常零手动同步"
      >
        {busy ? "处理中..." : "开启云端自动同步(授权一次)"}
      </button>
      {msg && (
        <div
          style={{
            fontSize: 11,
            maxWidth: 360,
            textAlign: "right",
            lineHeight: 1.4,
            color: err ? "var(--color-danger, #b42318)" : "var(--color-text-muted, #667085)",
          }}
        >
          {msg}
        </div>
      )}
      <LoginDialog open={loginOpen} current={getSession()} onClose={handleLoginDialogClose} />
    </div>
  );
}
