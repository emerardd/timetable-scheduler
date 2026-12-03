import * as XLSX from "xlsx";
import { ImportedClassRow, ProjectDocument, Requirement, ROOM_TYPES, Teacher } from "../types";

const classHeaders = ["年级", "班号", "班级名称", "学生人数", "班主任", "备注"];
const teacherHeaders = ["姓名", "科目代码", "周课时上限"];
const requirementHeaders = ["年级", "班号", "科目代码", "每周课时", "指定教师", "教室类型", "优先连排"];

export function downloadImportTemplate(kind: "classes" | "teachers" | "requirements") {
  const templates = {
    classes: { name: "班级", headers: classHeaders, example: ["高一", 1, "高一(1)班", 45, "张老师", ""] },
    teachers: { name: "教师", headers: teacherHeaders, example: ["张老师", "MATH,PHY", 20] },
    requirements: { name: "课程需求", headers: requirementHeaders, example: ["高一", 1, "MATH", 5, "张老师", "普通教室", "否"] },
  };
  const { name, headers, example } = templates[kind];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([headers, example]), name);
  XLSX.writeFile(workbook, `${name}导入模板.xlsx`);
}

export function readClassRows(file: File): Promise<ImportedClassRow[]> {
  return readRows(file, classHeaders.slice(0, 4), (read, seen) => {
    const grade = required(read("年级"), "年级");
    const classNumber = integer(read("班号"), "班号", 65535);
    const className = required(read("班级名称"), "班级名称");
    const studentCount = integer(read("学生人数"), "学生人数", 65535);
    unique(seen, JSON.stringify([grade, classNumber]), `${grade} ${classNumber}班`);
    return { grade, classNumber, className, studentCount, classTeacher: read("班主任"), description: read("备注") };
  });
}

export function readTeacherRows(file: File, project: ProjectDocument) {
  return readRows(file, teacherHeaders, (read, seen): Pick<Teacher, "name" | "subjectIds" | "maxLessonsPerWeek"> => {
    const name = required(read("姓名"), "姓名");
    const codes = required(read("科目代码"), "科目代码").split(/[,，、]/).map((code) => code.trim()).filter(Boolean);
    if (!codes.length) throw new Error("请填写至少一个科目代码");
    const subjectIds = [...new Set(codes.map((code) => findOne(project.subjects, (item) => item.code === code, `科目代码 ${code}`).id))];
    const maxLessonsPerWeek = integer(read("周课时上限"), "周课时上限", 65535);
    if (project.teachers.filter((item) => item.name === name).length > 1) {
      throw new Error(`有多位名为“${name}”的教师，请在教师页面手动编辑`);
    }
    unique(seen, name, name);
    return { name, subjectIds, maxLessonsPerWeek };
  });
}

export function readRequirementRows(file: File, project: ProjectDocument) {
  return readRows(file, requirementHeaders.slice(0, 4), (read, seen): Omit<Requirement, "id" | "candidateTeacherIds"> => {
    const grade = findOne(project.grades, (item) => item.name === read("年级"), `年级 ${read("年级")}`);
    const number = integer(read("班号"), "班号", 65535);
    const classInfo = findOne(project.classes, (item) => item.gradeId === grade.id && item.classNumber === number, `${grade.name} ${number}班`);
    const code = required(read("科目代码"), "科目代码");
    const subject = findOne(project.subjects, (item) => item.code === code, `科目代码 ${code}`);
    const teacherName = read("指定教师");
    const assignedTeacherId = teacherName ? findOne(project.teachers, (item) => item.name === teacherName, `教师 ${teacherName}`).id : null;
    const preferredRoomType = read("教室类型") || null;
    if (preferredRoomType && !ROOM_TYPES.some((type) => type === preferredRoomType)) {
      throw new Error(`教室类型“${preferredRoomType}”无效`);
    }
    const weeks = integer(read("每周课时"), "每周课时", project.format.daysPerWeek * project.format.periodsPerDay);
    const double = read("优先连排");
    if (double && double !== "是" && double !== "否") throw new Error("优先连排请填写“是”或“否”");
    const label = `${classInfo.name} / ${subject.name}`;
    if (project.requirements.filter((item) => item.classId === classInfo.id && item.subjectId === subject.id).length > 1) {
      throw new Error(`${label}已有多条需求，请在课程需求页面手动编辑`);
    }
    unique(seen, JSON.stringify([classInfo.id, subject.id]), label);
    return {
      classId: classInfo.id,
      subjectId: subject.id,
      assignedTeacherId,
      preferredRoomType,
      weeklyLessons: weeks,
      preferDoublePeriods: double === "是",
    };
  });
}

async function readRows<T>(file: File, headers: string[], parse: (read: (key: string) => string, seen: Set<string>) => T) {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet?.["!ref"]) throw new Error("第一个工作表没有可导入的数据");
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: true, defval: "" });
  const [header, ...data] = rows;
  const columns = header.map(cellText);
  for (const key of headers) {
    if (columns.indexOf(key) < 0) throw new Error(`缺少“${key}”列，请使用导入模板`);
    if (columns.indexOf(key) !== columns.lastIndexOf(key)) throw new Error(`“${key}”列重复`);
  }
  const output: T[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const [index, row] of data.entries()) {
    if (!row.some(cellText)) continue;
    try {
      output.push(parse((key) => cellText(row[columns.indexOf(key)]), seen));
    } catch (error) {
      problems.push(`第 ${range.s.r + index + 2} 行：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (problems.length) {
    const extra = problems.length > 8 ? `\n另有 ${problems.length - 8} 行有误` : "";
    throw new Error(problems.slice(0, 8).join("\n") + extra);
  }
  if (!output.length) throw new Error("表头下方没有可导入的数据");
  return output;
}

function cellText(value: unknown): string {
  return String(value ?? "").trim();
}

function required(value: string, name: string): string {
  if (!value) throw new Error(`请填写${name}`);
  return value;
}

function integer(value: string, name: string, max: number): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > max) {
    throw new Error(`${name}必须是 1 到 ${max} 之间的整数`);
  }
  return number;
}

function findOne<T>(entries: T[], matches: (entry: T) => boolean, label: string): T {
  const found = entries.filter(matches);
  if (found.length !== 1) throw new Error(found.length ? `“${label}”有重名记录` : `找不到“${label}”`);
  return found[0];
}

function unique(seen: Set<string>, key: string, label: string) {
  if (seen.has(key)) throw new Error(`“${label}”重复`);
  seen.add(key);
}
