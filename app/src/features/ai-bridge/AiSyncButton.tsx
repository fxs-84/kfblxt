import { useState } from "react";
import { collectSnapshotData } from "./snapshot.service";
import {
  downloadSnapshotFiles,
  getReusableDirectoryHandle,
  pickDirectory,
  writeSnapshotToDirectory,
} from "./bridgeStorage";

type SyncState =
  | { kind: "idle" }
  | { kind: "working"; text: string }
  | { kind: "ok"; text: string }
  | { kind: "error"; text: string };

/**
 * 一键把病历快照写入本地固定文件，供老付在外部 AI 对话里讨论病情与回访。
 * 只读业务数据；不修改患者档案、不上传病历给任何外部接口。
 */
export function AiSyncButton() {
  const [state, setState] = useState<SyncState>({ kind: "idle" });

  const handleSync = async () => {
    setState({ kind: "working", text: "正在准备文件夹..." });
    try {
      // 关键：在用户点击手势仍新鲜时先选/确认文件夹权限，再花时间去读病历
      let dir = await getReusableDirectoryHandle();
      if (!dir) {
        dir = await pickDirectory();
      }
      if (dir && dir.queryPermission && dir.requestPermission) {
        let perm = await dir.queryPermission({ mode: "readwrite" });
        if (perm === "prompt") {
          perm = await dir.requestPermission({ mode: "readwrite" });
        }
      }

      setState({ kind: "working", text: "正在读取病历..." });
      const data = await collectSnapshotData();

      if (dir) {
        setState({ kind: "working", text: "正在写入同步文件..." });
        await writeSnapshotToDirectory(dir, data);
        setState({
          kind: "ok",
          text: `已同步 ${data.patientCount} 位客户病历到「${dir.name}」文件夹（kfblxt_latest.md / .json）`,
        });
        return;
      }

      // 用户取消目录选择或浏览器不支持目录写入时，自动下载兜底
      downloadSnapshotFiles(data);
      setState({
        kind: "ok",
        text: `已下载 ${data.patientCount} 位客户病历到「下载」文件夹（kfblxt_latest.md / .json），可拖给 AI`,
      });
    } catch (e) {
      setState({ kind: "error", text: e instanceof Error ? e.message : String(e) });
    }
  };

  const handleDownloadOnly = async () => {
    setState({ kind: "working", text: "正在生成下载文件..." });
    try {
      const data = await collectSnapshotData();
      downloadSnapshotFiles(data);
      setState({
        kind: "ok",
        text: `已下载病历快照（${data.patientCount} 位客户）到「下载」文件夹`,
      });
    } catch (e) {
      setState({ kind: "error", text: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
      <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
        <button
          type="button"
          className="btn btn--ghost"
          style={{ fontSize: 13 }}
          disabled={state.kind === "working"}
          onClick={handleSync}
          title="把客户病历导出为固定文件，供你的外部 AI 大管家讨论病情和回访（只读病历，不修改数据）"
        >
          {state.kind === "working" ? "正在同步..." : "同步病历给AI"}
        </button>
        <button
          type="button"
          className="btn btn--ghost"
          style={{ fontSize: 12, padding: "4px 8px" }}
          disabled={state.kind === "working"}
          onClick={handleDownloadOnly}
          title="不选文件夹，直接下载快照文件到浏览器下载目录"
        >
          直接下载
        </button>
      </div>
      {state.kind !== "idle" && (
        <div
          style={{
            fontSize: 11,
            maxWidth: 340,
            textAlign: "right",
            color: state.kind === "error" ? "var(--color-danger, #b42318)" : "var(--color-text-muted, #667085)",
          }}
        >
          {state.text}
        </div>
      )}
    </div>
  );
}
