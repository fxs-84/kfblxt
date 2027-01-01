import { describe, expect, it } from "vitest";
import { EXAM_CATALOG } from "../exam/exam-catalog";
import { INTERVENTIONS_CATALOG } from "../treatment/interventions-catalog";
import {
  SEED_PATIENT_IDS,
  buildSnapshotData,
  formatSnapshotMarkdown,
  mapAssessment,
  type RawPatientBundle,
} from "./snapshot.mapper";
import type { PatientRecord } from "../patients/patient.repository";
import type { EncounterRecord } from "../encounters/encounter.repository";
import type { StoredAssessmentRow } from "../assessments/assessment.repository";

function makePatient(overrides: Partial<PatientRecord> = {}): PatientRecord {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    orgId: "00000000-0000-4000-8000-0000000000f0",
    medicalRecordNo: "ANRM-20270101-001",
    name: "测试甲",
    sex: "female",
    birthDate: new Date("1980-01-01T00:00:00Z"),
    phone: "13812345678",
    createdAt: new Date("2026-12-01T00:00:00Z"),
    ...overrides,
  };
}

function makeEncounter(id: string, date: string): EncounterRecord {
  return {
    id,
    orgId: "00000000-0000-4000-8000-0000000000f0",
    patientId: "11111111-1111-4111-8111-111111111111",
    encounterDate: new Date(date),
    visitType: "初诊",
    status: "已结束",
    chiefComplaint: {
      regions: ["颈部"] as never,
      nature: ["酸痛"] as never,
      vas: 6,
      durationText: "2周",
    },
    amount: 0,
    soapNote: "查体记录SOAP原文",
    createdAt: new Date(date),
  };
}

describe("ai-bridge snapshot mapper", () => {
  it("剔除演示种子假人ID集合准确", () => {
    expect(SEED_PATIENT_IDS.has("aaaaaaaa-0000-4000-8000-000000000001")).toBe(true);
    expect(SEED_PATIENT_IDS.has("aaaaaaaa-0000-4000-8000-000000000002")).toBe(true);
    expect(SEED_PATIENT_IDS.has("11111111-1111-4111-8111-111111111111")).toBe(false);
  });

  it("就诊按时间从旧到新排序，且不导出手机号（隐私保护）", () => {
    const p = makePatient();
    const e1 = makeEncounter("e1111111-1111-4111-8111-111111111111", "2026-12-30T09:00:00Z");
    const e2 = makeEncounter("e2222222-2222-4222-8222-222222222222", "2027-01-02T09:00:00Z");

    const examDef = EXAM_CATALOG[0];
    const interv = INTERVENTIONS_CATALOG[0];

    const bundle: RawPatientBundle = {
      encounters: [e2, e1],
      followups: [],
      assessments: [],
      diagnosisByEncounter: new Map([
        [e2.id, null],
        [e1.id, {
          id: "d1",
          createdAt: new Date("2026-12-30T10:00:00Z"),
          encounterId: e1.id,
          orgId: p.orgId,
          levels: [],
          side: "right",
          mechanisms: [],
          reasoning: "测试推理思路",
          clinicalDiagnoses: [{ code: "M54.5", name: "腰痛", isPrimary: true }],
        }],
      ]),
      examsByEncounter: new Map([[e1.id, [{
        id: "ex1",
        createdAt: new Date("2026-12-30T10:00:00Z"),
        encounterId: e1.id,
        patientId: p.id,
        orgId: p.orgId,
        results: { [examDef.id]: { left: true, right: false, note: "右侧更痛" } },
      }]]]),
      plansByEncounter: new Map([[e2.id, [{
        id: "tp1",
        createdAt: new Date("2027-01-02T10:00:00Z"),
        encounterId: e2.id,
        patientId: p.id,
        orgId: p.orgId,
        phase: "急性期",
        frequency: "隔日1次",
        duration: "2周",
        interventionIds: [interv.id],
        interventionDoses: { [interv.id]: { durationMin: 10, sets: 3 } },
        goals: [{ term: "short", description: "缓解疼痛" }],
      }]]]),
      notesByEncounter: new Map(),
    };

    const data = buildSnapshotData({
      modeLabel: "测试模式",
      rawPatients: [p],
      bundlesByPatient: new Map([[p.id, bundle]]),
      demoSeedExcludedCount: 0,
      warnings: [],
    });

    const json = JSON.stringify(data);
    expect(json).not.toContain("13812345678");

    expect(data.patients[0].encounters[0].date).toBe("2026-12-30");
    expect(data.patients[0].encounters[1].date).toBe("2027-01-02");

    const md = formatSnapshotMarkdown(data);
    expect(md).not.toContain("13812345678");
    expect(md).toContain(examDef.name);
    expect(md).toContain("右侧更痛");
    expect(md).toContain(interv.name);
    expect(md).toContain("10min");
    expect(md).toContain("M54.5 腰痛(主诊)");
    expect(md).toContain("查体记录SOAP原文");
  });

  it("疼痛量表摘要包含CSI和S-LANSS结果", () => {
    const row = {
      id: "a1",
      createdAt: new Date("2026-12-30T00:00:00Z"),
      patientId: "p1",
      orgId: "o1",
      type: "pain_assessment",
      csi: { items: {}, total: 38, severity: "轻度" },
      slanss: { items: {}, total: 6, positive: true },
    } as unknown as StoredAssessmentRow;
    const m = mapAssessment(row);
    expect(m.summary).toContain("CSI 总分 38 分");
    expect(m.summary).toContain("阳性");
  });
});
