import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import * as XLSX from "xlsx";
import { createTimetableWorkbook } from "./timetableWorkbook";
import { readClassRows } from "./workbookImport";
import {
  ExportFormat,
  ExportType,
  ImportedClassesResult,
  ProjectDocument,
  ProjectSummary,
  ScheduleData,
} from "../types";

const isTauriEnv =
  typeof window !== "undefined" && ("__TAURI_INTERNALS__" in window || "__TAURI__" in window);

function ensureTauri() {
  if (!isTauriEnv) {
    throw new Error("当前功能仅支持在 Tauri 桌面环境中运行");
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  bytes.forEach((value) => {
    binary += String.fromCharCode(value);
  });
  return btoa(binary);
}

export const projectService = {
  async listProjects(): Promise<ProjectSummary[]> {
    ensureTauri();
    return invoke<ProjectSummary[]>("list_projects");
  },

  async createProject(name: string, schoolName: string, termName: string): Promise<ProjectDocument> {
    ensureTauri();
    return invoke<ProjectDocument>("create_project", { name, schoolName, termName });
  },

  async loadProject(projectId: string): Promise<ProjectDocument> {
    ensureTauri();
    return invoke<ProjectDocument>("load_project", { projectId });
  },

  async saveProject(project: ProjectDocument): Promise<ProjectDocument> {
    ensureTauri();
    return invoke<ProjectDocument>("save_project", { project });
  },

  async deleteProject(projectId: string): Promise<void> {
    ensureTauri();
    return invoke<void>("delete_project", { projectId });
  },

  async duplicateProject(projectId: string, newName?: string): Promise<ProjectDocument> {
    ensureTauri();
    return invoke<ProjectDocument>("duplicate_project", { projectId, newName: newName ?? null });
  },

  async importProjectBackup(): Promise<ProjectDocument | null> {
    ensureTauri();
    const path = await open({
      filters: [{ name: "JSON", extensions: ["json"] }],
      multiple: false,
      directory: false,
      title: "导入项目备份",
    });
    if (!path || Array.isArray(path)) return null;
    return invoke<ProjectDocument>("import_project_backup", { path });
  },

  async exportProjectBackup(projectId: string, projectName: string): Promise<boolean> {
    ensureTauri();
    const path = await save({
      title: "导出项目备份",
      defaultPath: `${projectName}-backup.json`,
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (!path) return false;
    await invoke<void>("export_project_backup", { projectId, path });
    return true;
  },

  async importClassesFromWorkbook(file: File): Promise<ImportedClassesResult> {
    ensureTauri();
    const parsedRows = await readClassRows(file);
    return invoke<ImportedClassesResult>("import_classes_from_excel", { rows: parsedRows });
  },

  async generateSchedule(project: ProjectDocument, mode: "all" | "issues" = "all"): Promise<ProjectDocument> {
    ensureTauri();
    return invoke<ProjectDocument>("generate_schedule", { project, mode });
  },

  async validateSchedule(project: ProjectDocument): Promise<ScheduleData> {
    ensureTauri();
    return invoke<ScheduleData>("validate_schedule", { project });
  },

  async exportSchedule(
    project: ProjectDocument,
    exportType: ExportType,
    format: ExportFormat,
    targetId?: string,
    draftExport = false
  ): Promise<boolean> {
    ensureTauri();
    const extension = format === "excel" ? "xlsx" : "csv";
    const path = await save({
      title: "导出课表",
      defaultPath: `${project.meta.name.replace(/[<>:"/\\|?*]/g, "-")}-${({ master: "总课表", class: "班级课表", teacher: "教师课表", room: "教室课表" })[exportType]}${draftExport ? "-草稿" : ""}.${extension}`,
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
    });
    if (!path) return false;

    let workbookBase64: string | undefined;
    if (format === "excel") {
      const workbook = createTimetableWorkbook(project, exportType, targetId, draftExport);
      const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx", cellStyles: true, compression: true }) as ArrayBuffer;
      workbookBase64 = arrayBufferToBase64(buffer);
    }

    await invoke<void>("export_schedule", {
      request: {
        project,
        exportType,
        format,
        targetId: targetId ?? null,
        path,
        draftExport,
        workbookBase64,
      },
    });
    return true;
  },
};
