import { useMemo, useState, type ReactNode } from "react";
import { Button, Dropdown, Select } from "antd";
import {
  AlertOutlined, ArrowRightOutlined, CalendarOutlined, CheckCircleOutlined,
  ClockCircleOutlined, DownloadOutlined, LockOutlined, PlusOutlined, SettingOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { periodTime } from "../services/timetableWorkbook";
import { buildLessonMap, dayLabel, type ExportType, type Lesson, type ProjectDocument } from "../types";

export interface TimetableView {
  type: ExportType;
  targetId?: string;
}

export interface SchedulePreview {
  project: ProjectDocument;
  mode: "all" | "issues";
  added: number;
  removed: number;
  addedIds: Set<string>;
  removedIds: Set<string>;
}

interface WorkbenchProps {
  project: ProjectDocument;
  view: TimetableView;
  selectedId?: string;
  busy: boolean;
  preview: SchedulePreview | null;
  canUndo: boolean;
  onView: (view: TimetableView) => void;
  onSelect: (lesson: Lesson) => void;
  onLocate: (id: string) => void;
  onToggleLock: () => void;
  onAdjust: () => void;
  onAdd: (requirementId?: string) => void;
  onTeacherAvailability: (teacherId: string) => void;
  onGenerate: (mode: SchedulePreview["mode"]) => void;
  onApplyPreview: () => void;
  onDiscardPreview: () => void;
  onUndo: () => void;
  onExport: (format: "excel" | "csv") => void;
  onToggleEmptySlots: () => void;
  onSetup: () => void;
}

const views: { value: ExportType; label: string }[] = [
  { value: "class", label: "班级" },
  { value: "teacher", label: "教师" },
  { value: "room", label: "教室" },
  { value: "master", label: "全校" },
];

export function getViewTargets(project: ProjectDocument, type: ExportType) {
  switch (type) {
    case "class": return project.classes;
    case "teacher": return project.teachers;
    case "room": return project.rooms;
    case "master": return [];
  }
}

export function getAssignmentChanges(previous: Lesson[], next: Lesson[]) {
  const key = (lesson: Lesson) => JSON.stringify([
    lesson.requirementId, lesson.classId, lesson.subjectId, lesson.teacherId, lesson.roomId,
    lesson.day, lesson.period, lesson.duration,
  ]);
  const unmatched = new Map<string, string[]>();
  for (const lesson of previous) {
    const assignment = key(lesson);
    const ids = unmatched.get(assignment) ?? [];
    ids.push(lesson.id);
    unmatched.set(assignment, ids);
  }
  const addedIds = new Set<string>();
  for (const lesson of next) {
    const match = unmatched.get(key(lesson))?.pop();
    if (match === undefined) addedIds.add(lesson.id);
  }
  const removedIds = new Set([...unmatched.values()].flat());
  return { added: addedIds.size, removed: removedIds.size, addedIds, removedIds };
}

export function TimetableWorkbench({
  project, view, selectedId, busy, preview, canUndo, onView, onSelect, onLocate, onToggleLock,
  onAdjust, onAdd, onTeacherAvailability, onGenerate, onApplyPreview, onDiscardPreview, onUndo, onExport, onToggleEmptySlots, onSetup,
}: WorkbenchProps) {
  const [baselineFor, setBaselineFor] = useState<SchedulePreview | null>(null);
  const showingBaseline = !!preview && preview === baselineFor;
  const displayed = showingBaseline ? project : preview?.project ?? project;
  const changedIds = showingBaseline ? preview?.removedIds : preview?.addedIds;
  const { schedule } = displayed;
  const targets = getViewTargets(displayed, view.type);
  const targetId = targets.find((item) => item.id === view.targetId)?.id ?? targets[0]?.id;
  const names = useMemo(() => ({
    classes: new Map(displayed.classes.map((item) => [item.id, item.name])),
    teachers: new Map(displayed.teachers.map((item) => [item.id, item.name])),
    rooms: new Map(displayed.rooms.map((item) => [item.id, item.name])),
    subjects: new Map(displayed.subjects.map((item) => [item.id, item])),
  }), [displayed]);
  const conflictIds = useMemo(
    () => new Set(schedule.conflicts.flatMap((item) => item.lessonIds)),
    [schedule.conflicts],
  );
  const lessons = useMemo(() => schedule.lessons.filter((lesson) => {
    if (view.type === "master") return true;
    const id = { class: lesson.classId, teacher: lesson.teacherId, room: lesson.roomId }[view.type];
    return id === targetId;
  }), [schedule.lessons, targetId, view.type]);
  const slots = useMemo(() => buildLessonMap(lessons), [lessons]);
  const days = Array.from({ length: displayed.format.daysPerWeek }, (_, index) => index + 1);
  const periods = Array.from({ length: displayed.format.periodsPerDay }, (_, index) => index + 1)
    .filter((period) => displayed.exportSettings.includeEmptySlots || days.some((day) => slots[`${day}-${period}`]));
  const selected = schedule.lessons.find((lesson) => lesson.id === selectedId);
  const scheduledCount = schedule.lessons.reduce((sum, lesson) => sum + lesson.duration, 0);
  const pendingCount = !scheduledCount && !schedule.generationInfo.generatedAt && !schedule.unscheduled.length
    ? displayed.requirements.reduce((sum, item) => sum + item.weeklyLessons, 0)
    : schedule.unscheduled.reduce((sum, item) => sum + item.remainingLessons, 0);
  const lockedCount = schedule.lessons.filter((lesson) => lesson.locked).length;
  const canGenerate = Boolean(project.requirements.length && project.teachers.length && project.rooms.length);
  const hasResult = Boolean(project.schedule.lessons.length || project.schedule.generationInfo.generatedAt);
  const ready = !pendingCount && !schedule.conflicts.length && Boolean(scheduledCount);
  const heading = targets.find((item) => item.id === targetId)?.name ?? "全校课表";
  const editable = !preview && !busy;

  return (
    <section className="timetable-workbench" aria-labelledby="workbench-title">
      <header className="page-heading">
        <div>
          <p className="page-context">{project.meta.termName || project.meta.schoolName}</p>
          <h1 id="workbench-title">课表工作台</h1>
        </div>
        <div className="page-actions">
          <Dropdown.Button disabled={!editable || !hasResult}
            onClick={() => onExport(project.exportSettings.defaultFormat === "csv" ? "csv" : "excel")}
            menu={{ items: [
            { key: "excel", label: "Excel 周课表" },
            { key: "csv", label: "CSV 课程明细" },
          ], onClick: ({ key }) => onExport(key as "excel" | "csv") }}>
            <DownloadOutlined /> 导出{project.exportSettings.defaultFormat === "csv" ? " CSV" : " Excel"}
          </Dropdown.Button>
          <Dropdown.Button type="primary" disabled={!editable || !canGenerate} loading={busy && !preview}
            onClick={() => onGenerate(hasResult ? "issues" : "all")}
            menu={{ items: [
              { key: "issues", label: "仅修复冲突与缺课" },
              { key: "all", label: "重新排全部课程" },
            ], onClick: ({ key }) => onGenerate(key as SchedulePreview["mode"]) }}>
            <ThunderboltOutlined /> {hasResult ? "生成调整方案" : "生成排课方案"}
          </Dropdown.Button>
        </div>
      </header>

      <div className="metric-strip" aria-label={preview && !showingBaseline ? "候选方案统计" : "当前课表统计"}>
        <Metric icon={<CalendarOutlined />} label="已排课时" value={scheduledCount} />
        <Metric icon={<ClockCircleOutlined />} label="待排课时" value={pendingCount} tone={pendingCount ? "amber" : undefined} />
        <Metric icon={<AlertOutlined />} label="排课冲突" value={schedule.conflicts.length} tone={schedule.conflicts.length ? "red" : undefined} />
        <Metric icon={<LockOutlined />} label="锁定课程" value={lockedCount} />
      </div>

      {preview && (
        <div className="preview-banner" role="status">
          <div>
            <strong>{preview.mode === "issues" ? "调整方案预览" : "全量排课方案预览"}</strong>
            <span>新增 {preview.added} 项 · 移除 {preview.removed} 项 · 确认后更新当前课表</span>
          </div>
          <div className="page-actions">
            <Button disabled={busy} onClick={() => { setBaselineFor(showingBaseline ? null : preview); onView(view); }}>
              {showingBaseline ? "查看候选方案" : "对照当前课表"}
            </Button>
            <Button disabled={busy} onClick={onDiscardPreview}>放弃方案</Button>
            <Button type="primary" loading={busy} onClick={onApplyPreview}>应用方案</Button>
          </div>
        </div>
      )}

      <div className="workbench-columns">
        <div className="surface timetable-surface">
          <header className="surface-heading timetable-heading">
            <div>
              <h2>{heading}</h2>
              <p>每周 {days.length} 天 · 每天 {displayed.format.periodsPerDay} 节</p>
            </div>
            <div className="timetable-controls">
              <div className="view-switch" aria-label="课表视图">
                {views.map(({ value, label }) => (
                  <button key={value} type="button" aria-pressed={view.type === value}
                    onClick={() => onView({ type: value, targetId: getViewTargets(displayed, value)[0]?.id })}>
                    {label}
                  </button>
                ))}
              </div>
              {view.type !== "master" && (
                <Select aria-label="选择课表对象" showSearch optionFilterProp="label" value={targetId}
                  placeholder="暂无对象" options={targets.map((item) => ({ value: item.id, label: item.name }))}
                  onChange={(value) => onView({ type: view.type, targetId: value })} />
              )}
              <Dropdown trigger={["click"]} menu={{ items: [{
                key: "empty",
                label: displayed.exportSettings.includeEmptySlots ? "隐藏整行空课时" : "显示整行空课时",
                disabled: !editable,
              }], onClick: onToggleEmptySlots }}>
                <Button aria-label="课表显示设置" icon={<SettingOutlined />} disabled={!editable} />
              </Dropdown>
            </div>
          </header>
          {lessons.length > 0 && periods.length > 0 && (
            <div className="timetable-scroll">
              <table className="week-grid">
                <thead>
                  <tr><th scope="col">节次</th>{days.map((day) => <th key={day} scope="col">{dayLabel(day)}</th>)}</tr>
                </thead>
                <tbody>
                  {periods.map((period) => (
                    <tr key={period}>
                      <th scope="row"><strong>第 {period} 节</strong><span>{periodTime(displayed.format, period)}</span></th>
                      {days.map((day) => (
                        <td key={day}>
                          <div className="slot-stack">
                            {(slots[`${day}-${period}`] ?? []).map((lesson) => {
                              const subject = names.subjects.get(lesson.subjectId);
                              const secondary = view.type === "class" ? names.teachers.get(lesson.teacherId) : names.classes.get(lesson.classId);
                              const room = view.type === "room" ? names.teachers.get(lesson.teacherId) : names.rooms.get(lesson.roomId);
                              const color = subject?.color && /^#[\da-f]{6}$/i.test(subject.color) ? subject.color : "#3565e9";
                              return (
                                <button type="button" key={lesson.id} id={lesson.period === period ? `lesson-${lesson.id}` : undefined}
                                  className={`lesson-tile${conflictIds.has(lesson.id) ? " lesson-conflict" : ""}${changedIds?.has(lesson.id) ? " lesson-changed" : ""}`}
                                  style={{ borderInlineStartColor: color, backgroundColor: `${color}13` }}
                                  aria-pressed={selectedId === lesson.id} onClick={() => onSelect(lesson)}>
                                  <span className="lesson-name">{subject?.name ?? "课程"}
                                    <span className="lesson-indicators">
                                      {conflictIds.has(lesson.id) && <AlertOutlined aria-label="有冲突" />}
                                      {lesson.locked && <LockOutlined aria-label="已锁定" />}
                                    </span>
                                  </span>
                                  <span className="lesson-details">{[secondary, room].filter(Boolean).join(" · ")}</span>
                                  {changedIds?.has(lesson.id) && <span className="lesson-change-label">{showingBaseline ? "原安排" : "新安排"}</span>}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!lessons.length && (
            <div className="timetable-empty">
              <CalendarOutlined />
              <strong>{schedule.lessons.length ? "这个视图暂无课程" : "排课从这张空课表开始"}</strong>
              {!canGenerate && <Button type="primary" disabled={!editable} onClick={onSetup}>录入排课资料 <ArrowRightOutlined /></Button>}
              {canGenerate && !hasResult && !preview && <Button disabled={busy} onClick={() => onGenerate("all")}>生成排课方案</Button>}
            </div>
          )}
        </div>

        <aside className="workbench-inspector" aria-label="课程与排课事项">
          <section className="surface inspector-section">
            <h2>{selected ? "所选课程" : "快捷操作"}</h2>
            {selected ? (
              <>
                <h3>{names.subjects.get(selected.subjectId)?.name ?? "课程"}</h3>
                <p>{dayLabel(selected.day)}第 {selected.period} 节{selected.duration > 1 ? `起 · ${selected.duration} 节连堂` : ""}</p>
                <dl className="lesson-properties">
                  <div><dt>班级</dt><dd>{names.classes.get(selected.classId)?.trim() || "—"}</dd></div>
                  <div><dt>教师</dt><dd>{names.teachers.get(selected.teacherId)?.trim() || "—"}</dd></div>
                  <div><dt>教室</dt><dd>{names.rooms.get(selected.roomId)?.trim() || "—"}</dd></div>
                </dl>
                <div className="inspector-actions">
                  <Button disabled={!editable || selected.locked} type="primary" onClick={onAdjust}>调整课程</Button>
                  <Button disabled={!editable} icon={<LockOutlined />} onClick={onToggleLock}>{selected.locked ? "解锁" : "锁定"}</Button>
                </div>
                <Button disabled={!editable} className="inspector-link" type="link" icon={<SettingOutlined />}
                  onClick={() => onTeacherAvailability(selected.teacherId)}>修改教师禁排时段</Button>
              </>
            ) : (
              <>
                <p>点击课表中的课程进行调课、锁定或修改教师禁排时段。</p>
                {view.type === "teacher" && targetId && <Button block disabled={!editable} icon={<SettingOutlined />}
                  onClick={() => onTeacherAvailability(targetId)}>修改教师禁排时段</Button>}
              </>
            )}
            {canUndo && <Button className="inspector-link" type="link" disabled={!editable} onClick={onUndo}>恢复应用前的课表</Button>}
          </section>
          <section className="surface inspector-section issues-section">
            <h2>排课事项</h2>
            {ready && <p className="ready-state"><CheckCircleOutlined /> 课时已排齐，当前无冲突</p>}
            {!ready && !schedule.conflicts.length && !schedule.unscheduled.length && <p>生成排课方案后，冲突与未排课时会显示在这里。</p>}
            {schedule.conflicts.length > 0 && (
              <IssueGroup title="硬冲突" count={schedule.conflicts.length} tone="red">
                {schedule.conflicts.map((item, index) => (
                  <div className="issue-row" key={`${item.kind}-${index}`}>
                    <p>{item.message}</p>
                    {item.lessonIds.filter((id) => schedule.lessons.some((lesson) => lesson.id === id)).slice(0, 4).map((id, offset) => (
                      <Button key={id} type="link" size="small" onClick={() => onLocate(id)}>定位{item.lessonIds.length > 1 ? `课程 ${offset + 1}` : "课程"}</Button>
                    ))}
                  </div>
                ))}
              </IssueGroup>
            )}
            {schedule.unscheduled.length > 0 && (
              <IssueGroup title="未排课程" count={schedule.unscheduled.length} tone="amber">
                {schedule.unscheduled.map((item) => (
                  <div className="issue-row" key={item.requirementId}>
                    <strong>{names.classes.get(item.classId)} · {names.subjects.get(item.subjectId)?.name}</strong>
                    <p>{item.reason} · 剩余 {item.remainingLessons} 节</p>
                    {editable && <Button type="link" size="small" icon={<PlusOutlined />} onClick={() => onAdd(item.requirementId)}>手动补排</Button>}
                  </div>
                ))}
              </IssueGroup>
            )}
            {schedule.warnings.length > 0 && (
              <IssueGroup title="排课提醒" count={schedule.warnings.length} tone="amber">
                {schedule.warnings.map((text, index) => <p className="issue-row" key={index}>{text}</p>)}
              </IssueGroup>
            )}
          </section>
        </aside>
      </div>
    </section>
  );
}

function Metric({ icon, label, value, tone }: { icon: ReactNode; label: string; value: number; tone?: string }) {
  return <div className="surface metric-tile">
    <span className={`metric-icon ${tone ?? ""}`}>{icon}</span>
    <div><span className="metric-label">{label}</span><strong>{value}</strong></div>
  </div>;
}

function IssueGroup({ title, count, tone, children }: { title: string; count: number; tone: string; children: ReactNode }) {
  return <div className="issue-group">
    <h3>{title}<span className={`issue-counter ${tone}`}>{count}</span></h3>
    <div className="issue-list">{children}</div>
  </div>;
}
