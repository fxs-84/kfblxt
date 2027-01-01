import { useState, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { usePatients } from "../usePatients";
import { sortPatientsByCreatedDesc } from "../patient-sort";
import { calcAge, formatDate, SEX_LABELS } from "../../../lib/format";
import { useSession } from "../../../components/auth/useSession";
import { MyFilterToggle, applyMyFilter } from "../../../components/auth/MyFilterToggle";
import { hasSupabaseConfig } from "../../../lib/supabase";
import { AiSyncButton } from "../../ai-bridge/AiSyncButton";
import { CloudAutoSyncAuth } from "../../ai-bridge/CloudAutoSyncAuth";

export function PatientListPage() {
  const navigate = useNavigate();
  const { data: patients, isLoading, isError, error } = usePatients();
  const session = useSession();
  const [query, setQuery] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);

  const filtered = useMemo(() => {
    if (!patients) return [];
    let list = applyMyFilter(patients, onlyMine, session.userId);
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.phone ?? "").includes(q) ||
          (p.medicalRecordNo ?? "").toLowerCase().includes(q),
      );
    }
    // 按建档日期由近到远(desc)— 最近建档的档案优先展示
    return sortPatientsByCreatedDesc(list);
  }, [patients, query, onlyMine, session.userId]);

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">客户</h1>
          <p className="page-subtitle">神经科学特色病历 · 客户档案</p>
        </div>
        <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end" }}>
            <AiSyncButton />
            <CloudAutoSyncAuth />
          </div>
          {hasSupabaseConfig() && (
            <Link to="/migrate" className="btn btn--ghost" style={{ fontSize: 13 }}>
              导入本地数据
            </Link>
          )}
          <Link to="/patients/new" className="btn btn--primary">
            + 新建客户
          </Link>
        </div>
      </header>

      {/* 搜索栏 */}
      <div className="search-bar">
        <svg className="search-bar__icon" viewBox="0 0 24 24" width="18" height="18"
          fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="11" cy="11" r="8" />
          <path d="M21 21l-4.35-4.35" />
        </svg>
        <input
          className="search-bar__input"
          placeholder="按姓名、手机号或病历号搜索…"
          aria-label="搜索客户"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <MyFilterToggle
          active={onlyMine}
          onChange={setOnlyMine}
          therapistName={session.fullName}
          totalCount={patients?.length ?? 0}
          filteredCount={filtered.length}
        />
        {query && (
          <button className="search-bar__clear" onClick={() => setQuery("")} aria-label="清除搜索">
            ✕
          </button>
        )}
      </div>

      {isError && (
        <div
          className="field__error"
          style={{
            padding: "var(--space-2) var(--space-3)",
            marginBottom: "var(--space-2)",
            background: "#fef2f2",
            borderRadius: "var(--radius-sm)",
            fontSize: 13,
            color: "#c33",
          }}
        >
          ❌ 查询失败: {error instanceof Error ? error.message : "未知错误"}
          <br />
          <span style={{ fontSize: 12 }}>
            (如果 Supabase 连接正常,可以 F5 重试;如果持续失败,检查 Console 的 Network 请求)
          </span>
        </div>
      )}

      <div className="card">
        {isLoading ? (
          <div className="empty">加载中…</div>
        ) : filtered.length === 0 ? (
          <div className="empty">
            {query ? "没有匹配的客户。" : "暂无客户,点击「新建客户」开始建档。"}
          </div>
        ) : (
          <>
            <div className="search-bar__count">
              {query ? `找到 ${filtered.length} 条匹配` : `共 ${filtered.length} 名客户`}
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">病历号</th>
                  <th scope="col">姓名</th>
                  <th scope="col">性别</th>
                  <th scope="col">年龄</th>
                  <th scope="col">手机号</th>
                  <th scope="col">建档日期</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr
                    key={p.id}
                    tabIndex={0}
                    role="link"
                    aria-label={`查看客户 ${p.name}`}
                    onClick={() => navigate(`/patients/${p.id}`)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        navigate(`/patients/${p.id}`);
                      }
                    }}
                  >
                    <td>{p.medicalRecordNo}</td>
                    <td><strong>{p.name}</strong></td>
                    <td>{SEX_LABELS[p.sex]}</td>
                    <td>{calcAge(p.birthDate)} 岁</td>
                    <td>{p.phone || "—"}</td>
                    <td>{p.createdAt ? formatDate(p.createdAt) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>

      <p className="disclaimer">
        本系统为临床辅助记录工具,查体正常值与量表阈值待医师签字确认,不作为独立诊断依据。
      </p>
    </>
  );
}
