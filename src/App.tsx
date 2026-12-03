import { useEffect, useState } from "react";
import {
  App as AntdApp,
  Button,
  Dropdown,
  Form,
  Input,
  Modal,
  Spin,
} from "antd";
import {
  ArrowRightOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  EllipsisOutlined,
  FolderOpenOutlined,
  PlusOutlined,
  ReloadOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import SchedulerWorkspace from "./components/SchedulerWorkspace";
import { projectService } from "./services/projectService";
import { ProjectDocument, ProjectSummary, formatDateTime } from "./types";
import "./App.css";

function App() {
  const { message, modal } = AntdApp.useApp();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeProject, setActiveProject] = useState<ProjectDocument | null>(null);
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [form] = Form.useForm<{ name: string; schoolName: string; termName: string }>();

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
    return <SchedulerWorkspace
      project={activeProject}
      onBack={() => setActiveProject(null)}
      onProjectUpdated={async (project) => {
        setActiveProject(project);
        await refreshProjects();
      }}
    />;
  }

  return (
    <>
      <div className="home-shell">
        <header className="home-topbar">
          <div className="desktop-brand home-brand"><span className="brand-icon"><CalendarOutlined /></span><span>教务排课</span></div>
          <div className="page-actions">
            <Button icon={<ReloadOutlined />} onClick={() => void refreshProjects()}>刷新</Button>
            <Button icon={<UploadOutlined />} onClick={() => void handleImportBackup()}>导入备份</Button>
          </div>
        </header>
        <main className="home-main">
          <div className="home-intro">
            <div><h1>学期项目</h1><p>打开一个学期，继续排课或调整现有课表。</p></div>
            <Button size="large" type="primary" icon={<PlusOutlined />} onClick={() => setModalVisible(true)}>新建学期项目</Button>
          </div>
          <div className="home-stats">
            <div><span className="metric-icon"><FolderOpenOutlined /></span><span>全部项目</span><strong>{projects.length}</strong></div>
            <div><span className="metric-icon mint"><CheckCircleOutlined /></span><span>已排完</span><strong>{projects.filter((item) => item.status === "scheduled").length}</strong></div>
            <div><span className="metric-icon amber"><ClockCircleOutlined /></span><span>有冲突或缺课</span><strong>{projects.filter((item) => item.conflictCount || item.unscheduledCount).length}</strong></div>
          </div>
          {loading ? (
            <div className="center-shell"><Spin size="large" /></div>
          ) : projects.length === 0 ? (
            <div className="surface home-empty">
              <CalendarOutlined />
              <h2>还没有学期项目</h2>
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalVisible(true)}>新建第一个项目</Button>
            </div>
          ) : (
            <div className="project-grid">
              {projects.map((project) => (
                <article className="surface project-tile" key={project.id}>
                  <header>
                    <span className="project-icon"><CalendarOutlined /></span>
                    <span className={`project-status status-${project.status}`}>
                      {project.status === "scheduled" ? "已排完" : project.status === "warning" ? "待处理" : "待排课"}
                    </span>
                    <Dropdown trigger={["click"]} menu={{ items: [
                      { key: "edit", label: "编辑信息", icon: <EditOutlined /> },
                      { key: "backup", label: "导出备份", icon: <DownloadOutlined /> },
                      { key: "duplicate", label: "复制项目", icon: <CopyOutlined /> },
                      { type: "divider" },
                      { key: "delete", label: "删除项目", icon: <DeleteOutlined />, danger: true },
                    ], onClick: ({ key }) => {
                      if (key === "edit") {
                        setEditingProjectId(project.id);
                        form.setFieldsValue({ name: project.name, schoolName: project.schoolName, termName: project.termName });
                        setModalVisible(true);
                      } else if (key === "backup") {
                        void projectService.exportProjectBackup(project.id, project.name).then((exported) => {
                          if (exported) message.success("备份已导出");
                        }).catch((error) => message.error(`导出备份失败: ${String(error)}`));
                      } else if (key === "duplicate") {
                        void handleDuplicate(project.id, project.name);
                      } else if (key === "delete") {
                        modal.confirm({ title: "删除这个学期项目？", content: "如需保留课表，请先导出备份。",
                          okText: "删除", cancelText: "取消", okButtonProps: { danger: true }, onOk: () => handleDelete(project.id) });
                      }
                    } }}>
                      <Button type="text" icon={<EllipsisOutlined />} aria-label={`${project.name}的更多操作`} />
                    </Dropdown>
                  </header>
                  <h2>{project.name}</h2>
                  <p>{[project.schoolName, project.termName].filter(Boolean).join(" · ")}</p>
                  <dl className="project-numbers">
                    <div><dt>班级</dt><dd>{project.classCount}</dd></div>
                    <div><dt>教师</dt><dd>{project.teacherCount}</dd></div>
                    <div><dt>课程需求</dt><dd>{project.requirementCount}</dd></div>
                  </dl>
                  {project.status === "warning" && <p className="project-issues">{project.conflictCount} 项冲突 · {project.unscheduledCount} 项未完成需求</p>}
                  <footer>
                    <span>更新于 {formatDateTime(project.updatedAt)}</span>
                    <Button type="primary" ghost loading={openProjectId === project.id}
                      onClick={() => void openProject(project.id)}>打开工作台 <ArrowRightOutlined /></Button>
                  </footer>
                </article>
              ))}
            </div>
          )}
        </main>
      </div>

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
    </>
  );
}

export default App;
