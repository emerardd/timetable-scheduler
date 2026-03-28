import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import * as XLSX from "xlsx";
import {
  ExportFormat,
  ExportType,
  ImportedClassRow,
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

  async exportProjectBackup(projectId: string, projectName: string): Promise<void> {
    ensureTauri();
    const path = await save({
      title: "导出项目备份",
      defaultPath: `${projectName}-backup.json`,
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (!path) return;
    await invoke<void>("export_project_backup", { projectId, path });
  },

  async importClassesFromWorkbook(file: File): Promise<ImportedClassesResult> {
    const data = await file.arrayBuffer();
    const workbook = XLSX.read(data, { type: "array" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<(string | number | undefined)[]>(sheet, { header: 1 });
    const parsedRows: ImportedClassRow[] = rows
      .slice(1)
      .map((row) => ({
        grade: String(row[0] ?? "").trim(),
        classNumber: Number(row[1] ?? 0) || 1,
        className: String(row[2] ?? "").trim(),
        studentCount: Number(row[3] ?? 0) || 40,
        classTeacher: row[4] ? String(row[4]).trim() : undefined,
        description: row[5] ? String(row[5]).trim() : undefined,
      }))
      .filter((row) => row.grade && row.className);

    ensureTauri();
    return invoke<ImportedClassesResult>("import_classes_from_excel", { rows: parsedRows });
  },

  downloadClassTemplate() {
    const worksheet = XLSX.utils.aoa_to_sheet([
      ["年级", "班号", "班级名称", "学生人数", "班主任", "备注"],
      ["高一", 1, "高一(1)班", 45, "张老师", "重点班"],
      ["高一", 2, "高一(2)班", 42, "李老师", ""],
      ["高二", 1, "高二(1)班", 40, "王老师", "理科班"],
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "班级模板");
    XLSX.writeFile(workbook, "班级导入模板.xlsx");
  },

  async generateSchedule(project: ProjectDocument): Promise<ProjectDocument> {
    ensureTauri();
    return invoke<ProjectDocument>("generate_schedule", { project });
  },

  async validateSchedule(project: ProjectDocument): Promise<ScheduleData> {
    ensureTauri();
    return invoke<ScheduleData>("validate_schedule", { project });
  },

  async exportSchedule(
    project: ProjectDocument,
    exportType: ExportType,
    format: ExportFormat,
    targetId?: string
  ): Promise<void> {
    ensureTauri();
    const extension = format === "excel" ? "xlsx" : "csv";
    const path = await save({
      title: "导出课表",
      defaultPath: `${project.meta.name}-${exportType}.${extension}`,
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
    });
    if (!path) return;

    let workbookBase64: string | undefined;
    if (format === "excel") {
      const filteredLessons = project.schedule.lessons.filter((lesson) => {
        if (exportType === "class" && targetId) return lesson.classId === targetId;
        if (exportType === "teacher" && targetId) return lesson.teacherId === targetId;
        if (exportType === "room" && targetId) return lesson.roomId === targetId;
        return true;
      });
      const rows = filteredLessons.map((lesson) => {
        const classInfo = project.classes.find((item) => item.id === lesson.classId);
        const subject = project.subjects.find((item) => item.id === lesson.subjectId);
        const teacher = project.teachers.find((item) => item.id === lesson.teacherId);
        const room = project.rooms.find((item) => item.id === lesson.roomId);
        return {
          班级: classInfo?.name ?? lesson.classId,
          科目: subject?.name ?? lesson.subjectId,
          教师: teacher?.name ?? lesson.teacherId,
          教室: room?.name ?? lesson.roomId,
          星期: lesson.day,
          节次: lesson.period,
          时长: lesson.duration,
        };
      });
      const worksheet = XLSX.utils.json_to_sheet(rows);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "课表");
      const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
      workbookBase64 = arrayBufferToBase64(buffer);
    }

    await invoke<void>("export_schedule", {
      request: {
        project,
        exportType,
        format,
        targetId: targetId ?? null,
        path,
        includeEmptySlots: project.exportSettings.includeEmptySlots,
        workbookBase64,
      },
    });
  },
};
