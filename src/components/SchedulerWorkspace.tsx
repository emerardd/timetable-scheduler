import { useEffect, useMemo, useRef, useState } from "react";
import {
  App as AntdApp,
  Button,
  Form,
  Modal,
  Segmented,
  Select,
  Space,
} from "antd";
import {
  ArrowLeftOutlined,
  AppstoreOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  DatabaseOutlined,
  DownloadOutlined,
  FileTextOutlined,
  RightOutlined,
  TeamOutlined,
  UnorderedListOutlined,
  SaveOutlined,
} from "@ant-design/icons";
import { v4 as uuidv4 } from "uuid";
import { markScheduleDirty, ProjectSettings, type ImportKind } from "./ProjectSettings";
import { projectService } from "../services/projectService";
import { getAssignmentChanges, getViewTargets, TimetableWorkbench, type SchedulePreview, type TimetableView } from "./TimetableWorkbench";
import { readRequirementRows, readTeacherRows } from "../services/workbookImport";
import {
  ExportFormat,
  Lesson,
  ProjectDocument,
  ScheduleData,
  buildTimeSlotOptions,
  dayLabel,
  parseTimeSlotValues,
  stringifyTimeSlots,
} from "../types";

const navigation = [
  { id: "workbench", label: "课表工作台", icon: <AppstoreOutlined /> },
  { id: "info", label: "学期信息", icon: <FileTextOutlined /> },
  { id: "time", label: "节次与时段", icon: <ClockCircleOutlined /> },
  { id: "classes", label: "年级与班级", icon: <TeamOutlined /> },
  { id: "resources", label: "科目、教师与教室", icon: <DatabaseOutlined /> },
  { id: "requirements", label: "课程需求", icon: <UnorderedListOutlined /> },
] as const;

type Section = typeof navigation[number]["id"];

interface SchedulerWorkspaceProps {
  project: ProjectDocument;
  onBack: () => void;
  onProjectUpdated: (project: ProjectDocument) => Promise<void>;
}

function cloneProject<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export default function SchedulerWorkspace({
  project,
  onBack,
  onProjectUpdated,
}: SchedulerWorkspaceProps) {
  const { message, modal } = AntdApp.useApp();
  const [draft, setDraft] = useState<ProjectDocument>(project);
  const [section, setSection] = useState<Section>("workbench");
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [timetableView, setTimetableView] = useState<TimetableView>({ type: "class", targetId: project.classes[0]?.id });
  const [preview, setPreview] = useState<SchedulePreview | null>(null);
  const [undoSchedule, setUndoSchedule] = useState<ScheduleData>();
  const [adjustmentOpen, setAdjustmentOpen] = useState(false);
  const [availabilityId, setAvailabilityId] = useState<string>();
  const [availabilitySlots, setAvailabilitySlots] = useState<string[]>([]);
  const [selectedLessonId, setSelectedLessonId] = useState<string>();
  const [adjustTargetDay, setAdjustTargetDay] = useState<number>(1);
  const [adjustTargetPeriod, setAdjustTargetPeriod] = useState<number>(1);
  const [adjustMode, setAdjustMode] = useState<"move" | "swap">("move");
  const [swapLessonId, setSwapLessonId] = useState<string>();
  const operationInProgress = useRef(false);
  const saveInProgress = useRef(false);
  const [manualLessonForm] = Form.useForm<{ requirementId: string; teacherId: string; roomId: string; slot: string; duration: number }>();
  const [manualLessonOpen, setManualLessonOpen] = useState(false);
  useEffect(() => {
    setDraft(project);
  }, [project]);

  const slotOptions = useMemo(() => buildTimeSlotOptions(draft.format), [draft.format]);
  const selectedLesson = draft.schedule.lessons.find((lesson) => lesson.id === selectedLessonId);
  const availabilityTeacher = draft.teachers.find((teacher) => teacher.id === availabilityId);
  const lessonOptions = useMemo(() => draft.schedule.lessons.map((lesson) => {
    const className = draft.classes.find((item) => item.id === lesson.classId)?.name ?? lesson.classId;
    const subjectName = draft.subjects.find((item) => item.id === lesson.subjectId)?.name ?? lesson.subjectId;
    const time = dayLabel(lesson.day) + " 第" + lesson.period + "节";
    return { value: lesson.id, label: [className, subjectName, time, lesson.locked ? "已锁定" : ""].filter(Boolean).join(" / "), locked: lesson.locked };
  }), [draft.schedule.lessons, draft.classes, draft.subjects]);

  const persistProject = async (nextProject: ProjectDocument, successText = "项目已保存") => {
    if (saveInProgress.current) return null;
    saveInProgress.current = true;
    setSaving(true);
    try {
      const saved = await projectService.saveProject(nextProject);
      setDraft(saved);
      await onProjectUpdated(saved);
      message.success(successText);
      return saved;
    } catch (error) {
      message.error(`保存失败: ${String(error)}`);
      return null;
    } finally {
      saveInProgress.current = false;
      setSaving(false);
    }
  };

  const updateDraft = (updater: (current: ProjectDocument) => ProjectDocument) => {
    if (operationInProgress.current || saveInProgress.current) return;
    setUndoSchedule(undefined);
    setDraft((current) => updater(cloneProject(current)));
  };

  const changeSection = async (next: Section) => {
    if (operationInProgress.current || saveInProgress.current || preview || next === section) return;
    if (draft === project || await persistProject(draft)) setSection(next);
  };

  const nextSection = (): Section => {
    const currentIndex = navigation.findIndex((item) => item.id === section);
    return navigation[currentIndex + 1]?.id ?? "workbench";
  };

  const firstMissingSection = (): Section => {
    if (!draft.classes.length) return "classes";
    if (!draft.teachers.length || !draft.rooms.length || !draft.subjects.length) return "resources";
    return "requirements";
  };

  const changeView = (view: TimetableView) => {
    setTimetableView(view);
    setSelectedLessonId(undefined);
  };

  const selectLesson = (lesson: Lesson) => {
    setSelectedLessonId(lesson.id);
    setSwapLessonId(undefined);
    setAdjustTargetDay(lesson.day);
    setAdjustTargetPeriod(lesson.period);
    setAdjustMode("move");
  };

  const locateLesson = (id: string) => {
    const source = preview?.project ?? draft;
    const lesson = source.schedule.lessons.find((item) => item.id === id) ?? draft.schedule.lessons.find((item) => item.id === id);
    if (!lesson) return;
    setTimetableView({ type: "class", targetId: lesson.classId });
    selectLesson(lesson);
    requestAnimationFrame(() => document.getElementById(`lesson-${id}`)?.scrollIntoView({ block: "nearest", inline: "nearest" }));
  };

  const handleGenerateSchedule = async (mode: SchedulePreview["mode"]) => {
    if (operationInProgress.current || saveInProgress.current || preview) return;
    operationInProgress.current = true;
    setRunning(true);
    try {
      const generated = await projectService.generateSchedule(draft, mode);
      setPreview({ project: generated, mode, ...getAssignmentChanges(draft.schedule.lessons, generated.schedule.lessons) });
      setSelectedLessonId(undefined);
    } catch (error) {
      message.error(`自动排课失败: ${String(error)}`);
    } finally {
      operationInProgress.current = false;
      setRunning(false);
    }
  };

  const applyPreview = async () => {
    if (!preview || operationInProgress.current || saveInProgress.current) return;
    const previous = draft.schedule;
    if (await persistProject(preview.project, "排课方案已应用")) {
      setUndoSchedule(previous);
      setPreview(null);
      setSelectedLessonId(undefined);
    }
  };

  const restoreSchedule = async () => {
    if (!undoSchedule || preview || operationInProgress.current || saveInProgress.current) return;
    if (await persistProject({ ...draft, schedule: undoSchedule }, "已恢复应用前的课表")) {
      setUndoSchedule(undefined);
      setSelectedLessonId(undefined);
    }
  };

  const applyManualAdjustment = async () => {
    if (operationInProgress.current || saving || !selectedLesson || selectedLesson.locked) {
      return;
    }
    const updated = cloneProject(draft);
    const sourceLesson = updated.schedule.lessons.find((item) => item.id === selectedLessonId);
    if (!sourceLesson) {
      message.warning("未找到要调整的课程");
      return;
    }
    if (adjustMode === "swap") {
      const targetLesson = updated.schedule.lessons.find(
        (item) => item.id === swapLessonId && item.id !== sourceLesson.id && !item.locked
      );
      if (!targetLesson) {
        message.warning("请选择要互换的另一节未锁定课程");
        return;
      }
      const previousDay = sourceLesson.day;
      const previousPeriod = sourceLesson.period;
      sourceLesson.day = targetLesson.day;
      sourceLesson.period = targetLesson.period;
      targetLesson.day = previousDay;
      targetLesson.period = previousPeriod;
    } else {
      sourceLesson.day = adjustTargetDay;
      sourceLesson.period = adjustTargetPeriod;
    }

    if (await saveManualSchedule(updated.schedule.lessons, "已应用手动调整并保存")) setAdjustmentOpen(false);
  };

  const saveManualSchedule = async (lessons: Lesson[], successText: string) => {
    if (operationInProgress.current || saveInProgress.current) return false;
    operationInProgress.current = true;
    setRunning(true);
    try {
      const updated = { ...draft, schedule: { ...draft.schedule, lessons } };
      const [original, schedule] = await Promise.all([
        projectService.validateSchedule(draft),
        projectService.validateSchedule(updated),
      ]);
      const sameConflict = (old: ScheduleData["conflicts"][number], current: ScheduleData["conflicts"][number]) =>
        old.kind === current.kind && old.message === current.message &&
        current.lessonIds.every((id) => old.lessonIds.includes(id));
      const introduced = schedule.conflicts.find((conflict) => !original.conflicts.some((old) => sameConflict(old, conflict)));
      if (introduced) {
        message.error(introduced.message);
        return false;
      }
      const saved = await persistProject({ ...updated, schedule }, successText);
      if (saved) setUndoSchedule(undefined);
      return Boolean(saved);
    } catch (error) {
      message.error(`手动调整失败: ${String(error)}`);
      return false;
    } finally {
      operationInProgress.current = false;
      setRunning(false);
    }
  };

  const openManualLesson = (requirementId?: string) => {
    manualLessonForm.resetFields();
    manualLessonForm.setFieldsValue({ requirementId, duration: 1 });
    setManualLessonOpen(true);
  };

  const addManualLesson = async (values: { requirementId: string; teacherId: string; roomId: string; slot: string; duration: number }) => {
    const requirement = draft.requirements.find((item) => item.id === values.requirementId);
    if (!requirement) return;
    const { day, period } = parseTimeSlotValues([values.slot])[0];
    const lesson: Lesson = {
      id: uuidv4(),
      requirementId: requirement.id,
      classId: requirement.classId,
      subjectId: requirement.subjectId,
      teacherId: values.teacherId,
      roomId: values.roomId,
      day,
      period,
      duration: values.duration,
    };
    if (await saveManualSchedule([...draft.schedule.lessons, lesson], "课程已排入并保存")) {
      setManualLessonOpen(false);
      locateNewLesson(lesson);
    }
  };

  const locateNewLesson = (lesson: Lesson) => {
    setTimetableView({ type: "class", targetId: lesson.classId });
    selectLesson(lesson);
  };

  const removeSelectedLesson = () => {
    if (!selectedLesson || selectedLesson.locked) return;
    modal.confirm({
      title: "将这节课移回未排课程？",
      okText: "移回未排",
      cancelText: "取消",
      onOk: async () => {
        if (await saveManualSchedule(
          draft.schedule.lessons.filter((lesson) => lesson.id !== selectedLesson.id), "课程已移回未排并保存"
        )) {
          setSelectedLessonId(undefined);
          setAdjustmentOpen(false);
        }
      },
    });
  };

  const toggleLessonLock = async () => {
    if (!selectedLesson || operationInProgress.current || saving) return;
    const lessons = draft.schedule.lessons.map((lesson) =>
      lesson.id === selectedLesson.id ? { ...lesson, locked: !lesson.locked } : lesson
    );
    if (await persistProject(
      { ...draft, schedule: { ...draft.schedule, lessons } },
      selectedLesson.locked ? "课程已解锁" : "课程已锁定"
    )) setUndoSchedule(undefined);
  };

  const openAvailability = (teacherId: string) => {
    const teacher = draft.teachers.find((item) => item.id === teacherId);
    if (!teacher) return;
    setAvailabilitySlots(stringifyTimeSlots(teacher.unavailableSlots));
    setAvailabilityId(teacherId);
  };

  const saveAvailability = async () => {
    if (!availabilityTeacher || preview || operationInProgress.current || saveInProgress.current) return;
    const teachers = draft.teachers.map((teacher) => teacher.id === availabilityTeacher.id
      ? { ...teacher, unavailableSlots: parseTimeSlotValues(availabilitySlots) }
      : teacher);
    if (await persistProject({ ...draft, teachers }, "已保存教师禁排并检查课表")) {
      setUndoSchedule(undefined);
      setAvailabilityId(undefined);
    }
  };

  const importWorkbook = async (kind: ImportKind, file: File) => {
    if (operationInProgress.current || saveInProgress.current) return;
    operationInProgress.current = true;
    setRunning(true);
    try {
      const updated = cloneProject(draft);
      let count: number;
      if (kind === "classes") {
        const imported = await projectService.importClassesFromWorkbook(file);
        const gradeIds = new Map<string, string>();
        for (const grade of imported.grades) {
          const matches = updated.grades.filter((item) => item.name === grade.name);
          if (matches.length > 1) throw new Error(`年级“${grade.name}”有重名记录，请先核对`);
          const existing = matches[0];
          if (!existing) {
            updated.grades.push({ ...grade, order: Math.max(0, ...updated.grades.map((item) => item.order)) + 1 });
          }
          gradeIds.set(grade.id, existing?.id ?? grade.id);
        }
        for (const item of imported.classes) {
          const gradeId = gradeIds.get(item.gradeId) ?? item.gradeId;
          const matches = updated.classes.filter((entry) => entry.gradeId === gradeId && entry.classNumber === item.classNumber);
          if (matches.length > 1) throw new Error(`班级“${item.name}”有重复班号，请先核对`);
          const existing = matches[0];
          if (existing) Object.assign(existing, item, { id: existing.id, gradeId });
          else updated.classes.push({ ...item, gradeId });
        }
        count = imported.classes.length;
      } else if (kind === "teachers") {
        const rows = await readTeacherRows(file, draft);
        for (const row of rows) {
          const existing = updated.teachers.find((item) => item.name === row.name);
          if (existing) Object.assign(existing, row);
          else updated.teachers.push({ ...row, id: uuidv4(), unavailableSlots: [] });
        }
        count = rows.length;
      } else {
        const rows = await readRequirementRows(file, draft);
        for (const row of rows) {
          const existing = updated.requirements.find((item) => item.classId === row.classId && item.subjectId === row.subjectId);
          if (existing) Object.assign(existing, row);
          else updated.requirements.push({ ...row, id: uuidv4(), candidateTeacherIds: [] });
        }
        count = rows.length;
      }
      if (await persistProject(markScheduleDirty(updated), `已导入并保存 ${count} 条记录`)) setUndoSchedule(undefined);
    } catch (error) {
      modal.error({
        title: "Excel 导入失败",
        content: <div style={{ whiteSpace: "pre-wrap" }}>{error instanceof Error ? error.message : String(error)}</div>,
      });
    } finally {
      operationInProgress.current = false;
      setRunning(false);
    }
  };

  const exportTimetable = async (format: ExportFormat) => {
    if (operationInProgress.current || saveInProgress.current) return;
    operationInProgress.current = true;
    setRunning(true);
    try {
      const schedule = await projectService.validateSchedule(draft);
      if (!schedule.lessons.length) {
        message.warning("课表还没有已排课程");
        return;
      }
      const draftExport = Boolean(schedule.conflicts.length || schedule.unscheduled.length);
      if (draftExport && !await modal.confirm({
          title: "导出课表草稿？",
          content: `还有 ${schedule.conflicts.length} 项硬冲突、${schedule.unscheduled.reduce((sum, item) => sum + item.remainingLessons, 0)} 节未排课时。导出的文件会标注“草稿”。`,
          okText: "导出草稿",
          cancelText: "取消",
      })) return;
      const targets = getViewTargets(draft, timetableView.type);
      const targetId = targets.find((item) => item.id === timetableView.targetId)?.id ?? targets[0]?.id;
      if (await projectService.exportSchedule({ ...draft, schedule }, timetableView.type, format, targetId, draftExport)) {
        message.success("课表已导出");
      }
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error));
    } finally {
      operationInProgress.current = false;
      setRunning(false);
    }
  };

  const backupProject = async () => {
    if (operationInProgress.current || saveInProgress.current || preview) return;
    operationInProgress.current = true;
    setRunning(true);
    try {
      const saved = draft === project ? project : await persistProject(draft);
      if (saved && await projectService.exportProjectBackup(saved.meta.id, saved.meta.name)) {
        message.success("项目备份已导出");
      }
    } catch (error) {
      message.error(`导出备份失败: ${String(error)}`);
    } finally {
      operationInProgress.current = false;
      setRunning(false);
    }
  };

  const goBack = () => {
    if (preview) {
      modal.confirm({ title: "放弃候选方案并返回项目列表？", okText: "放弃并返回", cancelText: "继续预览", onOk: onBack });
      return;
    }
    if (draft === project) {
      onBack();
      return;
    }
    modal.confirm({
      title: "保存修改后返回项目列表？",
      okText: "保存并返回",
      cancelText: "继续编辑",
      onOk: async () => {
        if (await persistProject(draft)) onBack();
      },
    });
  };

  const busy = running || saving;
  const currentNavigation = navigation.find((item) => item.id === section);
  const settingSection = navigation.filter((item) => item.id !== "workbench");

  return (
    <div className="desktop-shell">
      <aside className="desktop-sidebar">
        <button className="desktop-brand" type="button" onClick={goBack} disabled={busy} aria-label="返回学期项目">
          <span className="brand-icon"><CalendarOutlined /></span>
          <span>教务排课</span>
        </button>
        <div className="sidebar-project">
          <span>当前学期</span>
          <strong title={draft.meta.name}>{draft.meta.name}</strong>
          {(draft.meta.schoolName || draft.meta.termName) && <small>{[draft.meta.schoolName, draft.meta.termName].filter(Boolean).join(" · ")}</small>}
        </div>
        <nav className="sidebar-nav" aria-label="项目导航">
          <button type="button" aria-current={section === "workbench" ? "page" : undefined}
            disabled={busy} onClick={() => void changeSection("workbench")}>
            <AppstoreOutlined /><span>课表工作台</span>
          </button>
          <p>学期资料</p>
          {settingSection.map((item) => (
            <button key={item.id} type="button" aria-current={section === item.id ? "page" : undefined}
              disabled={busy || !!preview} onClick={() => void changeSection(item.id)}>
              {item.icon}<span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <button type="button" disabled={busy || !!preview} onClick={() => void backupProject()}>
            <DownloadOutlined /><span>导出项目备份</span>
          </button>
          <button type="button" disabled={busy} onClick={goBack}>
            <ArrowLeftOutlined /><span>返回项目列表</span>
          </button>
        </div>
      </aside>

      <main className="desktop-main">
        <div className="desktop-topbar">
          <span>{section === "workbench" ? "排课管理" : "学期资料"} <RightOutlined /> {currentNavigation?.label}</span>
          <div className="desktop-save">
            <span>{preview ? "候选方案尚未应用" : draft === project ? "本地项目" : "有未保存的修改"}</span>
            <Button icon={<SaveOutlined />} loading={saving} disabled={running || !!preview || draft === project}
              onClick={() => void persistProject(draft)}>保存</Button>
          </div>
        </div>
        <div className="desktop-content">
          {section === "workbench" ? (
            <TimetableWorkbench
              project={draft} view={timetableView} selectedId={selectedLessonId} busy={busy}
              preview={preview} canUndo={Boolean(undoSchedule)}
              onView={changeView} onSelect={selectLesson} onLocate={locateLesson}
              onToggleLock={toggleLessonLock} onAdjust={() => setAdjustmentOpen(true)}
              onAdd={openManualLesson} onTeacherAvailability={openAvailability}
              onGenerate={(mode) => void handleGenerateSchedule(mode)} onApplyPreview={() => void applyPreview()}
              onDiscardPreview={() => { setPreview(null); setSelectedLessonId(undefined); }}
              onUndo={() => void restoreSchedule()} onExport={(format) => void exportTimetable(format)}
              onToggleEmptySlots={() => void persistProject({
                ...draft, exportSettings: { ...draft.exportSettings, includeEmptySlots: !draft.exportSettings.includeEmptySlots },
              })}
              onSetup={() => void changeSection(firstMissingSection())}
            />
          ) : (
            <section className="settings-view">
              <header className="page-heading">
                <div><p className="page-context">{draft.meta.termName || draft.meta.name}</p><h1>{currentNavigation?.label}</h1></div>
                <Button onClick={() => void changeSection("workbench")} disabled={busy}>返回课表工作台</Button>
              </header>
              <ProjectSettings section={section} draft={draft} busy={busy} slotOptions={slotOptions}
                updateDraft={updateDraft} onSave={persistProject} onImport={(kind, file) => void importWorkbook(kind, file)} />
              <div className="settings-footer">
                <Button type="primary" loading={saving} disabled={running} onClick={() => void changeSection(nextSection())}>
                  {section === "requirements" ? "保存并返回课表" : "保存并继续"}
                </Button>
              </div>
            </section>
          )}
        </div>
      </main>

      <Modal title="调整课程" open={adjustmentOpen} okText="应用调整" cancelText="取消" confirmLoading={busy}
        onCancel={() => { if (!busy) setAdjustmentOpen(false); }}
        onOk={() => void applyManualAdjustment()}
        okButtonProps={{ disabled: !selectedLesson || selectedLesson.locked || (adjustMode === "swap" && !swapLessonId) }}>
        <div className="adjustment-fields">
          <strong>{lessonOptions.find((item) => item.value === selectedLessonId)?.label}</strong>
          <Segmented<"move" | "swap"> block options={[{ label: "移动到时段", value: "move" }, { label: "互换课程", value: "swap" }]}
            value={adjustMode} onChange={(value) => setAdjustMode(value)} />
          {adjustMode === "swap" ? (
            <Select aria-label="互换目标课程" showSearch optionFilterProp="label" placeholder="选择互换目标课程"
              value={swapLessonId} onChange={setSwapLessonId}
              options={lessonOptions.filter((option) => option.value !== selectedLessonId && !option.locked)} />
          ) : (
            <Space wrap>
              <Select aria-label="目标星期" value={adjustTargetDay} onChange={setAdjustTargetDay}
                options={Array.from({ length: draft.format.daysPerWeek }, (_, index) => ({ label: dayLabel(index + 1), value: index + 1 }))} />
              <Select aria-label="目标节次" value={adjustTargetPeriod} onChange={setAdjustTargetPeriod}
                options={Array.from({ length: draft.format.periodsPerDay }, (_, index) => ({ label: "第" + (index + 1) + "节", value: index + 1 }))} />
            </Space>
          )}
          <Button danger type="link" disabled={busy || selectedLesson?.locked} onClick={removeSelectedLesson}>移回未排课程</Button>
        </div>
      </Modal>

      <Modal title={(availabilityTeacher?.name ?? "教师") + " · 禁排时段"} open={Boolean(availabilityTeacher)}
        okText="保存并检查冲突" cancelText="取消" confirmLoading={saving}
        onOk={() => void saveAvailability()} onCancel={() => { if (!saving) setAvailabilityId(undefined); }}>
        <Select mode="multiple" aria-label="教师禁排时段" optionFilterProp="label" allowClear
          style={{ width: "100%" }} options={slotOptions} value={availabilitySlots}
          onChange={setAvailabilitySlots} placeholder="选择不可排课的星期和节次" />
      </Modal>

      <Modal title="排入未排课程" open={manualLessonOpen} confirmLoading={running}
        okText="排入课表" cancelText="取消" onOk={() => manualLessonForm.submit()}
        onCancel={() => { if (!running) setManualLessonOpen(false); }}>
        <Form form={manualLessonForm} initialValues={{ duration: 1 }} layout="vertical"
          onFinish={(values) => void addManualLesson(values)}>
          <Form.Item name="requirementId" label="未排课程" rules={[{ required: true }]}>
            <Select showSearch optionFilterProp="label" options={draft.schedule.unscheduled.map((item) => ({
              value: item.requirementId,
              label: `${draft.classes.find((entry) => entry.id === item.classId)?.name} / ${draft.subjects.find((entry) => entry.id === item.subjectId)?.name}（剩余 ${item.remainingLessons} 节）`,
            }))} />
          </Form.Item>
          <Form.Item name="teacherId" label="教师" rules={[{ required: true }]}>
            <Select showSearch optionFilterProp="label" options={draft.teachers.map((entry) => ({ value: entry.id, label: entry.name }))} />
          </Form.Item>
          <Form.Item name="roomId" label="教室" rules={[{ required: true }]}>
            <Select showSearch optionFilterProp="label" options={draft.rooms.map((entry) => ({ value: entry.id, label: entry.name }))} />
          </Form.Item>
          <Form.Item name="slot" label="开始时段" rules={[{ required: true }]}>
            <Select showSearch optionFilterProp="label" options={slotOptions} />
          </Form.Item>
          <Form.Item name="duration" label="课时" rules={[{ required: true }]}>
            <Select options={[{ value: 1, label: "1 节" }, { value: 2, label: "2 节连堂" }]} />
          </Form.Item>
        </Form>
      </Modal>

    </div>
  );
}
