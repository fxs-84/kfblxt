/**
 * 导出给老付外部 AI 讨论的病历快照结构（全部为可 JSON 序列化的纯数据）。
 * 只含病情讨论与回访所需字段，绝不包含手机号、Supabase Key、Token 等敏感凭据。
 */

export interface SnapshotExamItem {
  name: string;
  valueText: string;
  note?: string;
}

export interface SnapshotDiagnosis {
  clinical: string[];
  side?: string;
  levels: string[];
  segments: string[];
  nerves: string[];
  mechanisms: string[];
  reasoning: string;
}

export interface SnapshotTreatmentPlan {
  phase: string;
  frequency: string;
  duration: string;
  interventions: string[];
  goals: string[];
  boundary?: string;
  notes?: string;
}

export interface SnapshotProgressNote {
  horizon: string;
  outcome?: string;
  vasCurrent?: number;
  vasAfter?: number;
  subjective?: string;
  objective?: string;
  assessment?: string;
  plan?: string;
}

export interface SnapshotAssessment {
  typeLabel: string;
  date: string;
  summary: string;
}

export interface SnapshotEncounter {
  id: string;
  date: string;
  visitType: string;
  status: string;
  regions: string[];
  nature: string[];
  vas: number;
  durationText: string;
  distributionNote?: string;
  onset?: string;
  soapNote?: string;
  diagnosis?: SnapshotDiagnosis;
  examItems: SnapshotExamItem[];
  treatmentPlans: SnapshotTreatmentPlan[];
  progressNotes: SnapshotProgressNote[];
  assessments: SnapshotAssessment[];
}

export interface SnapshotFollowup {
  dueDate: string;
  status: string;
  note: string;
}

export interface SnapshotPatient {
  id: string;
  name: string;
  sexLabel: string;
  age?: number;
  medicalRecordNo: string;
  createdAt: string;
  encounters: SnapshotEncounter[];
  followups: SnapshotFollowup[];
}

export interface SnapshotData {
  schemaVersion: 1;
  exportedAt: string;
  modeLabel: string;
  patientCount: number;
  encounterCount: number;
  demoSeedExcludedCount: number;
  warnings: string[];
  patients: SnapshotPatient[];
}
