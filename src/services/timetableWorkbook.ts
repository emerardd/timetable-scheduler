import * as XLSX from "xlsx";
import { buildLessonMap, dayLabel, ExportType, Lesson, ProjectDocument, TimetableFormat } from "../types";

export function periodTime(format: TimetableFormat, period: number): string {
  const [hour, minute] = format.startTime.split(":").map(Number);
  const start = hour * 60 + minute + (period - 1) * format.periodDuration +
    format.breakTimes.reduce((total, item) => total + (item.afterPeriod < period ? item.duration : 0), 0);
  const clock = (minutes: number) =>
    [Math.floor(minutes / 60) % 24, minutes % 60].map((value) => String(value).padStart(2, "0")).join(":");
  return `${clock(start)}–${clock(start + format.periodDuration)}`;
}

export function createTimetableWorkbook(project: ProjectDocument, view: ExportType, targetId?: string, draftExport = false) {
  const workbook = XLSX.utils.book_new();
  const classes = new Map(project.classes.map((item) => [item.id, item.name]));
  const subjects = new Map(project.subjects.map((item) => [item.id, item.name]));
  const teachers = new Map(project.teachers.map((item) => [item.id, item.name]));
  const rooms = new Map(project.rooms.map((item) => [item.id, item.name]));
  const entity = view === "master" ? "class" : view;
  const targets = { class: classes, teacher: teachers, room: rooms }[entity];
  const entityLabels = { class: "班级", teacher: "教师", room: "教室" };
  const targetOf = (lesson: Lesson) => ({ class: lesson.classId, teacher: lesson.teacherId, room: lesson.roomId })[entity];
  const allLessons = project.schedule.lessons
    .filter((lesson) => !targetId || targetOf(lesson) === targetId)
    .sort((a, b) => a.day - b.day || a.period - b.period || a.classId.localeCompare(b.classId));
  const grouped = new Map<string, Lesson[]>();
  for (const lesson of allLessons) {
    const id = targetOf(lesson);
    const lessons = grouped.get(id) ?? [];
    lessons.push(lesson);
    grouped.set(id, lessons);
  }
  const targetEntries = [...targets].filter(([id]) => !targetId || id === targetId);
  const days = Array.from({ length: project.format.daysPerWeek }, (_, index) => index + 1);

  if (view === "master" && targetEntries.length) {
    const overview: Array<Array<string | number>> = [["班级", ...days.map(dayLabel), "周课时"]];
    for (const [id, name] of targetEntries) {
      const counts = days.map((day) =>
        (grouped.get(id) ?? []).reduce((sum, lesson) => sum + (lesson.day === day ? lesson.duration : 0), 0));
      overview.push([name, ...counts, counts.reduce((sum, count) => sum + count, 0)]);
    }
    appendSheet(workbook, draftExport ? "全校总览（草稿）" : "全校总览", overview);
  }

  for (const [id, name] of targetEntries) {
    const lessons = grouped.get(id) ?? [];
    const slots = buildLessonMap(lessons);
    const rows = [
      [`${name}周课表${draftExport ? "（草稿）" : ""}`],
      [[project.meta.schoolName, project.meta.termName].filter(Boolean).join(" · ")],
      ["节次", "时间", ...days.map(dayLabel)],
    ];
    for (let period = 1; period <= project.format.periodsPerDay; period += 1) {
      const cells = days.map((day) => (slots[`${day}-${period}`] ?? []).map((lesson) => {
        const details = [subjects.get(lesson.subjectId)];
        if (entity !== "class") details.push(classes.get(lesson.classId));
        if (entity !== "teacher") details.push(teachers.get(lesson.teacherId));
        if (entity !== "room") details.push(rooms.get(lesson.roomId));
        return details.filter(Boolean).join(" / ");
      }).join("；"));
      if (project.exportSettings.includeEmptySlots || cells.some(Boolean)) {
        rows.push([`第${period}节`, periodTime(project.format, period), ...cells]);
      }
    }
    appendSheet(workbook, `${entityLabels[entity]}-${name}`, rows, days.length + 2);
  }

  const details: Array<Array<string | number>> = [["班级", "科目", "教师", "教室", "星期", "节次", "课时"]];
  if (draftExport) details[0].push("课表状态");
  for (const lesson of allLessons) {
    const row = [
      classes.get(lesson.classId) ?? lesson.classId,
      subjects.get(lesson.subjectId) ?? lesson.subjectId,
      teachers.get(lesson.teacherId) ?? lesson.teacherId,
      rooms.get(lesson.roomId) ?? lesson.roomId,
      dayLabel(lesson.day),
      lesson.period,
      lesson.duration,
    ];
    if (draftExport) row.push("草稿");
    details.push(row);
  }
  appendSheet(workbook, "课程明细", details);
  return workbook;
}

function appendSheet(workbook: XLSX.WorkBook, name: string, rows: Array<Array<string | number>>, titleWidth = 0) {
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  const sizedRows = titleWidth ? rows.slice(2) : rows;
  const widths: number[] = [];
  for (const row of sizedRows) {
    row.forEach((value, index) => {
      const width = Array.from(String(value)).reduce((sum, character) => sum + (character.charCodeAt(0) > 127 ? 2 : 1), 2);
      widths[index] = Math.max(widths[index] ?? 10, Math.min(width, 60));
    });
  }
  worksheet["!cols"] = widths.map((wch) => ({ wch }));
  if (titleWidth) {
    worksheet["!merges"] = [0, 1].map((row) => ({ s: { r: row, c: 0 }, e: { r: row, c: titleWidth - 1 } }));
  }
  const base = name.replace(/[\\/?:*\[\]'\u0000-\u001f]/g, " ").trim() || "课表";
  let sheetName = base.slice(0, 31);
  let number = 2;
  while (workbook.SheetNames.some((existing) => existing.toLowerCase() === sheetName.toLowerCase())) {
    const suffix = ` (${number++})`;
    sheetName = base.slice(0, 31 - suffix.length) + suffix;
  }
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
}
