# 教务排课桌面系统

一个基于 `Tauri + React + TypeScript + Rust` 的本地单机排课工具，当前版本聚焦于学校内部使用的桌面端流程：

- 项目管理与本地 JSON 持久化
- 年级、班级、科目、教师、教室 CRUD
- 课程需求配置
- 启发式自动排课
- 冲突校验与未排课提示
- 手动移动 / 互换课程
- 班级、教师、教室、总览课表视图
- 课表导出为 CSV / Excel
- 项目备份导入导出

## 当前架构

- 前端负责界面、表单和工作区交互
- Tauri / Rust 负责项目存储、自动排课、校验和导出写盘
- 唯一持久化对象为 `ProjectDocument`

## 开发命令

```bash
npm run typecheck
npm run lint
npm run build
npm run tauri dev
npm run check:rust
```

## 当前限制

- 仅支持本地单机使用
- 只支持按周排课，不支持单双周、周次差异课
- 只支持固定行政班排课，不支持复杂走班
- PDF 导出未纳入首批范围
- 自动排课目前采用可解释的启发式策略，不是最优求解器

## 主要目录

- `src/App.tsx`: 项目列表与应用壳
- `src/components/SchedulerWorkspace.tsx`: 7 步工作区主流程
- `src/services/projectService.ts`: Tauri 命令封装
- `src/types/index.ts`: 前后端共享的前端类型镜像
- `src-tauri/src/lib.rs`: 项目存储、排课、校验、导出命令

## 验证状态

- Rust 侧已通过 `cargo check`
- 当前环境缺少可用的 `npm`，因此前端 `typecheck/build` 需要在有 Node.js 的环境中运行确认
