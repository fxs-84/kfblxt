import { hasSupabaseConfig } from "../../lib/supabase";
import { getSession } from "../../lib/session";
import { patientRepository, type PatientRecord } from "../patients/patient.repository";
import { findAllPatientsDual } from "../patients/patient-supabase";
import { findEncountersByPatient } from "../encounters/encounter.repository";
import { findEncountersByPatientDual } from "../encounters/encounter-supabase";
import { findFollowupsByPatient } from "../followup/followup.repository";
import { findFollowupsByPatientDual } from "../followup/followup-supabase";
import { findAssessmentsByPatientDual } from "../assessments/assessment-supabase";
import { findDiagnosisByEncounter } from "../diagnosis/diagnosis.repository";
import { findDiagnosisByEncounterDual } from "../diagnosis/diagnosis-supabase";
import { findSessionsByEncounter } from "../exam/exam.repository";
import { findSessionsByEncounterDual } from "../exam/exam-supabase";
import { findPlansByEncounter, findNotesByEncounter } from "../treatment/treatment.repository";
import { findPlansByEncounterDual, findNotesByEncounterDual } from "../treatment/treatment-supabase";
import { buildSnapshotData, SEED_PATIENT_IDS, type RawPatientBundle } from "./snapshot.mapper";
import type { SnapshotData } from "./snapshot.types";

/**
 * 按患者逐位调用与界面完全一致的读取函数（复用各 use*.ts 的分支逻辑），
 * 避免「查全部」接口在云端模式下漏读本地的问题。全程只读，不写任何业务数据。
 */
export async function collectSnapshotData(): Promise<SnapshotData> {
  const cloud = hasSupabaseConfig();
  const modeLabel = cloud ? "Supabase 云端模式（按界面逻辑读取）" : "浏览器单机模式（localStorage）";
  const warnings: string[] = [];
  const session = getSession();

  let rawAll: PatientRecord[] = [];
  if (cloud) {
    rawAll = await findAllPatientsDual(session.orgId);
  } else {
    const all = await patientRepository.findAll();
    rawAll = all.filter((p) => p.orgId === session.orgId);
  }

  const realPatients = rawAll.filter((p) => !SEED_PATIENT_IDS.has(p.id));
  const demoSeedExcludedCount = rawAll.length - realPatients.length;

  const bundlesByPatient = new Map<string, RawPatientBundle>();

  for (const p of realPatients) {
    const bundle: RawPatientBundle = {
      encounters: [],
      followups: [],
      assessments: [],
      diagnosisByEncounter: new Map(),
      examsByEncounter: new Map(),
      plansByEncounter: new Map(),
      notesByEncounter: new Map(),
    };

    try {
      bundle.encounters = cloud
        ? await findEncountersByPatientDual(p.id)
        : await findEncountersByPatient(p.id);
    } catch (e) {
      warnings.push(`${p.name} 就诊记录读取失败: ${e instanceof Error ? e.message : String(e)}`);
    }

    try {
      bundle.followups = cloud
        ? await findFollowupsByPatientDual(p.id)
        : await findFollowupsByPatient(p.id);
    } catch (e) {
      warnings.push(`${p.name} 随访记录读取失败: ${e instanceof Error ? e.message : String(e)}`);
    }

    try {
      bundle.assessments = await findAssessmentsByPatientDual(p.id);
    } catch (e) {
      warnings.push(`${p.name} 量表评估读取失败: ${e instanceof Error ? e.message : String(e)}`);
    }

    for (const e of bundle.encounters) {
      try {
        const d = cloud ? await findDiagnosisByEncounterDual(e.id) : await findDiagnosisByEncounter(e.id);
        bundle.diagnosisByEncounter.set(e.id, d);
      } catch (err) {
        warnings.push(`${p.name} ${e.encounterDate} 诊断读取失败: ${err instanceof Error ? err.message : String(err)}`);
      }

      try {
        const ex = cloud ? await findSessionsByEncounterDual(e.id) : await findSessionsByEncounter(e.id);
        bundle.examsByEncounter.set(e.id, ex);
      } catch (err) {
        warnings.push(`${p.name} ${e.encounterDate} 查体读取失败: ${err instanceof Error ? err.message : String(err)}`);
      }

      try {
        const plans = cloud ? await findPlansByEncounterDual(e.id) : await findPlansByEncounter(e.id);
        bundle.plansByEncounter.set(e.id, plans);
      } catch (err) {
        warnings.push(`${p.name} ${e.encounterDate} 治疗计划读取失败: ${err instanceof Error ? err.message : String(err)}`);
      }

      try {
        const notes = cloud ? await findNotesByEncounterDual(e.id) : await findNotesByEncounter(e.id);
        bundle.notesByEncounter.set(e.id, notes);
      } catch (err) {
        warnings.push(`${p.name} ${e.encounterDate} 复评记录读取失败: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    bundlesByPatient.set(p.id, bundle);
  }

  return buildSnapshotData({
    modeLabel,
    rawPatients: realPatients,
    bundlesByPatient,
    demoSeedExcludedCount,
    warnings,
  });
}
