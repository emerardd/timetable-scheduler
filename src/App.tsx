import { useEffect, useState } from "react";
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Col,
  Empty,
  Form,
  Input,
  Layout,
  Modal,
  Progress,
  Row,
  Space,
  Spin,
  Statistic,
  Tag,
  Typography,
  message,
} from "antd";
import {
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  FolderOpenOutlined,
  PlusOutlined,
  ReloadOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import SchedulerWorkspace from "./components/SchedulerWorkspace";
import { projectService } from "./services/projectService";
import { ProjectDocument, ProjectSummary, formatDateTime, getHealthColor } from "./types";
import "./App.css";

const { Header, Content } = Layout;
const { Title, Text } = Typography;

function App() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeProject, setActiveProject] = useState<ProjectDocument | null>(null);
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [form] = Form.useForm<{ name: string; schoolName: string; termName: string }>();
  const latestOpenedId = [...projects]
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))[0]?.id;

  const refreshProjects = async () => {
    setLoading(true);
    try {
      const result = await projectService.listProjects();
      setProjects(result);
    } catch (error) {
      message.error(`加载项目失败: ${String(error)}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshProjects();
  }, []);

  const openProject = async (projectId: string) => {
    setOpenProjectId(projectId);
    try {
      const project = await projectService.loadProject(projectId);
      setActiveProject(project);
      await refreshProjects();
    } catch (error) {
      message.error(`打开项目失败: ${String(error)}`);
    } finally {
      setOpenProjectId(null);
    }
  };

  const handleCreate = async () => {
    try {
      const values = await form.validateFields();
      const project = editingProjectId
        ? await (async () => {
            const existing = await projectService.loadProject(editingProjectId);
            return projectService.saveProject({
              ...existing,
              meta: {
                ...existing.meta,
                name: values.name,
                schoolName: values.schoolName,
                termName: values.termName,
              },
            });
          })()
        : await projectService.createProject(values.name, values.schoolName, values.termName);
      setModalVisible(false);
      setEditingProjectId(null);
      form.resetFields();
      setActiveProject(project);
      await refreshProjects();
      message.success(editingProjectId ? "项目已更新" : "项目已创建");
    } catch (error) {
      if (error instanceof Error && error.message) {
        message.error(error.message);
      }
    }
  };

  const handleDelete = async (projectId: string) => {
    try {
      await projectService.deleteProject(projectId);
      if (activeProject?.meta.id === projectId) {
        setActiveProject(null);
      }
      await refreshProjects();
      message.success("项目已删除");
    } catch (error) {
      message.error(`删除项目失败: ${String(error)}`);
    }
  };

  const handleDuplicate = async (projectId: string, name: string) => {
    try {
      const duplicated = await projectService.duplicateProject(projectId, `${name} - 副本`);
      await refreshProjects();
      setActiveProject(duplicated);
      message.success("项目已复制");
    } catch (error) {
      message.error(`复制项目失败: ${String(error)}`);
    }
  };

  const handleImportBackup = async () => {
    try {
      const imported = await projectService.importProjectBackup();
      if (!imported) return;
      await refreshProjects();
      setActiveProject(imported);
      message.success("备份已导入");
    } catch (error) {
      message.error(`导入备份失败: ${String(error)}`);
    }
  };

  if (activeProject) {
    return (
      <AntdApp>
        <SchedulerWorkspace
          project={activeProject}
          onBack={() => setActiveProject(null)}
          onProjectUpdated={async (project) => {
            setActiveProject(project);
            await refreshProjects();
          }}
        />
      </AntdApp>
    );
  }

  return (
    <AntdApp>
      <Layout className="app-shell">
        <Header className="app-header-bar">
          <div>
            <Title level={3} style={{ color: "#fff", margin: 0 }}>
              教务排课桌面系统
            </Title>
            <Text style={{ color: "rgba(255,255,255,0.72)" }}>
              Tauri 本地项目流、排课、校验与导出一体化
            </Text>
          </div>
          <Space>
            <Button icon={<ReloadOutlined />} onClick={() => void refreshProjects()}>
              刷新
            </Button>
            <Button icon={<UploadOutlined />} onClick={() => void handleImportBackup()}>
              导入备份
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalVisible(true)}>
              新建项目
            </Button>
          </Space>
        </Header>
        <Content className="app-content-shell">
          <Row gutter={[20, 20]}>
            <Col xs={24} xl={8}>
              <Card>
                <Space direction="vertical" size="large" style={{ width: "100%" }}>
                  <Statistic title="项目总数" value={projects.length} />
                  <Statistic
                    title="已完成排课"
                    value={projects.filter((item) => item.lessonCount > 0).length}
                  />
                  <Statistic
                    title="存在风险项目"
                    value={projects.filter((item) => item.healthStatus !== "healthy").length}
                  />
                </Space>
              </Card>
              <Alert
                style={{ marginTop: 20 }}
                type="info"
                showIcon
                message="当前交付形态"
                description="这里默认以 Tauri 桌面版为唯一主交付形态。项目、备份、导出都走本地文件和 Tauri 命令。"
              />
            </Col>
            <Col xs={24} xl={16}>
              <Card title="项目工作台">
                {loading ? (
                  <div className="center-shell">
                    <Spin size="large" />
                  </div>
                ) : projects.length === 0 ? (
                  <Empty description="还没有项目，先创建一个排课项目吧" />
                ) : (
                  <Space direction="vertical" size="middle" style={{ width: "100%" }}>
                    {projects.map((project) => (
                      <Card
                        key={project.id}
                        className="project-card"
                        size="small"
                        title={
                          <Space>
                            <span>{project.name}</span>
                            {project.id === latestOpenedId ? <Tag color="blue">最近打开</Tag> : null}
                            <Tag color={getHealthColor(project.healthStatus)}>{project.healthStatus}</Tag>
                            <Tag>{project.status}</Tag>
                          </Space>
                        }
                        extra={<Text type="secondary">{project.schoolName} / {project.termName}</Text>}
                      >
                        <Row gutter={[16, 16]}>
                          <Col xs={24} md={12}>
                            <Progress percent={project.progressPercent} />
                            <Space wrap size={[8, 8]}>
                              <Tag>年级 {project.gradeCount}</Tag>
                              <Tag>班级 {project.classCount}</Tag>
                              <Tag>科目 {project.subjectCount}</Tag>
                              <Tag>教师 {project.teacherCount}</Tag>
                              <Tag>教室 {project.roomCount}</Tag>
                              <Tag>需求 {project.requirementCount}</Tag>
                              <Tag color={project.lessonCount > 0 ? "green" : "default"}>
                                已排 {project.lessonCount}
                              </Tag>
                              <Tag color={project.unscheduledCount > 0 ? "orange" : "default"}>
                                未排 {project.unscheduledCount}
                              </Tag>
                              <Tag color={project.conflictCount > 0 ? "red" : "default"}>
                                冲突 {project.conflictCount}
                              </Tag>
                            </Space>
                          </Col>
                          <Col xs={24} md={12}>
                            <div className="summary-text">
                              <div>更新时间：{formatDateTime(project.updatedAt)}</div>
                              <div>最近打开：{formatDateTime(project.lastOpenedAt)}</div>
                            </div>
                            <Space style={{ marginTop: 12 }}>
                              <Button
                                type="primary"
                                icon={<FolderOpenOutlined />}
                                loading={openProjectId === project.id}
                                onClick={() => void openProject(project.id)}
                              >
                                打开
                              </Button>
                              <Button
                                icon={<DownloadOutlined />}
                                onClick={() =>
                                  void projectService.exportProjectBackup(project.id, project.name).then(() => {
                                    message.success("备份已导出");
                                  }).catch((error) => {
                                    message.error(`导出备份失败: ${String(error)}`);
                                  })
                                }
                              >
                                备份
                              </Button>
                              <Button
                                icon={<EditOutlined />}
                                onClick={() => {
                                  setEditingProjectId(project.id);
                                  form.setFieldsValue({
                                    name: project.name,
                                    schoolName: project.schoolName,
                                    termName: project.termName,
                                  });
                                  setModalVisible(true);
                                }}
                              >
                                编辑
                              </Button>
                              <Button
                                icon={<CopyOutlined />}
                                onClick={() => void handleDuplicate(project.id, project.name)}
                              >
                                复制
                              </Button>
                              <Button danger icon={<DeleteOutlined />} onClick={() => void handleDelete(project.id)}>
                                删除
                              </Button>
                            </Space>
                          </Col>
                        </Row>
                      </Card>
                    ))}
                  </Space>
                )}
              </Card>
            </Col>
          </Row>
        </Content>
      </Layout>

      <Modal
        title={editingProjectId ? "编辑项目" : "新建项目"}
        open={modalVisible}
        okText={editingProjectId ? "保存" : "创建"}
        cancelText="取消"
        onOk={() => void handleCreate()}
        onCancel={() => {
          setModalVisible(false);
          setEditingProjectId(null);
          form.resetFields();
        }}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="项目名称" rules={[{ required: true, message: "请输入项目名称" }]}>
            <Input placeholder="例如：2026 春季排课" />
          </Form.Item>
          <Form.Item
            name="schoolName"
            label="学校名称"
            rules={[{ required: true, message: "请输入学校名称" }]}
          >
            <Input placeholder="例如：第一中学" />
          </Form.Item>
          <Form.Item
            name="termName"
            label="学期名称"
            rules={[{ required: true, message: "请输入学期名称" }]}
          >
            <Input placeholder="例如：2026 春季学期" />
          </Form.Item>
        </Form>
      </Modal>
    </AntdApp>
  );
}

export default App;
