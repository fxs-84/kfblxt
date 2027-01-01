import { EXAM_CATALOG } from "../exam/exam-catalog";
import { INTERVENTIONS_CATALOG } from "../treatment/interventions-catalog";
import { BRAIN_REGION_DEFS, REGION_SEVERITY_LABELS } from "../assessments/scales/brain-region";
import type { ExamItemDef, ExamResult } from "../exam/exam.types";
import type { ExamSessionRecord } from "../exam/exam.repository";
import type { PatientRecord } from "../patients/patient.repository";
import type { EncounterRecord } from "../encounters/encounter.repository";
import type { FollowupRecord } from "../followup/followup.repository";
import type { DiagnosisRecord } from "../diagnosis/diagnosis.repository";
import type { TreatmentPlanRecord, ProgressNoteRecord } from "../treatment/treatment.repository";
import type { StoredAssessmentRow } from "../assessments/assessment.repository";
import type {
  SnapshotAssessment,
  SnapshotData,
  SnapshotDiagnosis,
  SnapshotEncounter,
  SnapshotExamItem,
  SnapshotFollowup,
  SnapshotPatient,
  SnapshotTreatmentPlan,
  SnapshotProgressNote,
} from "./snapshot.types";

export const SEED_PATIENT_IDS = new Set([
  "aaaaaaaa-0000-4000-8000-000000000001",
  "aaaaaaaa-0000-4000-8000-000000000002",
]);

const EXAM_MAP = new Map<string, ExamItemDef>(EXAM_CATALOG.map((x) => [x.id, x]));
const INTERVENTION_MAP = new Map(INTERVENTIONS_CATALOG.map((x) => [x.id, x]));
const BRAIN_LABEL_MAP = new Map(BRAIN_REGION_DEFS.map((x) => [x.id as string, x.label]));
const SEX_LABELS: Record<string, string> = { male: "男", female: "女", other: "其他" };

export function calcAgeSafe(birthDate: unknown): number | undefined {
  const d = birthDate instanceof Date ? birthDate : new Date(String(birthDate ?? ""));
  if (Number.isNaN(d.getTime())) return undefined;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const before =
    now.getMonth() < d.getMonth() ||
    (now.getMonth() === d.getMonth() && now.getDate() < d.getDate());
  if (before) age -= 1;
  return age >= 0 && age <= 150 ? age : undefined;
}

export function fmtDateCN(value: unknown): string {
  const d = value instanceof Date ? value : new Date(String(value ?? ""));
  if (Number.isNaN(d.getTime())) return String(value ?? "");
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function nonEmpty(v: unknown): boolean {
  return v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0);
}

function stringifyVal(v: unknown): string {
  if (typeof v === "boolean") return v ? "阳性(+)" : "阴性(-)";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (v === null || v === undefined) return "";
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export function formatExamResult(res: ExamResult, def?: ExamItemDef): { valueText: string; note?: string } {
  const unit = def?.unit ?? "";
  const parts: string[] = [];
  if (res.left !== undefined || res.right !== undefined) {
    const l = res.left !== undefined ? stringifyVal(res.left) : "未测";
    const r = res.right !== undefined ? stringifyVal(res.right) : "未测";
    parts.push(`左:${l}${unit} / 右:${r}${unit}`);
  } else if (nonEmpty(res.value)) {
    parts.push(`${stringifyVal(res.value)}${unit}`);
  }
  if (res.stages && Object.keys(res.stages).length > 0) {
    const st = Object.entries(res.stages)
      .map(([k, v]) => {
        const label = def?.subItems?.[Number(k)] ?? `阶段${Number(k) + 1}`;
        return `${label}:${v}${unit}`;
      })
      .join(", ");
    if (st) parts.push(st);
  }
  const note = res.note && res.note.trim() ? res.note.trim() : undefined;
  return { valueText: parts.join("; "), note };
}

export function mapDiagnosis(d: DiagnosisRecord | null): SnapshotDiagnosis | undefined {
  if (!d) return undefined;
  return {
    clinical: (d.clinicalDiagnoses ?? []).map((c) => `${c.code} ${c.name}${c.isPrimary ? "(主诊)" : ""}`),
    side: d.side,
    levels: (d.levels ?? []).map(String),
    segments: (d.segments ?? []).map(String),
    nerves: (d.nerves ?? []).map(String),
    mechanisms: (d.mechanisms ?? []).map(String),
    reasoning: d.reasoning ?? "",
  };
}

export function mapTreatmentPlan(p: TreatmentPlanRecord): SnapshotTreatmentPlan {
  const interventions = (p.interventionIds ?? []).map((id) => {
    const def = INTERVENTION_MAP.get(id);
    const name = def ? def.name : id;
    const dose = p.interventionDoses?.[id];
    const doseParts: string[] = [];
    if (dose) {
      if (dose.durationMin !== undefined) doseParts.push(`${dose.durationMin}min`);
      if (dose.sets !== undefined) doseParts.push(`${dose.sets}组`);
      if (dose.intensity !== undefined) doseParts.push(`强度${dose.intensity}`);
      if (dose.note) doseParts.push(dose.note);
    }
    return doseParts.length ? `${name}(${doseParts.join(",")})` : name;
  });
  const goals = (p.goals ?? []).map((g) => {
    const term = g.term === "short" ? "短期" : "长期";
    return `${term}:${g.description}${g.target ? `(目标:${g.target})` : ""}`;
  });
  return {
    phase: p.phase,
    frequency: p.frequency ?? "",
    duration: p.duration ?? "",
    interventions,
    goals,
    boundary: p.boundary || undefined,
    notes: p.notes || undefined,
  };
}

export function mapProgressNote(n: ProgressNoteRecord): SnapshotProgressNote {
  return {
    horizon: n.horizon,
    outcome: n.outcome ? String(n.outcome) : undefined,
    vasCurrent: n.vasCurrent,
    vasAfter: n.vasAfter,
    subjective: n.subjective || undefined,
    objective: n.objective || undefined,
    assessment: n.assessment || undefined,
    plan: n.plan || undefined,
  };
}

export function mapAssessment(a: StoredAssessmentRow): SnapshotAssessment {
  if (a.type === "pain_assessment") {
    const csi = a.csi;
    const slanss = a.slanss;
    return {
      typeLabel: "疼痛评估(CSI+S-LANSS)",
      date: fmtDateCN(a.createdAt),
      summary: `CSI 总分 ${csi?.total ?? "?"} 分(分级:${String(csi?.severity ?? "?")})；S-LANSS 总分 ${slanss?.total ?? "?"} 分(${slanss?.positive ? "阳性" : "阴性"})`,
    };
  }
  const score = a.score;
  const affected = (score?.affectedRegions ?? []).map((rid) => {
    const label = BRAIN_LABEL_MAP.get(rid as string) ?? String(rid);
    const sev = score?.severityByRegion?.[rid];
    const sevLabel = sev && REGION_SEVERITY_LABELS[sev as keyof typeof REGION_SEVERITY_LABELS]
      ? REGION_SEVERITY_LABELS[sev as keyof typeof REGION_SEVERITY_LABELS]
      : "";
    return sevLabel ? `${label}(${sevLabel})` : label;
  });
  return {
    typeLabel: "脑区定位自评(100题)",
    date: fmtDateCN(a.createdAt),
    summary: `总分 ${score?.total ?? "?"}，百分比 ${score?.percent ?? "?"}%；需关注分区(${affected.length}个): ${affected.length ? affected.join("、") : "无"}${a.note ? `；备注:${a.note}` : ""}`,
  };
}

export interface RawPatientBundle {
  encounters: EncounterRecord[];
  followups: FollowupRecord[];
  assessments: StoredAssessmentRow[];
  diagnosisByEncounter: Map<string, DiagnosisRecord | null>;
  examsByEncounter: Map<string, ExamSessionRecord[]>;
  plansByEncounter: Map<string, TreatmentPlanRecord[]>;
  notesByEncounter: Map<string, ProgressNoteRecord[]>;
}

export function mapPatientBundle(p: PatientRecord, raw: RawPatientBundle): SnapshotPatient {
  const sortedEnc = [...raw.encounters].sort(
    (a, b) => new Date(a.encounterDate).getTime() - new Date(b.encounterDate).getTime(),
  );
  const encounters: SnapshotEncounter[] = sortedEnc.map((e) => {
    const exItems: SnapshotExamItem[] = [];
    for (const s of raw.examsByEncounter.get(e.id) ?? []) {
      for (const [itemId, res] of Object.entries(s.results ?? {})) {
        const def = EXAM_MAP.get(itemId);
        const fv = formatExamResult(res, def);
        if (fv.valueText || fv.note) {
          exItems.push({ name: def ? def.name : itemId, valueText: fv.valueText || "已记录", note: fv.note });
        }
      }
    }
    const d = mapDiagnosis(raw.diagnosisByEncounter.get(e.id) ?? null);
    return {
      id: e.id,
      date: fmtDateCN(e.encounterDate),
      visitType: e.visitType,
      status: e.status,
      regions: e.chiefComplaint?.regions ?? [],
      nature: e.chiefComplaint?.nature ?? [],
      vas: e.chiefComplaint?.vas ?? 0,
      durationText: e.chiefComplaint?.durationText ?? "",
      distributionNote: e.chiefComplaint?.distributionNote || undefined,
      onset: e.chiefComplaint?.onset || undefined,
      soapNote: e.soapNote || undefined,
      diagnosis: d,
      examItems: exItems,
      treatmentPlans: (raw.plansByEncounter.get(e.id) ?? []).map(mapTreatmentPlan),
      progressNotes: (raw.notesByEncounter.get(e.id) ?? []).map(mapProgressNote),
      assessments: raw.assessments
        .filter((a) => a.encounterId === e.id)
        .map(mapAssessment),
    };
  });

  // 患者级别未关联到具体就诊的量表，附到最后一次就诊或单列提示（避免丢失）
  const orphanAssess = raw.assessments.filter((a) => !a.encounterId);
  if (orphanAssess.length && encounters.length > 0) {
    encounters[encounters.length - 1].assessments.push(...orphanAssess.map(mapAssessment));
  }

  const followups: SnapshotFollowup[] = [...raw.followups]
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
    .map((f) => ({ dueDate: fmtDateCN(f.dueDate), status: f.status, note: f.note }));

  return {
    id: p.id,
    name: p.name,
    sexLabel: SEX_LABELS[p.sex] ?? String(p.sex),
    age: calcAgeSafe(p.birthDate),
    medicalRecordNo: p.medicalRecordNo ?? "",
    createdAt: fmtDateCN(p.createdAt),
    encounters,
    followups,
  };
}

export function buildSnapshotData(args: {
  modeLabel: string;
  rawPatients: PatientRecord[];
  bundlesByPatient: Map<string, RawPatientBundle>;
  demoSeedExcludedCount: number;
  warnings: string[];
}): SnapshotData {
  const patients = args.rawPatients.map((p) =>
    mapPatientBundle(p, args.bundlesByPatient.get(p.id) ?? {
      encounters: [],
      followups: [],
      assessments: [],
      diagnosisByEncounter: new Map(),
      examsByEncounter: new Map(),
      plansByEncounter: new Map(),
      notesByEncounter: new Map(),
    }),
  );
  const encounterCount = patients.reduce((s, p) => s + p.encounters.length, 0);
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    modeLabel: args.modeLabel,
    patientCount: patients.length,
    encounterCount,
    demoSeedExcludedCount: args.demoSeedExcludedCount,
    warnings: args.warnings,
    patients,
  };
}

function joinNonEmpty(parts: (string | undefined)[], sep = "；"): string {
  return parts.filter((x): x is string => Boolean(x && x.trim())).join(sep);
}

export function formatSnapshotMarkdown(data: SnapshotData): string {
  const lines: string[] = [
    "# kfblxt 病历快照（供 AI 病情分析与回访讨论使用）",
    "",
    `- 导出时间：${data.exportedAt}`,
    `- 数据来源模式：${data.modeLabel}`,
    `- 有效客户数：${data.patientCount}（已自动剔除系统演示种子假人 ${data.demoSeedExcludedCount} 位）`,
    `- 就诊记录总数：${data.encounterCount}`,
    "- 使用约定：本文件仅供老付医师本人讨论病情与随访参考，不替代医师面诊判断；对话中引用时只谈当前讨论的那位客户，不向无关第三方泄露隐私；写回访微信时使用朴实自然的「老付体」，不承诺疗效、不催促耗卡。",
  ];
  if (data.warnings.length) {
    lines.push(`- 导出提示（部分非关键模块读取警告）：${data.warnings.length} 条，详见 JSON 内 warnings`);
  }

  for (const p of data.patients) {
    lines.push("");
    lines.push("---");
    lines.push(`## 客户：${p.name}（${p.sexLabel}${p.age !== undefined ? `，${p.age}岁` : ""}｜病历号：${p.medicalRecordNo || "无"}）`);
    lines.push(`- 内部ID：${p.id} ｜ 建档日期：${p.createdAt} ｜ 就诊次数：${p.encounters.length}`);
    if (p.followups.length) {
      lines.push(`- 复诊提醒记录：${p.followups.map((f) => `${f.dueDate}[${f.status}]${f.note ? " " + f.note : ""}`).join("；")}`);
    } else {
      lines.push("- 复诊提醒记录：暂无");
    }
    if (!p.encounters.length) {
      lines.push("- 暂无就诊记录（仅有档案，未写入就诊）。");
      continue;
    }
    lines.push("### 就诊记录（按时间从旧到新）");
    p.encounters.forEach((e, idx) => {
      lines.push(`#### 第${idx + 1}次就诊：${e.date}（${e.visitType}｜${e.status}）`);
      lines.push(`- 主诉：部位[${e.regions.join("、")}]；性质[${e.nature.join("、")}]；VAS ${e.vas}/10；病程 ${e.durationText}${e.distributionNote ? `；分布备注：${e.distributionNote}` : ""}${e.onset ? `；诱因/起病：${e.onset}` : ""}`);
      if (e.soapNote) lines.push(`- SOAP记录：${e.soapNote}`);
      if (e.diagnosis) {
        const d = e.diagnosis;
        lines.push(`- 定位与诊断：${joinNonEmpty([
          d.clinical.length ? `临床诊断[${d.clinical.join("、")}]` : undefined,
          d.side ? `侧别:${d.side}` : undefined,
          d.levels.length ? `定位水平[${d.levels.join("、")}]` : undefined,
          d.segments.length ? `节段[${d.segments.join("、")}]` : undefined,
          d.nerves.length ? `神经[${d.nerves.join("、")}]` : undefined,
          d.mechanisms.length ? `机制[${d.mechanisms.join("、")}]` : undefined,
        ])}`);
        if (d.reasoning) lines.push(`  - 诊断思路：${d.reasoning}`);
      }
      if (e.examItems.length) {
        lines.push(`- 查体结果：${e.examItems.map((x) => `${x.name}=${x.valueText}${x.note ? `(${x.note})` : ""}`).join("；")}`);
      }
      for (const tp of e.treatmentPlans) {
        lines.push(`- 治疗计划：${tp.phase}｜频率:${tp.frequency || "未定"}｜疗程:${tp.duration || "未定"}；干预[${tp.interventions.join("、")}]${tp.goals.length ? `；目标[${tp.goals.join("、")}]` : ""}${tp.boundary ? `；界限:${tp.boundary}` : ""}${tp.notes ? `；备注:${tp.notes}` : ""}`);
      }
      for (const pn of e.progressNotes) {
        const vas = pn.vasCurrent !== undefined || pn.vasAfter !== undefined
          ? `VAS ${pn.vasCurrent ?? "?"}→${pn.vasAfter ?? "?"}`
          : "";
        lines.push(`- 复评进展(${pn.horizon})：${joinNonEmpty([
          pn.outcome ? `评级:${pn.outcome}` : undefined,
          vas || undefined,
          pn.subjective ? `主观:${pn.subjective}` : undefined,
          pn.objective ? `客观:${pn.objective}` : undefined,
          pn.assessment ? `评估:${pn.assessment}` : undefined,
          pn.plan ? `计划:${pn.plan}` : undefined,
        ], " | ")}`);
      }
      for (const a of e.assessments) {
        lines.push(`- 量表（${a.date}）${a.typeLabel}：${a.summary}`);
      }
    });
  }
  lines.push("");
  return lines.join("\n");
}
