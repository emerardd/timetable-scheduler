import { Dispatch, SetStateAction, useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Divider,
  Empty,
  Form,
  Input,
  InputNumber,
  List,
  Modal,
  Row,
  Segmented,
  Select,
  Space,
  Statistic,
  Steps,
  Switch,
  Table,
  Tabs,
  Tag,
  TimePicker,
  Typography,
  Upload,
  message,
} from "antd";
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  SaveOutlined,
  SyncOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { v4 as uuidv4 } from "uuid";
import { projectService } from "../services/projectService";
import {
  ClassInfo,
  Grade,
  Lesson,
  ProjectDocument,
  Requirement,
  ROOM_TYPES,
  Room,
  STEP_TITLES,
  Subject,
  SUBJECT_COLORS,
  Teacher,
  buildLessonMap,
  buildTimeSlotOptions,
  dayLabel,
  formatDateTime,
  parseTimeSlotValues,
  progressForStep,
  stringifyTimeSlots,
} from "../types";

const { Title, Text } = Typography;

interface SchedulerWorkspaceProps {
  project: ProjectDocument;
  onBack: () => void;
  onProjectUpdated: (project: ProjectDocument) => Promise<void>;
}

type ModalState<T> = {
  open: boolean;
  item?: T;
};

function cloneProject<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function resetSchedule(project: ProjectDocument): ProjectDocument {
  return {
    ...project,
    meta: {
      ...project.meta,
      status: "draft",
    },
    schedule: {
      lessons: [],
      conflicts: [],
      warnings: [],
      unscheduled: [],
      generationInfo: {
        generatedAt: null,
        strategy: "constraint-first-greedy",
        totalRequirements: project.requirements.length,
        scheduledLessons: 0,
        unscheduledCount: 0,
      },
    },
  };
}

function buildHealthSummary(project: ProjectDocument) {
  return {
    teacherLoad: project.schedule.lessons.reduce<Record<string, number>>((acc, lesson) => {
      acc[lesson.teacherId] = (acc[lesson.teacherId] ?? 0) + lesson.duration;
      return acc;
    }, {}),
    roomUsage: project.schedule.lessons.reduce<Record<string, number>>((acc, lesson) => {
      acc[lesson.roomId] = (acc[lesson.roomId] ?? 0) + lesson.duration;
      return acc;
    }, {}),
    classLoad: project.schedule.lessons.reduce<Record<string, number>>((acc, lesson) => {
      acc[lesson.classId] = (acc[lesson.classId] ?? 0) + lesson.duration;
      return acc;
    }, {}),
  };
}

function filterLessons(project: ProjectDocument, viewType: string, targetId?: string): Lesson[] {
  switch (viewType) {
    case "class":
      return project.schedule.lessons.filter((item) => (targetId ? item.classId === targetId : true));
    case "teacher":
      return project.schedule.lessons.filter((item) => (targetId ? item.teacherId === targetId : true));
    case "room":
      return project.schedule.lessons.filter((item) => (targetId ? item.roomId === targetId : true));
    default:
      return project.schedule.lessons;
  }
}

export default function SchedulerWorkspace({
  project,
  onBack,
  onProjectUpdated,
}: SchedulerWorkspaceProps) {
  const [draft, setDraft] = useState<ProjectDocument>(project);
  const [currentStep, setCurrentStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [viewType, setViewType] = useState<"master" | "class" | "teacher" | "room">("master");
  const [viewTargetId, setViewTargetId] = useState<string>();
  const [selectedLessonId, setSelectedLessonId] = useState<string>();
  const [adjustTargetDay, setAdjustTargetDay] = useState<number>(1);
  const [adjustTargetPeriod, setAdjustTargetPeriod] = useState<number>(1);
  const [adjustMode, setAdjustMode] = useState<"move" | "swap">("move");
  const [gradeModal, setGradeModal] = useState<ModalState<Grade>>({ open: false });
  const [classModal, setClassModal] = useState<ModalState<ClassInfo>>({ open: false });
  const [subjectModal, setSubjectModal] = useState<ModalState<Subject>>({ open: false });
  const [teacherModal, setTeacherModal] = useState<ModalState<Teacher>>({ open: false });
  const [roomModal, setRoomModal] = useState<ModalState<Room>>({ open: false });
  const [requirementModal, setRequirementModal] = useState<ModalState<Requirement>>({ open: false });
  const [gradeForm] = Form.useForm();
  const [classForm] = Form.useForm();
  const [subjectForm] = Form.useForm();
  const [teacherForm] = Form.useForm();
  const [roomForm] = Form.useForm();
  const [requirementForm] = Form.useForm();
  const [batchForm] = Form.useForm<{ gradeId: string; startNumber: number; endNumber: number; studentCount: number }>();

  useEffect(() => {
    setDraft(project);
  }, [project]);

  const slotOptions = useMemo(() => buildTimeSlotOptions(draft.format), [draft.format]);
  const healthSummary = useMemo(() => buildHealthSummary(draft), [draft]);
  const filteredLessons = useMemo(
    () => filterLessons(draft, viewType, viewTargetId),
    [draft, viewTargetId, viewType]
  );
  const lessonMap = useMemo(() => buildLessonMap(filteredLessons), [filteredLessons]);

  const persistProject = async (nextProject: ProjectDocument, successText = "项目已保存") => {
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
      setSaving(false);
    }
  };

  const goNext = async () => {
    if (!progressForStep(draft, currentStep)) {
      message.warning("当前步骤还未满足完成条件");
      return;
    }
    const saved = await persistProject(draft, "当前步骤已保存");
    if (saved && currentStep < STEP_TITLES.length - 1) {
      setCurrentStep((value) => value + 1);
    }
  };

  const updateDraft = (updater: (current: ProjectDocument) => ProjectDocument) => {
    setDraft((current) => updater(cloneProject(current)));
  };

  const saveBasicInfo = () =>
    persistProject(
      {
        ...draft,
        meta: {
          ...draft.meta,
          name: draft.meta.name.trim(),
          schoolName: draft.meta.schoolName.trim(),
          termName: draft.meta.termName.trim(),
        },
      },
      "项目信息已保存"
    );

  const openEditModal = <T,>(
    setter: Dispatch<SetStateAction<ModalState<T>>>,
    item?: T,
    setup?: () => void
  ) => {
    setter({ open: true, item });
    setup?.();
  };

  const moveGrade = (gradeId: string, direction: "up" | "down") => {
    updateDraft((current) => {
      const grades = [...current.grades].sort((a, b) => a.order - b.order);
      const index = grades.findIndex((item) => item.id === gradeId);
      if (index < 0) return current;
      const targetIndex = direction === "up" ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= grades.length) return current;
      [grades[index], grades[targetIndex]] = [grades[targetIndex], grades[index]];
      const normalized = grades.map((item, orderIndex) => ({ ...item, order: orderIndex + 1 }));
      return resetSchedule({ ...current, grades: normalized });
    });
  };

  const handleStepChange = (targetStep: number) => {
    if (targetStep <= currentStep) {
      setCurrentStep(targetStep);
      return;
    }
    if (!progressForStep(draft, currentStep)) {
      message.warning("请先完成当前步骤，再继续向后跳转");
      return;
    }
    setCurrentStep(targetStep);
  };

  const handleGenerateSchedule = async () => {
    setRunning(true);
    try {
      const generated = await projectService.generateSchedule(draft);
      await persistProject(generated, "自动排课已完成并保存");
    } catch (error) {
      message.error(`自动排课失败: ${String(error)}`);
    } finally {
      setRunning(false);
    }
  };

  const applyManualAdjustment = async () => {
    if (!selectedLessonId) {
      message.warning("请先选择一节课");
      return;
    }
    const updated = cloneProject(draft);
    const sourceLesson = updated.schedule.lessons.find((item) => item.id === selectedLessonId);
    if (!sourceLesson) {
      message.warning("未找到要调整的课程");
      return;
    }
    const targetLesson = updated.schedule.lessons.find(
      (item) =>
        item.id !== sourceLesson.id &&
        item.day === adjustTargetDay &&
        item.period === adjustTargetPeriod
    );

    if (adjustMode === "swap" && targetLesson) {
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

    try {
      const schedule = await projectService.validateSchedule(updated);
      const nextProject = {
        ...updated,
        schedule,
      };
      await persistProject(nextProject, "已应用手动调整并保存");
    } catch (error) {
      message.error(`手动调整失败: ${String(error)}`);
    }
  };

  const renderTimetableTable = () => {
    if (filteredLessons.length === 0) {
      return <Empty description="当前视图下没有排课结果" />;
    }

    const columns = [
      {
        title: "节次",
        dataIndex: "period",
        key: "period",
        width: 100,
      },
      ...Array.from({ length: draft.format.daysPerWeek }, (_, index) => ({
        title: dayLabel(index + 1),
        dataIndex: `day-${index + 1}`,
        key: `day-${index + 1}`,
        render: (_: unknown, row: { periodIndex: number }) => {
          const lessons = lessonMap[`${index + 1}-${row.periodIndex}`] ?? [];
          if (!lessons.length) {
            return draft.exportSettings.includeEmptySlots ? <span className="muted-text">空</span> : null;
          }
          return (
            <Space direction="vertical" size={6} style={{ width: "100%" }}>
              {lessons.map((lesson) => {
                const subject = draft.subjects.find((item) => item.id === lesson.subjectId);
                const teacher = draft.teachers.find((item) => item.id === lesson.teacherId);
                const room = draft.rooms.find((item) => item.id === lesson.roomId);
                const classInfo = draft.classes.find((item) => item.id === lesson.classId);
                return (
                  <div
                    key={lesson.id}
                    className="lesson-pill"
                    style={{ borderLeftColor: subject?.color ?? "#1677ff" }}
                  >
                    <strong>{subject?.name ?? lesson.subjectId}</strong>
                    <div>{classInfo?.name}</div>
                    <div>{teacher?.name} / {room?.name}</div>
                  </div>
                );
              })}
            </Space>
          );
        },
      })),
    ];

    const dataSource = Array.from({ length: draft.format.periodsPerDay }, (_, index) => ({
      key: index + 1,
      period: `第${index + 1}节`,
      periodIndex: index + 1,
    }));

    return <Table pagination={false} size="small" columns={columns} dataSource={dataSource} scroll={{ x: true }} />;
  };

  const renderBasicStep = () => (
    <Card>
      <Title level={4}>项目基础信息</Title>
      <Row gutter={[16, 16]}>
        <Col xs={24} md={8}>
          <Input
            value={draft.meta.name}
            placeholder="项目名称"
            onChange={(event) =>
              updateDraft((current) => ({
                ...current,
                meta: { ...current.meta, name: event.target.value },
              }))
            }
          />
        </Col>
        <Col xs={24} md={8}>
          <Input
            value={draft.meta.schoolName}
            placeholder="学校名称"
            onChange={(event) =>
              updateDraft((current) => ({
                ...current,
                meta: { ...current.meta, schoolName: event.target.value },
              }))
            }
          />
        </Col>
        <Col xs={24} md={8}>
          <Input
            value={draft.meta.termName}
            placeholder="学期名称"
            onChange={(event) =>
              updateDraft((current) => ({
                ...current,
                meta: { ...current.meta, termName: event.target.value },
              }))
            }
          />
        </Col>
      </Row>
      <Descriptions bordered column={1} style={{ marginTop: 20 }}>
        <Descriptions.Item label="项目状态">{draft.meta.status}</Descriptions.Item>
        <Descriptions.Item label="创建时间">{formatDateTime(draft.meta.createdAt)}</Descriptions.Item>
        <Descriptions.Item label="最近更新时间">{formatDateTime(draft.meta.updatedAt)}</Descriptions.Item>
      </Descriptions>
      <Space style={{ marginTop: 16 }}>
        <Button type="primary" icon={<SaveOutlined />} onClick={() => void saveBasicInfo()}>
          保存项目信息
        </Button>
      </Space>
    </Card>
  );

  const renderFormatStep = () => (
    <Card>
      <Title level={4}>课表格式</Title>
      <Row gutter={[16, 16]}>
        <Col xs={12} md={6}>
          <Text>每周上课天数</Text>
          <InputNumber
            min={5}
            max={7}
            style={{ width: "100%" }}
            value={draft.format.daysPerWeek}
            onChange={(value) =>
              updateDraft((current) =>
                resetSchedule({
                  ...current,
                  format: { ...current.format, daysPerWeek: Number(value ?? 5) },
                })
              )
            }
          />
        </Col>
        <Col xs={12} md={6}>
          <Text>每天课节数</Text>
          <InputNumber
            min={4}
            max={12}
            style={{ width: "100%" }}
            value={draft.format.periodsPerDay}
            onChange={(value) =>
              updateDraft((current) =>
                resetSchedule({
                  ...current,
                  format: { ...current.format, periodsPerDay: Number(value ?? 8) },
                })
              )
            }
          />
        </Col>
        <Col xs={12} md={6}>
          <Text>每节课时长</Text>
          <InputNumber
            min={30}
            max={90}
            style={{ width: "100%" }}
            value={draft.format.periodDuration}
            onChange={(value) =>
              updateDraft((current) => ({
                ...current,
                format: { ...current.format, periodDuration: Number(value ?? 45) },
              }))
            }
          />
        </Col>
        <Col xs={12} md={6}>
          <Text>第一节开始时间</Text>
          <TimePicker
            style={{ width: "100%" }}
            format="HH:mm"
            value={dayjs(draft.format.startTime, "HH:mm")}
            onChange={(value) =>
              updateDraft((current) => ({
                ...current,
                format: { ...current.format, startTime: value?.format("HH:mm") ?? "08:00" },
              }))
            }
          />
        </Col>
      </Row>
      <Alert
        style={{ marginTop: 20 }}
        showIcon
        type="info"
        message="课表周期约束"
        description="当前版本固定按周排课，不支持单双周和周次差异课。修改课表格式会使已有排课结果失效。"
      />
    </Card>
  );

  const renderClassesStep = () => (
    <Card>
      <Row justify="space-between" align="middle">
        <Col>
          <Title level={4}>年级与班级</Title>
        </Col>
        <Col>
          <Space>
            <Button onClick={() => projectService.downloadClassTemplate()}>下载模板</Button>
            <Upload
              showUploadList={false}
              beforeUpload={(file) => {
                void projectService
                  .importClassesFromWorkbook(file)
                  .then((result) => {
                    updateDraft((current) =>
                      resetSchedule({
                        ...current,
                        grades: result.grades,
                        classes: result.classes,
                      })
                    );
                    message.success("Excel 班级数据已导入");
                  })
                  .catch((error) => message.error(`Excel 导入失败: ${String(error)}`));
                return false;
              }}
            >
              <Button icon={<UploadOutlined />}>导入 Excel</Button>
            </Upload>
            <Button onClick={() => openEditModal(setGradeModal, undefined, () => gradeForm.resetFields())}>
              新增年级
            </Button>
            <Button onClick={() => openEditModal(setClassModal, undefined, () => classForm.resetFields())}>
              新增班级
            </Button>
          </Space>
        </Col>
      </Row>
      <Divider />
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={10}>
          <Card size="small" title="年级列表">
            <List
              dataSource={[...draft.grades].sort((a, b) => a.order - b.order)}
              locale={{ emptyText: "暂无年级" }}
              renderItem={(grade) => (
                <List.Item
                  actions={[
                    <a
                      key="edit"
                      onClick={() =>
                        openEditModal(setGradeModal, grade, () => gradeForm.setFieldsValue(grade))
                      }
                    >
                      编辑
                    </a>,
                    <a key="up" onClick={() => moveGrade(grade.id, "up")}>上移</a>,
                    <a key="down" onClick={() => moveGrade(grade.id, "down")}>下移</a>,
                    <a
                      key="delete"
                      onClick={() =>
                        updateDraft((current) => {
                          const classIds = current.classes
                            .filter((item) => item.gradeId === grade.id)
                            .map((item) => item.id);
                          return resetSchedule({
                            ...current,
                            grades: current.grades.filter((item) => item.id !== grade.id),
                            classes: current.classes.filter((item) => item.gradeId !== grade.id),
                            requirements: current.requirements.filter((item) => !classIds.includes(item.classId)),
                          });
                        })
                      }
                    >
                      删除
                    </a>,
                  ]}
                >
                  <List.Item.Meta
                    title={`${grade.order}. ${grade.name}`}
                    description={grade.description || "无备注"}
                  />
                </List.Item>
              )}
            />
          </Card>
          <Card size="small" title="批量生成班级" style={{ marginTop: 16 }}>
            <Form form={batchForm} layout="vertical" initialValues={{ startNumber: 1, endNumber: 4, studentCount: 40 }}>
              <Form.Item name="gradeId" label="目标年级" rules={[{ required: true, message: "请选择年级" }]}>
                <Select
                  options={draft.grades.map((item) => ({ label: item.name, value: item.id }))}
                  placeholder="选择年级"
                />
              </Form.Item>
              <Row gutter={12}>
                <Col span={12}>
                  <Form.Item name="startNumber" label="起始班号">
                    <InputNumber min={1} style={{ width: "100%" }} />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item name="endNumber" label="结束班号">
                    <InputNumber min={1} style={{ width: "100%" }} />
                  </Form.Item>
                </Col>
              </Row>
              <Form.Item name="studentCount" label="默认人数">
                <InputNumber min={1} style={{ width: "100%" }} />
              </Form.Item>
              <Button
                block
                onClick={() =>
                  void batchForm.validateFields().then((values) => {
                    const grade = draft.grades.find((item) => item.id === values.gradeId);
                    if (!grade) return;
                    updateDraft((current) => {
                      const classes = [...current.classes];
                      for (let classNumber = values.startNumber; classNumber <= values.endNumber; classNumber += 1) {
                        classes.push({
                          id: uuidv4(),
                          gradeId: grade.id,
                          classNumber,
                          name: `${grade.name}(${classNumber})班`,
                          studentCount: values.studentCount,
                          classTeacher: "",
                          description: "",
                        });
                      }
                      return resetSchedule({ ...current, classes });
                    });
                    message.success("已批量生成班级");
                  })
                }
              >
                生成班级
              </Button>
            </Form>
          </Card>
        </Col>
        <Col xs={24} xl={14}>
          <Card size="small" title="班级列表">
            <Table
              size="small"
              rowKey="id"
              pagination={{ pageSize: 8 }}
              dataSource={draft.classes}
              columns={[
                {
                  title: "班级",
                  dataIndex: "name",
                },
                {
                  title: "年级",
                  render: (_value, row: ClassInfo) =>
                    draft.grades.find((item) => item.id === row.gradeId)?.name ?? "未关联",
                },
                { title: "班号", dataIndex: "classNumber" },
                { title: "人数", dataIndex: "studentCount" },
                { title: "班主任", dataIndex: "classTeacher" },
                {
                  title: "操作",
                  render: (_value, row: ClassInfo) => (
                    <Space>
                      <a onClick={() => openEditModal(setClassModal, row, () => classForm.setFieldsValue(row))}>编辑</a>
                      <a
                        onClick={() =>
                          updateDraft((current) =>
                            resetSchedule({
                              ...current,
                              classes: current.classes.filter((item) => item.id !== row.id),
                              requirements: current.requirements.filter((item) => item.classId !== row.id),
                            })
                          )
                        }
                      >
                        删除
                      </a>
                    </Space>
                  ),
                },
              ]}
            />
          </Card>
        </Col>
      </Row>
    </Card>
  );

  const renderResourcesStep = () => (
    <Card>
      <Title level={4}>科目、教师、教室</Title>
      <Tabs
        items={[
          {
            key: "subjects",
            label: "科目",
            children: (
              <Card
                size="small"
                extra={<Button onClick={() => openEditModal(setSubjectModal, undefined, () => subjectForm.resetFields())}>新增科目</Button>}
              >
                <Table
                  rowKey="id"
                  size="small"
                  dataSource={draft.subjects}
                  columns={[
                    { title: "名称", dataIndex: "name" },
                    { title: "代码", dataIndex: "code" },
                    { title: "默认周课时", dataIndex: "weeklyHoursDefault" },
                    {
                      title: "颜色",
                      render: (_value, row: Subject) => <Tag color={row.color}>{row.color}</Tag>,
                    },
                    {
                      title: "特殊教室",
                      render: (_value, row: Subject) => (row.requiresSpecialRoom ? "是" : "否"),
                    },
                    {
                      title: "操作",
                      render: (_value, row: Subject) => (
                        <Space>
                          <a onClick={() => openEditModal(setSubjectModal, row, () => subjectForm.setFieldsValue(row))}>编辑</a>
                          <a
                            onClick={() =>
                              updateDraft((current) =>
                                resetSchedule({
                                  ...current,
                                  subjects: current.subjects.filter((item) => item.id !== row.id),
                                  requirements: current.requirements.filter((item) => item.subjectId !== row.id),
                                  teachers: current.teachers.map((teacher) => ({
                                    ...teacher,
                                    subjectIds: teacher.subjectIds.filter((subjectId) => subjectId !== row.id),
                                  })),
                                })
                              )
                            }
                          >
                            删除
                          </a>
                        </Space>
                      ),
                    },
                  ]}
                />
              </Card>
            ),
          },
          {
            key: "teachers",
            label: "教师",
            children: (
              <Card
                size="small"
                extra={<Button onClick={() => openEditModal(setTeacherModal, undefined, () => teacherForm.resetFields())}>新增教师</Button>}
              >
                <Table
                  rowKey="id"
                  size="small"
                  dataSource={draft.teachers}
                  columns={[
                    { title: "姓名", dataIndex: "name" },
                    {
                      title: "可授科目",
                      render: (_value, row: Teacher) =>
                        row.subjectIds
                          .map((subjectId) => draft.subjects.find((subject) => subject.id === subjectId)?.name)
                          .filter(Boolean)
                          .join("、"),
                    },
                    { title: "周课时上限", dataIndex: "maxLessonsPerWeek" },
                    {
                      title: "不可排时段",
                      render: (_value, row: Teacher) => row.unavailableSlots.length,
                    },
                    {
                      title: "操作",
                      render: (_value, row: Teacher) => (
                        <Space>
                          <a
                            onClick={() =>
                              openEditModal(setTeacherModal, row, () =>
                                teacherForm.setFieldsValue({
                                  ...row,
                                  unavailableSlots: stringifyTimeSlots(row.unavailableSlots),
                                })
                              )
                            }
                          >
                            编辑
                          </a>
                          <a
                            onClick={() =>
                              updateDraft((current) =>
                                resetSchedule({
                                  ...current,
                                  teachers: current.teachers.filter((item) => item.id !== row.id),
                                  requirements: current.requirements.map((item) => ({
                                    ...item,
                                    assignedTeacherId: item.assignedTeacherId === row.id ? null : item.assignedTeacherId,
                                    candidateTeacherIds: item.candidateTeacherIds.filter((teacherId) => teacherId !== row.id),
                                  })),
                                })
                              )
                            }
                          >
                            删除
                          </a>
                        </Space>
                      ),
                    },
                  ]}
                />
              </Card>
            ),
          },
          {
            key: "rooms",
            label: "教室",
            children: (
              <Card
                size="small"
                extra={<Button onClick={() => openEditModal(setRoomModal, undefined, () => roomForm.resetFields())}>新增教室</Button>}
              >
                <Table
                  rowKey="id"
                  size="small"
                  dataSource={draft.rooms}
                  columns={[
                    { title: "名称", dataIndex: "name" },
                    { title: "类型", dataIndex: "roomType" },
                    { title: "容量", dataIndex: "capacity" },
                    {
                      title: "不可排时段",
                      render: (_value, row: Room) => row.unavailableSlots.length,
                    },
                    {
                      title: "操作",
                      render: (_value, row: Room) => (
                        <Space>
                          <a
                            onClick={() =>
                              openEditModal(setRoomModal, row, () =>
                                roomForm.setFieldsValue({
                                  ...row,
                                  unavailableSlots: stringifyTimeSlots(row.unavailableSlots),
                                })
                              )
                            }
                          >
                            编辑
                          </a>
                          <a
                            onClick={() =>
                              updateDraft((current) =>
                                resetSchedule({
                                  ...current,
                                  rooms: current.rooms.filter((item) => item.id !== row.id),
                                })
                              )
                            }
                          >
                            删除
                          </a>
                        </Space>
                      ),
                    },
                  ]}
                />
              </Card>
            ),
          },
        ]}
      />
    </Card>
  );

  const renderRequirementsStep = () => {
    const classCapacity = draft.format.daysPerWeek * draft.format.periodsPerDay;
    const classDemand = draft.requirements.reduce<Record<string, number>>((acc, requirement) => {
      acc[requirement.classId] = (acc[requirement.classId] ?? 0) + requirement.weeklyLessons;
      return acc;
    }, {});

    return (
      <Card>
        <Row justify="space-between" align="middle">
          <Col>
            <Title level={4}>课程需求</Title>
          </Col>
          <Col>
            <Space>
              <Button
                onClick={() =>
                  updateDraft((current) =>
                    resetSchedule({
                      ...current,
                      requirements: current.classes.flatMap((classInfo) =>
                        current.subjects
                          .filter((subject) => subject.weeklyHoursDefault > 0)
                          .map((subject) => ({
                            id: uuidv4(),
                            classId: classInfo.id,
                            subjectId: subject.id,
                            weeklyLessons: subject.weeklyHoursDefault,
                            assignedTeacherId: null,
                            candidateTeacherIds: current.teachers
                              .filter((teacher) => teacher.subjectIds.includes(subject.id))
                              .map((teacher) => teacher.id),
                            preferredRoomType: subject.requiresSpecialRoom ? ROOM_TYPES[1] : null,
                            preferDoublePeriods: subject.requiresSpecialRoom,
                          }))
                      ),
                    })
                  )
                }
              >
                按默认课时批量生成
              </Button>
              <Button onClick={() => openEditModal(setRequirementModal, undefined, () => requirementForm.resetFields())}>
                新增课程需求
              </Button>
            </Space>
          </Col>
        </Row>
        <Alert
          style={{ marginBottom: 16 }}
          type="info"
          showIcon
          message="资源负载预警"
          description={`单个班级一周可用课时约 ${classCapacity} 节，若总需求明显超过该上限，自动排课会产生未排课项目。`}
        />
        <Space wrap size={[8, 8]} style={{ marginBottom: 12 }}>
          {draft.classes.map((classInfo) => (
            <Tag
              key={classInfo.id}
              color={(classDemand[classInfo.id] ?? 0) > classCapacity ? "red" : "blue"}
            >
              {classInfo.name}: {classDemand[classInfo.id] ?? 0}/{classCapacity}
            </Tag>
          ))}
        </Space>
        <Table
          rowKey="id"
          size="small"
          dataSource={draft.requirements}
          pagination={{ pageSize: 8 }}
          columns={[
            {
              title: "班级",
              render: (_value, row: Requirement) =>
                draft.classes.find((item) => item.id === row.classId)?.name ?? "未知班级",
            },
            {
              title: "科目",
              render: (_value, row: Requirement) =>
                draft.subjects.find((item) => item.id === row.subjectId)?.name ?? "未知科目",
            },
            { title: "周课时", dataIndex: "weeklyLessons" },
            {
              title: "指定教师",
              render: (_value, row: Requirement) =>
                draft.teachers.find((item) => item.id === row.assignedTeacherId)?.name ?? "自动分配",
            },
            {
              title: "偏好教室",
              render: (_value, row: Requirement) => row.preferredRoomType || "不限",
            },
            {
              title: "连排",
              render: (_value, row: Requirement) => (row.preferDoublePeriods ? "是" : "否"),
            },
            {
              title: "操作",
              render: (_value, row: Requirement) => (
                <Space>
                  <a onClick={() => openEditModal(setRequirementModal, row, () => requirementForm.setFieldsValue(row))}>
                    编辑
                  </a>
                  <a
                    onClick={() =>
                      updateDraft((current) =>
                        resetSchedule({
                          ...current,
                          requirements: current.requirements.filter((item) => item.id !== row.id),
                        })
                      )
                    }
                  >
                    删除
                  </a>
                </Space>
              ),
            },
          ]}
        />
      </Card>
    );
  };

  const renderScheduleStep = () => (
    <Card>
      <Row justify="space-between" align="middle">
        <Col>
          <Title level={4}>自动排课与冲突</Title>
        </Col>
        <Col>
          <Button type="primary" icon={<SyncOutlined spin={running} />} loading={running} onClick={() => void handleGenerateSchedule()}>
            重新自动排课
          </Button>
        </Col>
      </Row>
      <Row gutter={[16, 16]} style={{ marginTop: 8 }}>
        <Col xs={24} md={8}>
          <Statistic title="已排课程数" value={draft.schedule.lessons.length} />
        </Col>
        <Col xs={24} md={8}>
          <Statistic title="未排需求数" value={draft.schedule.unscheduled.length} />
        </Col>
        <Col xs={24} md={8}>
          <Statistic title="冲突数" value={draft.schedule.conflicts.length} />
        </Col>
      </Row>
      <Descriptions bordered size="small" column={1} style={{ marginTop: 16 }}>
        <Descriptions.Item label="排课策略">{draft.schedule.generationInfo.strategy}</Descriptions.Item>
        <Descriptions.Item label="排课时间">
          {formatDateTime(draft.schedule.generationInfo.generatedAt)}
        </Descriptions.Item>
        <Descriptions.Item label="需求总数">
          {draft.schedule.generationInfo.totalRequirements}
        </Descriptions.Item>
      </Descriptions>
      {!!draft.schedule.warnings.length && (
        <Alert
          style={{ marginTop: 16 }}
          type="warning"
          showIcon
          message="排课警告"
          description={<ul>{draft.schedule.warnings.map((item) => <li key={item}>{item}</li>)}</ul>}
        />
      )}
      {!!draft.schedule.conflicts.length && (
        <Alert
          style={{ marginTop: 16 }}
          type="error"
          showIcon
          message="硬冲突"
          description={<ul>{draft.schedule.conflicts.map((item) => <li key={`${item.kind}-${item.message}`}>{item.message}</li>)}</ul>}
        />
      )}
      {!!draft.schedule.unscheduled.length && (
        <Card size="small" title="未排课程需求" style={{ marginTop: 16 }}>
          <List
            dataSource={draft.schedule.unscheduled}
            renderItem={(item) => (
              <List.Item>
                <Text>
                  {draft.classes.find((classInfo) => classInfo.id === item.classId)?.name} /{" "}
                  {draft.subjects.find((subject) => subject.id === item.subjectId)?.name}：剩余 {item.remainingLessons} 节，原因：{item.reason}
                </Text>
              </List.Item>
            )}
          />
        </Card>
      )}
      <Card size="small" title="手动调整" style={{ marginTop: 16 }}>
        <Row gutter={[12, 12]}>
          <Col xs={24} md={8}>
            <Select
              style={{ width: "100%" }}
              placeholder="选择一节课"
              value={selectedLessonId}
              onChange={(value) => setSelectedLessonId(value)}
              options={draft.schedule.lessons.map((lesson) => {
                const classInfo = draft.classes.find((item) => item.id === lesson.classId);
                const subject = draft.subjects.find((item) => item.id === lesson.subjectId);
                return {
                  label: `${classInfo?.name ?? lesson.classId} / ${subject?.name ?? lesson.subjectId} / ${dayLabel(lesson.day)} 第${lesson.period}节`,
                  value: lesson.id,
                };
              })}
            />
          </Col>
          <Col xs={12} md={4}>
            <InputNumber min={1} max={draft.format.daysPerWeek} style={{ width: "100%" }} value={adjustTargetDay} onChange={(value) => setAdjustTargetDay(Number(value ?? 1))} />
          </Col>
          <Col xs={12} md={4}>
            <InputNumber min={1} max={draft.format.periodsPerDay} style={{ width: "100%" }} value={adjustTargetPeriod} onChange={(value) => setAdjustTargetPeriod(Number(value ?? 1))} />
          </Col>
          <Col xs={24} md={4}>
            <Segmented
              block
              options={[
                { label: "移动", value: "move" },
                { label: "互换", value: "swap" },
              ]}
              value={adjustMode}
              onChange={(value) => setAdjustMode(value as "move" | "swap")}
            />
          </Col>
          <Col xs={24} md={4}>
            <Button block type="primary" onClick={() => void applyManualAdjustment()}>
              应用调整
            </Button>
          </Col>
        </Row>
      </Card>
    </Card>
  );

  const renderViewStep = () => (
    <Card>
      <Row justify="space-between" align="middle">
        <Col>
          <Title level={4}>课表查看与导出</Title>
        </Col>
        <Col>
          <Space>
            <Select
              style={{ width: 140 }}
              value={draft.exportSettings.defaultFormat}
              onChange={(value) =>
                updateDraft((current) => ({
                  ...current,
                  exportSettings: { ...current.exportSettings, defaultFormat: value },
                }))
              }
              options={[
                { label: "默认 CSV", value: "csv" },
                { label: "默认 Excel", value: "excel" },
              ]}
            />
            <Button
              type="primary"
              onClick={() =>
                void projectService
                  .exportSchedule(
                    draft,
                    viewType,
                    draft.exportSettings.defaultFormat as "csv" | "excel",
                    viewTargetId
                  )
                  .then(() => message.success("课表已导出"))
                  .catch((error) => message.error(`导出失败: ${String(error)}`))
              }
            >
              按默认格式导出
            </Button>
            <Button
              onClick={() =>
                void projectService
                  .exportSchedule(draft, viewType, "csv", viewTargetId)
                  .then(() => message.success("CSV 已导出"))
                  .catch((error) => message.error(`导出失败: ${String(error)}`))
              }
            >
              CSV
            </Button>
            <Button
              onClick={() =>
                void projectService
                  .exportSchedule(draft, viewType, "excel", viewTargetId)
                  .then(() => message.success("Excel 已导出"))
                  .catch((error) => message.error(`导出失败: ${String(error)}`))
              }
            >
              Excel
            </Button>
          </Space>
        </Col>
      </Row>
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} md={8}>
          <Select
            style={{ width: "100%" }}
            value={viewType}
            onChange={(value) => {
              setViewType(value as "master" | "class" | "teacher" | "room");
              setViewTargetId(undefined);
            }}
            options={[
              { label: "总览", value: "master" },
              { label: "班级课表", value: "class" },
              { label: "教师课表", value: "teacher" },
              { label: "教室课表", value: "room" },
            ]}
          />
        </Col>
        {viewType !== "master" && (
          <Col xs={24} md={8}>
            <Select
              style={{ width: "100%" }}
              value={viewTargetId}
              allowClear
              placeholder="选择目标"
              onChange={(value) => setViewTargetId(value)}
              options={
                viewType === "class"
                  ? draft.classes.map((item) => ({ label: item.name, value: item.id }))
                  : viewType === "teacher"
                    ? draft.teachers.map((item) => ({ label: item.name, value: item.id }))
                    : draft.rooms.map((item) => ({ label: item.name, value: item.id }))
              }
            />
          </Col>
        )}
      </Row>
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} md={6}>
          <Card size="small">
            <Space direction="vertical">
              <Text>显示空课时</Text>
              <Switch
                checked={draft.exportSettings.includeEmptySlots}
                onChange={(checked) =>
                  updateDraft((current) => ({
                    ...current,
                    exportSettings: { ...current.exportSettings, includeEmptySlots: checked },
                  }))
                }
              />
            </Space>
          </Card>
        </Col>
        <Col xs={24} md={6}>
          <Statistic title="课程总数" value={draft.schedule.lessons.length} />
        </Col>
        <Col xs={24} md={6}>
          <Statistic title="教师负载数" value={Object.keys(healthSummary.teacherLoad).length} />
        </Col>
        <Col xs={24} md={6}>
          <Statistic title="教室利用数" value={Object.keys(healthSummary.roomUsage).length} />
        </Col>
        <Col xs={24} md={6}>
          <Statistic title="班级分布数" value={Object.keys(healthSummary.classLoad).length} />
        </Col>
      </Row>
      {renderTimetableTable()}
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={8}>
          <Card size="small" title="教师负载">
            <List
              size="small"
              dataSource={Object.entries(healthSummary.teacherLoad)}
              locale={{ emptyText: "暂无数据" }}
              renderItem={([teacherId, load]) => (
                <List.Item>
                  <Text>
                    {draft.teachers.find((item) => item.id === teacherId)?.name ?? teacherId}: {load} 节
                  </Text>
                </List.Item>
              )}
            />
          </Card>
        </Col>
        <Col xs={24} lg={8}>
          <Card size="small" title="教室利用">
            <List
              size="small"
              dataSource={Object.entries(healthSummary.roomUsage)}
              locale={{ emptyText: "暂无数据" }}
              renderItem={([roomId, load]) => (
                <List.Item>
                  <Text>
                    {draft.rooms.find((item) => item.id === roomId)?.name ?? roomId}: {load} 节
                  </Text>
                </List.Item>
              )}
            />
          </Card>
        </Col>
        <Col xs={24} lg={8}>
          <Card size="small" title="班级分布">
            <List
              size="small"
              dataSource={Object.entries(healthSummary.classLoad)}
              locale={{ emptyText: "暂无数据" }}
              renderItem={([classId, load]) => (
                <List.Item>
                  <Text>
                    {draft.classes.find((item) => item.id === classId)?.name ?? classId}: {load} 节
                  </Text>
                </List.Item>
              )}
            />
          </Card>
        </Col>
      </Row>
    </Card>
  );

  const renderStep = () => {
    switch (currentStep) {
      case 0:
        return renderBasicStep();
      case 1:
        return renderFormatStep();
      case 2:
        return renderClassesStep();
      case 3:
        return renderResourcesStep();
      case 4:
        return renderRequirementsStep();
      case 5:
        return renderScheduleStep();
      case 6:
        return renderViewStep();
      default:
        return null;
    }
  };

  return (
    <div className="workspace-shell">
      <div className="workspace-header">
        <div>
          <Button type="link" icon={<ArrowLeftOutlined />} onClick={onBack}>
            返回项目列表
          </Button>
          <Title level={3} style={{ marginBottom: 0 }}>{draft.meta.name}</Title>
          <Text>{draft.meta.schoolName} / {draft.meta.termName}</Text>
        </div>
        <Space>
          <Button
            onClick={() =>
              void projectService
                .exportProjectBackup(draft.meta.id, draft.meta.name)
                .then(() => message.success("项目备份已导出"))
                .catch((error) => message.error(`导出备份失败: ${String(error)}`))
            }
          >
            导出备份
          </Button>
          <Button icon={<SaveOutlined />} loading={saving} onClick={() => void persistProject(draft)}>
            保存项目
          </Button>
        </Space>
      </div>

      <Card className="workspace-card">
        <Steps current={currentStep} items={STEP_TITLES.map((title, index) => ({
          title,
          status: progressForStep(draft, index) ? "finish" : index === currentStep ? "process" : "wait",
        }))} onChange={handleStepChange} />
      </Card>

      <div className="workspace-content">{renderStep()}</div>

      <Card className="workspace-card">
        <Row justify="space-between" align="middle">
          <Col>
            <Button disabled={currentStep === 0} icon={<ArrowLeftOutlined />} onClick={() => setCurrentStep((value) => value - 1)}>
              上一步
            </Button>
          </Col>
          <Col>
            <Text>
              第 {currentStep + 1} / {STEP_TITLES.length} 步
            </Text>
          </Col>
          <Col>
            <Space>
              <Button icon={<SaveOutlined />} loading={saving} onClick={() => void persistProject(draft)}>
                保存
              </Button>
              <Button type="primary" icon={<ArrowRightOutlined />} onClick={() => void goNext()} disabled={currentStep === STEP_TITLES.length - 1}>
                下一步
              </Button>
            </Space>
          </Col>
        </Row>
      </Card>

      <Modal title={gradeModal.item ? "编辑年级" : "新增年级"} open={gradeModal.open} onCancel={() => setGradeModal({ open: false })} onOk={() => void gradeForm.validateFields().then((values) => {
        updateDraft((current) => {
          const grades = gradeModal.item
            ? current.grades.map((item) => item.id === gradeModal.item?.id ? { ...gradeModal.item, ...values } : item)
            : [...current.grades, { id: uuidv4(), order: current.grades.length + 1, ...values }];
          return resetSchedule({ ...current, grades });
        });
        setGradeModal({ open: false });
      })}>
        <Form form={gradeForm} layout="vertical">
          <Form.Item name="name" label="年级名称" rules={[{ required: true, message: "请输入年级名称" }]}><Input /></Form.Item>
          <Form.Item name="description" label="备注"><Input.TextArea rows={3} /></Form.Item>
        </Form>
      </Modal>

      <Modal title={classModal.item ? "编辑班级" : "新增班级"} open={classModal.open} onCancel={() => setClassModal({ open: false })} onOk={() => void classForm.validateFields().then((values) => {
        updateDraft((current) => {
          const next = classModal.item
            ? current.classes.map((item) => item.id === classModal.item?.id ? { ...classModal.item, ...values } : item)
            : [...current.classes, { id: uuidv4(), ...values }];
          return resetSchedule({ ...current, classes: next });
        });
        setClassModal({ open: false });
      })}>
        <Form form={classForm} layout="vertical">
          <Form.Item name="gradeId" label="所属年级" rules={[{ required: true, message: "请选择年级" }]}><Select options={draft.grades.map((item) => ({ label: item.name, value: item.id }))} /></Form.Item>
          <Form.Item name="classNumber" label="班号" rules={[{ required: true, message: "请输入班号" }]}><InputNumber min={1} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="name" label="班级名称" rules={[{ required: true, message: "请输入班级名称" }]}><Input /></Form.Item>
          <Form.Item name="studentCount" label="学生人数" rules={[{ required: true, message: "请输入人数" }]}><InputNumber min={1} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="classTeacher" label="班主任"><Input /></Form.Item>
          <Form.Item name="description" label="备注"><Input.TextArea rows={3} /></Form.Item>
        </Form>
      </Modal>

      <Modal title={subjectModal.item ? "编辑科目" : "新增科目"} open={subjectModal.open} onCancel={() => setSubjectModal({ open: false })} onOk={() => void subjectForm.validateFields().then((values) => {
        updateDraft((current) => {
          const subjectValue = {
            ...values,
            requiresSpecialRoom: Boolean(values.requiresSpecialRoom),
          };
          const subjects = subjectModal.item
            ? current.subjects.map((item) => item.id === subjectModal.item?.id ? { ...subjectModal.item, ...subjectValue } : item)
            : [...current.subjects, { id: uuidv4(), ...subjectValue }];
          return resetSchedule({ ...current, subjects });
        });
        setSubjectModal({ open: false });
      })}>
        <Form form={subjectForm} layout="vertical" initialValues={{ color: SUBJECT_COLORS[0], weeklyHoursDefault: 4, requiresSpecialRoom: false }}>
          <Form.Item name="name" label="科目名称" rules={[{ required: true, message: "请输入科目名称" }]}><Input /></Form.Item>
          <Form.Item name="code" label="科目代码" rules={[{ required: true, message: "请输入科目代码" }]}><Input /></Form.Item>
          <Form.Item name="weeklyHoursDefault" label="默认周课时" rules={[{ required: true, message: "请输入默认周课时" }]}><InputNumber min={1} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="color" label="显示颜色" rules={[{ required: true, message: "请选择颜色" }]}><Select options={SUBJECT_COLORS.map((item) => ({ label: item, value: item }))} /></Form.Item>
          <Form.Item name="requiresSpecialRoom" label="需要特殊教室" valuePropName="checked"><Switch /></Form.Item>
        </Form>
      </Modal>

      <Modal title={teacherModal.item ? "编辑教师" : "新增教师"} open={teacherModal.open} onCancel={() => setTeacherModal({ open: false })} onOk={() => void teacherForm.validateFields().then((values) => {
        updateDraft((current) => {
          const teacherValue = {
            ...values,
            unavailableSlots: parseTimeSlotValues(values.unavailableSlots),
          };
          const teachers = teacherModal.item
            ? current.teachers.map((item) => item.id === teacherModal.item?.id ? { ...teacherModal.item, ...teacherValue } : item)
            : [...current.teachers, { id: uuidv4(), ...teacherValue }];
          return resetSchedule({ ...current, teachers });
        });
        setTeacherModal({ open: false });
      })}>
        <Form form={teacherForm} layout="vertical" initialValues={{ maxLessonsPerWeek: 20, subjectIds: [], unavailableSlots: [] }}>
          <Form.Item name="name" label="教师姓名" rules={[{ required: true, message: "请输入教师姓名" }]}><Input /></Form.Item>
          <Form.Item name="subjectIds" label="可授科目" rules={[{ required: true, message: "请选择至少一个科目" }]}><Select mode="multiple" options={draft.subjects.map((item) => ({ label: item.name, value: item.id }))} /></Form.Item>
          <Form.Item name="maxLessonsPerWeek" label="周课时上限" rules={[{ required: true, message: "请输入周课时上限" }]}><InputNumber min={1} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="unavailableSlots" label="不可排时段"><Select mode="multiple" options={slotOptions} /></Form.Item>
        </Form>
      </Modal>

      <Modal title={roomModal.item ? "编辑教室" : "新增教室"} open={roomModal.open} onCancel={() => setRoomModal({ open: false })} onOk={() => void roomForm.validateFields().then((values) => {
        updateDraft((current) => {
          const roomValue = {
            ...values,
            unavailableSlots: parseTimeSlotValues(values.unavailableSlots),
          };
          const rooms = roomModal.item
            ? current.rooms.map((item) => item.id === roomModal.item?.id ? { ...roomModal.item, ...roomValue } : item)
            : [...current.rooms, { id: uuidv4(), ...roomValue }];
          return resetSchedule({ ...current, rooms });
        });
        setRoomModal({ open: false });
      })}>
        <Form form={roomForm} layout="vertical" initialValues={{ roomType: ROOM_TYPES[0], capacity: 40, unavailableSlots: [] }}>
          <Form.Item name="name" label="教室名称" rules={[{ required: true, message: "请输入教室名称" }]}><Input /></Form.Item>
          <Form.Item name="roomType" label="教室类型" rules={[{ required: true, message: "请选择教室类型" }]}><Select options={ROOM_TYPES.map((item) => ({ label: item, value: item }))} /></Form.Item>
          <Form.Item name="capacity" label="教室容量" rules={[{ required: true, message: "请输入教室容量" }]}><InputNumber min={1} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="unavailableSlots" label="不可用时段"><Select mode="multiple" options={slotOptions} /></Form.Item>
        </Form>
      </Modal>

      <Modal title={requirementModal.item ? "编辑课程需求" : "新增课程需求"} open={requirementModal.open} onCancel={() => setRequirementModal({ open: false })} onOk={() => void requirementForm.validateFields().then((values) => {
        updateDraft((current) => {
          const requirementValue = {
            ...values,
            candidateTeacherIds: values.candidateTeacherIds ?? [],
            assignedTeacherId: values.assignedTeacherId ?? null,
            preferredRoomType: values.preferredRoomType ?? null,
            preferDoublePeriods: Boolean(values.preferDoublePeriods),
          };
          const requirements = requirementModal.item
            ? current.requirements.map((item) => item.id === requirementModal.item?.id ? { ...requirementModal.item, ...requirementValue } : item)
            : [...current.requirements, { id: uuidv4(), ...requirementValue }];
          return resetSchedule({ ...current, requirements });
        });
        setRequirementModal({ open: false });
      })}>
        <Form form={requirementForm} layout="vertical" initialValues={{ weeklyLessons: 4, candidateTeacherIds: [], preferDoublePeriods: false }}>
          <Form.Item name="classId" label="班级" rules={[{ required: true, message: "请选择班级" }]}><Select options={draft.classes.map((item) => ({ label: item.name, value: item.id }))} /></Form.Item>
          <Form.Item name="subjectId" label="科目" rules={[{ required: true, message: "请选择科目" }]}><Select options={draft.subjects.map((item) => ({ label: item.name, value: item.id }))} /></Form.Item>
          <Form.Item name="weeklyLessons" label="每周课时" rules={[{ required: true, message: "请输入周课时" }]}><InputNumber min={1} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="assignedTeacherId" label="指定教师"><Select allowClear options={draft.teachers.map((item) => ({ label: item.name, value: item.id }))} /></Form.Item>
          <Form.Item name="candidateTeacherIds" label="候选教师"><Select mode="multiple" options={draft.teachers.map((item) => ({ label: item.name, value: item.id }))} /></Form.Item>
          <Form.Item name="preferredRoomType" label="偏好教室类型"><Select allowClear options={ROOM_TYPES.map((item) => ({ label: item, value: item }))} /></Form.Item>
          <Form.Item name="preferDoublePeriods" label="优先连排" valuePropName="checked"><Switch /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
