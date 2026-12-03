export interface TimeSlot {
  day: number;
  period: number;
}

export interface BreakTime {
  afterPeriod: number;
  duration: number;
  name: string;
}

export interface TimetableFormat {
  daysPerWeek: number;
  periodsPerDay: number;
  periodDuration: number;
  startTime: string;
  breakTimes: BreakTime[];
}

export interface ProjectMeta {
  id: string;
  name: string;
  schoolName: string;
  termName: string;
  status: string;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt?: number | null;
}

export interface Grade {
  id: string;
  name: string;
  order: number;
  description?: string | null;
}

export interface ClassInfo {
  id: string;
  gradeId: string;
  classNumber: number;
  name: string;
  studentCount: number;
  classTeacher?: string | null;
  description?: string | null;
}

export interface Subject {
  id: string;
  name: string;
  code: string;
  color: string;
  weeklyHoursDefault: number;
  requiresSpecialRoom: boolean;
}

export interface Teacher {
  id: string;
  name: string;
  subjectIds: string[];
  maxLessonsPerWeek: number;
  unavailableSlots: TimeSlot[];
}

export interface Room {
  id: string;
  name: string;
  roomType: string;
  capacity: number;
  unavailableSlots: TimeSlot[];
}

export interface Requirement {
  id: string;
  classId: string;
  subjectId: string;
  weeklyLessons: number;
  assignedTeacherId?: string | null;
  candidateTeacherIds: string[];
  preferredRoomType?: string | null;
  preferDoublePeriods: boolean;
}

export interface Lesson {
  id: string;
  requirementId: string;
  classId: string;
  subjectId: string;
  teacherId: string;
  roomId: string;
  day: number;
  period: number;
  duration: number;
  locked?: boolean;
}

export interface ScheduleConflict {
  severity: string;
  kind: string;
  message: string;
  lessonIds: string[];
}

export interface UnscheduledRequirement {
  requirementId: string;
  classId: string;
  subjectId: string;
  remainingLessons: number;
  reason: string;
}

export interface ScheduleGenerationInfo {
  generatedAt?: number | null;
  strategy: string;
  totalRequirements: number;
  scheduledLessons: number;
  unscheduledCount: number;
}

export interface ScheduleData {
  lessons: Lesson[];
  conflicts: ScheduleConflict[];
  warnings: string[];
  unscheduled: UnscheduledRequirement[];
  generationInfo: ScheduleGenerationInfo;
}

export interface ExportSettings {
  includeEmptySlots: boolean;
  defaultFormat: string;
}

export interface ProjectDocument {
  meta: ProjectMeta;
  format: TimetableFormat;
  grades: Grade[];
  classes: ClassInfo[];
  subjects: Subject[];
  teachers: Teacher[];
  rooms: Room[];
  requirements: Requirement[];
  schedule: ScheduleData;
  exportSettings: ExportSettings;
}

export interface ProjectSummary {
  id: string;
  name: string;
  schoolName: string;
  termName: string;
  status: string;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt?: number | null;
  progressPercent: number;
  healthStatus: string;
  gradeCount: number;
  classCount: number;
  subjectCount: number;
  teacherCount: number;
  roomCount: number;
  requirementCount: number;
  lessonCount: number;
  unscheduledCount: number;
  conflictCount: number;
}

export interface ImportedClassRow {
  grade: string;
  classNumber: number;
  className: string;
  studentCount: number;
  classTeacher?: string;
  description?: string;
}

export interface ImportedClassesResult {
  grades: Grade[];
  classes: ClassInfo[];
}

export type ExportType = "class" | "teacher" | "room" | "master";
export type ExportFormat = "csv" | "excel";

export const STEP_TITLES = [
  "项目基础信息",
  "课表格式",
  "年级与班级",
  "科目、教师、教室",
  "课程需求",
  "自动排课与冲突",
  "课表查看与导出",
] as const;

export const ROOM_TYPES = ["普通教室", "实验室", "机房", "美术教室", "音乐教室", "体育馆"] as const;

export const SUBJECT_COLORS = [
  "#1677ff",
  "#13c2c2",
  "#52c41a",
  "#fa8c16",
  "#eb2f96",
  "#722ed1",
  "#fa541c",
];

export function createEmptyProject(): ProjectDocument {
  return {
    meta: {
      id: "",
      name: "",
      schoolName: "",
      termName: "",
      status: "draft",
      createdAt: 0,
      updatedAt: 0,
      lastOpenedAt: null,
    },
    format: {
      daysPerWeek: 5,
      periodsPerDay: 8,
      periodDuration: 45,
      startTime: "08:00",
      breakTimes: [],
    },
    grades: [],
    classes: [],
    subjects: [],
    teachers: [],
    rooms: [],
    requirements: [],
    schedule: {
      lessons: [],
      conflicts: [],
      warnings: [],
      unscheduled: [],
      generationInfo: {
        generatedAt: null,
        strategy: "constraint-first-greedy",
        totalRequirements: 0,
        scheduledLessons: 0,
        unscheduledCount: 0,
      },
    },
    exportSettings: {
      includeEmptySlots: true,
      defaultFormat: "excel",
    },
  };
}

export function buildTimeSlotOptions(format: TimetableFormat): Array<{ label: string; value: string }> {
  const options: Array<{ label: string; value: string }> = [];
  for (let day = 1; day <= format.daysPerWeek; day += 1) {
    for (let period = 1; period <= format.periodsPerDay; period += 1) {
      options.push({
        label: `${dayLabel(day)} 第${period}节`,
        value: `${day}-${period}`,
      });
    }
  }
  return options;
}

export function parseTimeSlotValues(values: string[] = []): TimeSlot[] {
  return values
    .map((value) => value.split("-").map(Number))
    .filter(([day, period]) => Number.isFinite(day) && Number.isFinite(period))
    .map(([day, period]) => ({ day, period }));
}

export function stringifyTimeSlots(slots: TimeSlot[]): string[] {
  return slots.map((slot) => `${slot.day}-${slot.period}`);
}

export function dayLabel(day: number): string {
  return ["周一", "周二", "周三", "周四", "周五", "周六", "周日"][day - 1] ?? `第${day}天`;
}

export function progressForStep(project: ProjectDocument, step: number): boolean {
  switch (step) {
    case 0:
      return Boolean(project.meta.name && project.meta.schoolName && project.meta.termName);
    case 1:
      return project.format.daysPerWeek >= 5 && project.format.periodsPerDay >= 1;
    case 2:
      return project.grades.length > 0 && project.classes.length > 0;
    case 3:
      return project.subjects.length > 0 && project.teachers.length > 0 && project.rooms.length > 0;
    case 4:
      return project.requirements.length > 0;
    case 5:
      return project.schedule.lessons.length > 0 || project.schedule.unscheduled.length > 0;
    case 6:
      return project.schedule.lessons.length > 0;
    default:
      return false;
  }
}

export function formatDateTime(value?: number | null): string {
  if (!value) return "未记录";
  return new Date(value).toLocaleString();
}

export function getHealthColor(healthStatus: string): "green" | "orange" | "red" | "default" {
  if (healthStatus === "healthy") return "green";
  if (healthStatus === "warning") return "orange";
  if (healthStatus === "error") return "red";
  return "default";
}

export function buildLessonMap(lessons: Lesson[]): Record<string, Lesson[]> {
  return lessons.reduce<Record<string, Lesson[]>>((acc, lesson) => {
    for (let offset = 0; offset < lesson.duration; offset += 1) {
      const key = `${lesson.day}-${lesson.period + offset}`;
      acc[key] = acc[key] || [];
      acc[key].push(lesson);
    }
    return acc;
  }, {});
}
