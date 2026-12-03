import { useState, type Dispatch, type SetStateAction } from "react";
import dayjs from "dayjs";
import {
  Alert, App as AntdApp, Button, Card, Col, Descriptions, Divider, Form, Input, InputNumber, List, Modal,
  Row, Select, Space, Switch, Table, Tabs, Tag, TimePicker, Typography, Upload,
} from "antd";
import { SaveOutlined, UploadOutlined } from "@ant-design/icons";
import { v4 as uuidv4 } from "uuid";
import { downloadImportTemplate } from "../services/workbookImport";
import {
  type ClassInfo, type Grade, type ProjectDocument, type Requirement, type Room, type Subject, type Teacher,
  ROOM_TYPES, SUBJECT_COLORS, formatDateTime, parseTimeSlotValues, stringifyTimeSlots,
} from "../types";

const { Title, Text } = Typography;

export type SettingsSection = "info" | "time" | "classes" | "resources" | "requirements";
export type ImportKind = "classes" | "teachers" | "requirements";

interface ProjectSettingsProps {
  section: SettingsSection;
  draft: ProjectDocument;
  busy: boolean;
  slotOptions: { label: string; value: string }[];
  updateDraft: (updater: (draft: ProjectDocument) => ProjectDocument) => void;
  onSave: (project: ProjectDocument, message?: string) => Promise<ProjectDocument | null>;
  onImport: (kind: ImportKind, file: File) => void;
}

type ModalState<T> = {
  open: boolean;
  item?: T;
};

export function markScheduleDirty(project: ProjectDocument): ProjectDocument {
  return {
    ...project,
    meta: {
      ...project.meta,
      status: "draft",
    },
    schedule: {
      ...project.schedule,
      conflicts: [],
      warnings: [],
      unscheduled: [],
      generationInfo: {
        ...project.schedule.generationInfo,
        totalRequirements: project.requirements.length,
        scheduledLessons: project.schedule.lessons.length,
        unscheduledCount: 0,
      },
    },
  };
}

export function ProjectSettings({
  section, draft, busy, slotOptions, updateDraft, onSave, onImport,
}: ProjectSettingsProps) {
  const { message } = AntdApp.useApp();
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

  const saveBasicInfo = () =>
    onSave(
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
      return { ...current, grades: normalized };
    });
  };

  const importButtons = (kind: "classes" | "teachers" | "requirements", label: string) => (
    <>
      <Button onClick={() => downloadImportTemplate(kind)}>下载{label}模板</Button>
      <Upload accept=".xlsx,.xls" showUploadList={false} disabled={busy} beforeUpload={(file) => {
        onImport(kind, file);
        return false;
      }}>
        <Button icon={<UploadOutlined />} disabled={busy}>导入{label}</Button>
      </Upload>
    </>
  );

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
                markScheduleDirty({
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
                markScheduleDirty({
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
            value={dayjs(`2000-01-01T${draft.format.startTime}:00`)}
            onChange={(value) =>
              updateDraft((current) => ({
                ...current,
                format: { ...current.format, startTime: value?.format("HH:mm") ?? "08:00" },
              }))
            }
          />
        </Col>
      </Row>
      <Card
        size="small"
        title="休息时段"
        style={{ marginTop: 16 }}
        extra={<Button
          disabled={draft.format.breakTimes.length >= draft.format.periodsPerDay - 1}
          onClick={() => updateDraft((current) => {
            const afterPeriod = Array.from({ length: current.format.periodsPerDay - 1 }, (_, index) => index + 1)
              .find((period) => !current.format.breakTimes.some((item) => item.afterPeriod === period));
            if (!afterPeriod) return current;
            current.format.breakTimes.push({ afterPeriod, duration: 10, name: "休息" });
            return markScheduleDirty(current);
          })}
        >添加休息时段</Button>}
      >
        <Space direction="vertical">
          <Text type="secondary">休息计入上课时间，连堂安排在同一休息时段的前面或后面。</Text>
          {draft.format.breakTimes.map((item, index) => (
            <Space key={index} wrap>
              <Select
                aria-label="休息前的节次"
                value={item.afterPeriod}
                options={Array.from({ length: draft.format.periodsPerDay - 1 }, (_, offset) => offset + 1)
                  .filter((period) => period === item.afterPeriod || !draft.format.breakTimes.some((entry) => entry.afterPeriod === period))
                  .map((period) => ({ label: `第${period}节后`, value: period }))}
                onChange={(value) => updateDraft((current) => {
                  current.format.breakTimes[index].afterPeriod = value;
                  return markScheduleDirty(current);
                })}
              />
              <InputNumber aria-label="休息分钟数" min={1} max={180} precision={0} value={item.duration}
                onChange={(value) => updateDraft((current) => {
                  current.format.breakTimes[index].duration = value ?? 10;
                  return markScheduleDirty(current);
                })} />
              <Text>分钟</Text>
              <Button type="text" danger onClick={() => updateDraft((current) => {
                current.format.breakTimes.splice(index, 1);
                return markScheduleDirty(current);
              })}>删除</Button>
            </Space>
          ))}
        </Space>
      </Card>
      <Alert
        style={{ marginTop: 20 }}
        showIcon
        type="info"
        message="课表周期约束"
        description="课表按周重复。修改每天节数或休息时段后，请检查已有课程是否仍在有效时段内。"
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
            {importButtons("classes", "班级")}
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
                          return markScheduleDirty({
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
                      return markScheduleDirty({ ...current, classes });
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
                            markScheduleDirty({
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
                                markScheduleDirty({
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
                extra={<Space wrap>
                  {importButtons("teachers", "教师")}
                  <Button onClick={() => openEditModal(setTeacherModal, undefined, () => teacherForm.resetFields())}>新增教师</Button>
                </Space>}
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
                                markScheduleDirty({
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
                                markScheduleDirty({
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
            <Space wrap>
              {importButtons("requirements", "课程需求")}
              <Button
                onClick={() =>
                  updateDraft((current) =>
                    markScheduleDirty({
                      ...current,
                      requirements: [...current.requirements, ...current.classes.flatMap((classInfo) =>
                        current.subjects
                          .filter((subject) => subject.weeklyHoursDefault > 0 &&
                            !current.requirements.some((item) => item.classId === classInfo.id && item.subjectId === subject.id))
                          .map((subject) => ({
                            id: uuidv4(),
                            classId: classInfo.id,
                            subjectId: subject.id,
                            weeklyLessons: subject.weeklyHoursDefault,
                            assignedTeacherId: null,
                            candidateTeacherIds: current.teachers
                              .filter((teacher) => teacher.subjectIds.includes(subject.id))
                              .map((teacher) => teacher.id),
                            preferredRoomType: null,
                            preferDoublePeriods: subject.requiresSpecialRoom,
                          }))
                      )],
                    })
                  )
                }
              >
                补齐默认课程需求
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
                        markScheduleDirty({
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

  const renderSettings = () => {
    switch (section) {
      case "info": return renderBasicStep();
      case "time": return renderFormatStep();
      case "classes": return renderClassesStep();
      case "resources": return renderResourcesStep();
      case "requirements": return renderRequirementsStep();
      default: return null;
    }
  };

  return (
    <>
      {renderSettings()}
      <Modal title={gradeModal.item ? "编辑年级" : "新增年级"} open={gradeModal.open} onCancel={() => setGradeModal({ open: false })} onOk={() => void gradeForm.validateFields().then((values) => {
        updateDraft((current) => {
          const grades = gradeModal.item
            ? current.grades.map((item) => item.id === gradeModal.item?.id ? { ...gradeModal.item, ...values } : item)
            : [...current.grades, { id: uuidv4(), order: current.grades.length + 1, ...values }];
          return markScheduleDirty({ ...current, grades });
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
          return markScheduleDirty({ ...current, classes: next });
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
          return markScheduleDirty({ ...current, subjects });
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
          return markScheduleDirty({ ...current, teachers });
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
          return markScheduleDirty({ ...current, rooms });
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
          return markScheduleDirty({ ...current, requirements });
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
    </>
  );
}
