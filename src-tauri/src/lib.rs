use csv::Writer;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Manager, State};

static ID_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TimeSlot {
    pub day: u8,
    pub period: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BreakTime {
    pub after_period: u8,
    pub duration: u16,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimetableFormat {
    pub days_per_week: u8,
    pub periods_per_day: u8,
    pub period_duration: u16,
    pub start_time: String,
    pub break_times: Vec<BreakTime>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectMeta {
    pub id: String,
    pub name: String,
    pub school_name: String,
    pub term_name: String,
    pub status: String,
    pub created_at: u64,
    pub updated_at: u64,
    pub last_opened_at: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Grade {
    pub id: String,
    pub name: String,
    pub order: u16,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Class {
    pub id: String,
    pub grade_id: String,
    pub class_number: u16,
    pub name: String,
    pub student_count: u16,
    pub class_teacher: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Subject {
    pub id: String,
    pub name: String,
    pub code: String,
    pub color: String,
    pub weekly_hours_default: u16,
    pub requires_special_room: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Teacher {
    pub id: String,
    pub name: String,
    pub subject_ids: Vec<String>,
    pub max_lessons_per_week: u16,
    pub unavailable_slots: Vec<TimeSlot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Room {
    pub id: String,
    pub name: String,
    pub room_type: String,
    pub capacity: u16,
    pub unavailable_slots: Vec<TimeSlot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Requirement {
    pub id: String,
    pub class_id: String,
    pub subject_id: String,
    pub weekly_lessons: u16,
    pub assigned_teacher_id: Option<String>,
    pub candidate_teacher_ids: Vec<String>,
    pub preferred_room_type: Option<String>,
    pub prefer_double_periods: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lesson {
    pub id: String,
    pub requirement_id: String,
    pub class_id: String,
    pub subject_id: String,
    pub teacher_id: String,
    pub room_id: String,
    pub day: u8,
    pub period: u8,
    pub duration: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleConflict {
    pub severity: String,
    pub kind: String,
    pub message: String,
    pub lesson_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleGenerationInfo {
    pub generated_at: Option<u64>,
    pub strategy: String,
    pub total_requirements: usize,
    pub scheduled_lessons: usize,
    pub unscheduled_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnscheduledRequirement {
    pub requirement_id: String,
    pub class_id: String,
    pub subject_id: String,
    pub remaining_lessons: u16,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleData {
    pub lessons: Vec<Lesson>,
    pub conflicts: Vec<ScheduleConflict>,
    pub warnings: Vec<String>,
    pub unscheduled: Vec<UnscheduledRequirement>,
    pub generation_info: ScheduleGenerationInfo,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSettings {
    pub include_empty_slots: bool,
    pub default_format: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDocument {
    pub meta: ProjectMeta,
    pub format: TimetableFormat,
    pub grades: Vec<Grade>,
    pub classes: Vec<Class>,
    pub subjects: Vec<Subject>,
    pub teachers: Vec<Teacher>,
    pub rooms: Vec<Room>,
    pub requirements: Vec<Requirement>,
    pub schedule: ScheduleData,
    pub export_settings: ExportSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub id: String,
    pub name: String,
    pub school_name: String,
    pub term_name: String,
    pub status: String,
    pub created_at: u64,
    pub updated_at: u64,
    pub last_opened_at: Option<u64>,
    pub progress_percent: u8,
    pub health_status: String,
    pub grade_count: usize,
    pub class_count: usize,
    pub subject_count: usize,
    pub teacher_count: usize,
    pub room_count: usize,
    pub requirement_count: usize,
    pub lesson_count: usize,
    pub unscheduled_count: usize,
    pub conflict_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedClassRow {
    pub grade: String,
    pub class_number: u16,
    pub class_name: String,
    pub student_count: u16,
    pub class_teacher: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedClassesResult {
    pub grades: Vec<Grade>,
    pub classes: Vec<Class>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportScheduleRequest {
    pub project: ProjectDocument,
    pub export_type: String,
    pub format: String,
    pub target_id: Option<String>,
    pub path: String,
    pub include_empty_slots: bool,
    pub workbook_base64: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectIndex {
    pub recent_project_id: Option<String>,
    pub projects: Vec<ProjectSummary>,
}

pub struct AppState {
    data_dir: PathBuf,
}

impl AppState {
    pub fn new(app: &AppHandle) -> Result<Self, String> {
        let data_dir = app
            .path()
            .app_data_dir()
            .map_err(|err| format!("无法获取数据目录: {err}"))?
            .join("projects");
        fs::create_dir_all(&data_dir).map_err(|err| format!("无法创建数据目录: {err}"))?;
        Ok(Self { data_dir })
    }

    fn project_path(&self, project_id: &str) -> PathBuf {
        self.data_dir.join(format!("{project_id}.json"))
    }

    fn index_path(&self) -> PathBuf {
        self.data_dir.join("index.json")
    }

    fn load_index(&self) -> ProjectIndex {
        let path = self.index_path();
        if !path.exists() {
            return ProjectIndex {
                recent_project_id: None,
                projects: Vec::new(),
            };
        }

        fs::read_to_string(path)
            .ok()
            .and_then(|content| serde_json::from_str::<ProjectIndex>(&content).ok())
            .unwrap_or(ProjectIndex {
                recent_project_id: None,
                projects: Vec::new(),
            })
    }

    fn save_index(&self, index: &ProjectIndex) -> Result<(), String> {
        let content =
            serde_json::to_string_pretty(index).map_err(|err| format!("索引序列化失败: {err}"))?;
        fs::write(self.index_path(), content).map_err(|err| format!("写入索引失败: {err}"))
    }

    fn rebuild_index_from_files(&self) -> ProjectIndex {
        let previous = self.load_index();
        let mut projects = Vec::new();

        if let Ok(entries) = fs::read_dir(&self.data_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.file_name().and_then(|name| name.to_str()) == Some("index.json") {
                    continue;
                }
                if path.extension().and_then(|ext| ext.to_str()) != Some("json") {
                    continue;
                }

                let content = match fs::read_to_string(&path) {
                    Ok(value) => value,
                    Err(_) => continue,
                };
                let project = match serde_json::from_str::<ProjectDocument>(&content) {
                    Ok(value) => value,
                    Err(_) => continue,
                };
                projects.push(summary_from_project(&project));
            }
        }

        let recent_project_id = previous.recent_project_id.filter(|recent_id| {
            projects.iter().any(|project| project.id == *recent_id)
        });

        ProjectIndex {
            recent_project_id,
            projects,
        }
    }
}

#[tauri::command]
fn list_projects(state: State<AppState>) -> Result<Vec<ProjectSummary>, String> {
    let mut index = state.rebuild_index_from_files();
    state.save_index(&index)?;
    index.projects.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(index.projects)
}

#[tauri::command]
fn create_project(name: String, school_name: String, term_name: String, state: State<AppState>) -> Result<ProjectDocument, String> {
    let now = timestamp_now();
    let project = ProjectDocument {
        meta: ProjectMeta {
            id: generate_id(),
            name,
            school_name,
            term_name,
            status: "draft".to_string(),
            created_at: now,
            updated_at: now,
            last_opened_at: Some(now),
        },
        format: TimetableFormat {
            days_per_week: 5,
            periods_per_day: 8,
            period_duration: 45,
            start_time: "08:00".to_string(),
            break_times: vec![
                BreakTime {
                    after_period: 2,
                    duration: 20,
                    name: "课间".to_string(),
                },
                BreakTime {
                    after_period: 4,
                    duration: 80,
                    name: "午休".to_string(),
                },
            ],
        },
        grades: Vec::new(),
        classes: Vec::new(),
        subjects: Vec::new(),
        teachers: Vec::new(),
        rooms: Vec::new(),
        requirements: Vec::new(),
        schedule: empty_schedule(),
        export_settings: ExportSettings {
            include_empty_slots: true,
            default_format: "csv".to_string(),
        },
    };
    save_project(project, state)
}

#[tauri::command]
fn load_project(project_id: String, state: State<AppState>) -> Result<ProjectDocument, String> {
    let path = state.project_path(&project_id);
    if !path.exists() {
        return Err("项目不存在".to_string());
    }

    let content = fs::read_to_string(path).map_err(|err| format!("读取项目失败: {err}"))?;
    let mut project: ProjectDocument =
        serde_json::from_str(&content).map_err(|err| format!("解析项目失败: {err}"))?;
    project.meta.last_opened_at = Some(timestamp_now());
    save_project(project, state)
}

#[tauri::command]
fn save_project(mut project: ProjectDocument, state: State<AppState>) -> Result<ProjectDocument, String> {
    sanitize_project(&mut project);
    project.meta.updated_at = timestamp_now();
    if project.meta.created_at == 0 {
        project.meta.created_at = project.meta.updated_at;
    }

    let content =
        serde_json::to_string_pretty(&project).map_err(|err| format!("项目序列化失败: {err}"))?;
    fs::write(state.project_path(&project.meta.id), content)
        .map_err(|err| format!("写入项目失败: {err}"))?;

    let mut index = state.load_index();
    let summary = summary_from_project(&project);
    if let Some(existing) = index.projects.iter_mut().find(|item| item.id == project.meta.id) {
        *existing = summary;
    } else {
        index.projects.push(summary);
    }
    index.recent_project_id = Some(project.meta.id.clone());
    state.save_index(&index)?;

    Ok(project)
}

#[tauri::command]
fn delete_project(project_id: String, state: State<AppState>) -> Result<(), String> {
    let path = state.project_path(&project_id);
    if path.exists() {
        fs::remove_file(path).map_err(|err| format!("删除项目失败: {err}"))?;
    }

    let mut index = state.load_index();
    index.projects.retain(|item| item.id != project_id);
    if index.recent_project_id.as_deref() == Some(project_id.as_str()) {
        index.recent_project_id = index.projects.first().map(|item| item.id.clone());
    }
    state.save_index(&index)
}

#[tauri::command]
fn duplicate_project(project_id: String, new_name: Option<String>, state: State<AppState>) -> Result<ProjectDocument, String> {
    let mut source = load_project(project_id, state.clone())?;
    let now = timestamp_now();
    source.meta.id = generate_id();
    source.meta.name = new_name.unwrap_or_else(|| format!("{} - 副本", source.meta.name));
    source.meta.created_at = now;
    source.meta.updated_at = now;
    source.meta.last_opened_at = Some(now);

    let grade_id_map = reassign_grade_ids(&mut source.grades);
    source.classes.iter_mut().for_each(|class| {
        class.grade_id = grade_id_map
            .get(&class.grade_id)
            .cloned()
            .unwrap_or_default();
    });
    let class_id_map = reassign_class_ids(&mut source.classes);
    let subject_id_map = reassign_subject_ids(&mut source.subjects);
    let teacher_id_map = reassign_teacher_ids(&mut source.teachers);
    let room_id_map = reassign_room_ids(&mut source.rooms);

    let mut requirement_id_map = HashMap::new();
    source.requirements.iter_mut().for_each(|requirement| {
        let original_requirement_id = requirement.id.clone();
        requirement.id = generate_id();
        requirement_id_map.insert(original_requirement_id, requirement.id.clone());
        requirement.class_id = class_id_map
            .get(&requirement.class_id)
            .cloned()
            .unwrap_or_default();
        requirement.subject_id = subject_id_map
            .get(&requirement.subject_id)
            .cloned()
            .unwrap_or_default();
        requirement.assigned_teacher_id = requirement
            .assigned_teacher_id
            .as_ref()
            .and_then(|id| teacher_id_map.get(id).cloned());
        requirement.candidate_teacher_ids = requirement
            .candidate_teacher_ids
            .iter()
            .filter_map(|id| teacher_id_map.get(id).cloned())
            .collect();
    });

    source.schedule.lessons.iter_mut().for_each(|lesson| {
        lesson.id = generate_id();
        lesson.class_id = class_id_map.get(&lesson.class_id).cloned().unwrap_or_default();
        lesson.subject_id = subject_id_map.get(&lesson.subject_id).cloned().unwrap_or_default();
        lesson.teacher_id = teacher_id_map.get(&lesson.teacher_id).cloned().unwrap_or_default();
        lesson.room_id = room_id_map.get(&lesson.room_id).cloned().unwrap_or_default();
        lesson.requirement_id = requirement_id_map
            .get(&lesson.requirement_id)
            .cloned()
            .unwrap_or_default();
    });

    save_project(source, state)
}

#[tauri::command]
fn export_project_backup(project_id: String, path: String, state: State<AppState>) -> Result<(), String> {
    let project = load_project(project_id, state)?;
    let content =
        serde_json::to_string_pretty(&project).map_err(|err| format!("备份序列化失败: {err}"))?;
    fs::write(path, content).map_err(|err| format!("写入备份失败: {err}"))
}

#[tauri::command]
fn import_project_backup(path: String, state: State<AppState>) -> Result<ProjectDocument, String> {
    let content = fs::read_to_string(path).map_err(|err| format!("读取备份失败: {err}"))?;
    let mut project: ProjectDocument =
        serde_json::from_str(&content).map_err(|err| format!("解析备份失败: {err}"))?;
    let now = timestamp_now();
    project.meta.id = generate_id();
    project.meta.created_at = now;
    project.meta.updated_at = now;
    project.meta.last_opened_at = Some(now);
    project.meta.name = format!("{} - 导入", project.meta.name);
    save_project(project, state)
}

#[tauri::command]
fn import_classes_from_excel(rows: Vec<ImportedClassRow>) -> Result<ImportedClassesResult, String> {
    let mut groups: BTreeMap<String, Vec<ImportedClassRow>> = BTreeMap::new();
    for row in rows {
        if row.grade.trim().is_empty() || row.class_name.trim().is_empty() {
            continue;
        }
        groups.entry(row.grade.trim().to_string()).or_default().push(row);
    }

    let mut order = 1_u16;
    let mut grades = Vec::new();
    let mut classes = Vec::new();
    for (grade_name, mut group_rows) in groups {
        group_rows.sort_by_key(|row| row.class_number);
        let grade_id = generate_id();
        grades.push(Grade {
            id: grade_id.clone(),
            name: grade_name.clone(),
            order,
            description: None,
        });
        order += 1;

        for row in group_rows {
            classes.push(Class {
                id: generate_id(),
                grade_id: grade_id.clone(),
                class_number: row.class_number.max(1),
                name: row.class_name,
                student_count: row.student_count.max(1),
                class_teacher: row.class_teacher,
                description: row.description,
            });
        }
    }

    Ok(ImportedClassesResult { grades, classes })
}

#[tauri::command]
fn generate_schedule(mut project: ProjectDocument) -> Result<ProjectDocument, String> {
    sanitize_project(&mut project);
    let generated = build_schedule(&project)?;
    project.schedule = generated;
    project.meta.status = if project.schedule.unscheduled.is_empty() && project.schedule.conflicts.is_empty() {
        "scheduled".to_string()
    } else {
        "warning".to_string()
    };
    project.meta.updated_at = timestamp_now();
    Ok(project)
}

#[tauri::command]
fn validate_schedule(mut project: ProjectDocument) -> Result<ScheduleData, String> {
    sanitize_project(&mut project);
    let validation = validate_schedule_data(&project);
    let scheduled_lessons = project.schedule.lessons.len();
    let unscheduled_count = project.schedule.unscheduled.len();
    Ok(ScheduleData {
        lessons: project.schedule.lessons,
        conflicts: validation.conflicts,
        warnings: validation.warnings,
        unscheduled: project.schedule.unscheduled,
        generation_info: ScheduleGenerationInfo {
            generated_at: project.schedule.generation_info.generated_at,
            strategy: "manual-validation".to_string(),
            total_requirements: project.requirements.len(),
            scheduled_lessons,
            unscheduled_count,
        },
    })
}

#[tauri::command]
fn export_schedule(request: ExportScheduleRequest) -> Result<(), String> {
    match request.format.as_str() {
        "csv" => write_schedule_csv(&request),
        "excel" => write_schedule_excel(&request),
        other => Err(format!("不支持的导出格式: {other}")),
    }
}

#[derive(Debug, Clone)]
struct ValidationReport {
    conflicts: Vec<ScheduleConflict>,
    warnings: Vec<String>,
}

#[derive(Debug)]
struct ExportRow {
    class_name: String,
    subject_name: String,
    teacher_name: String,
    room_name: String,
    day_label: String,
    period_label: String,
    duration: u8,
}

fn write_schedule_csv(request: &ExportScheduleRequest) -> Result<(), String> {
    let rows = flattened_rows(&request.project, &request.export_type, request.target_id.as_deref());
    let mut writer = Writer::from_path(&request.path).map_err(|err| format!("创建导出文件失败: {err}"))?;
    writer
        .write_record([
            "班级",
            "科目",
            "教师",
            "教室",
            "星期",
            "节次",
            "时长",
        ])
        .map_err(|err| format!("写入表头失败: {err}"))?;

    for row in rows {
        writer
            .write_record([
                row.class_name,
                row.subject_name,
                row.teacher_name,
                row.room_name,
                row.day_label,
                row.period_label,
                row.duration.to_string(),
            ])
            .map_err(|err| format!("写入行失败: {err}"))?;
    }
    writer.flush().map_err(|err| format!("刷新导出文件失败: {err}"))
}

fn write_schedule_excel(request: &ExportScheduleRequest) -> Result<(), String> {
    let base64 = request
        .workbook_base64
        .as_ref()
        .ok_or_else(|| "Excel 导出缺少工作簿数据".to_string())?;
    let bytes = base64_decode(base64)?;
    fs::write(&request.path, bytes).map_err(|err| format!("写入 Excel 失败: {err}"))
}

fn flattened_rows(project: &ProjectDocument, export_type: &str, target_id: Option<&str>) -> Vec<ExportRow> {
    let class_map: HashMap<&str, &Class> = project.classes.iter().map(|item| (item.id.as_str(), item)).collect();
    let subject_map: HashMap<&str, &Subject> = project.subjects.iter().map(|item| (item.id.as_str(), item)).collect();
    let teacher_map: HashMap<&str, &Teacher> = project.teachers.iter().map(|item| (item.id.as_str(), item)).collect();
    let room_map: HashMap<&str, &Room> = project.rooms.iter().map(|item| (item.id.as_str(), item)).collect();

    project
        .schedule
        .lessons
        .iter()
        .filter(|lesson| match export_type {
            "class" => target_id.map(|target| target == lesson.class_id).unwrap_or(true),
            "teacher" => target_id.map(|target| target == lesson.teacher_id).unwrap_or(true),
            "room" => target_id.map(|target| target == lesson.room_id).unwrap_or(true),
            _ => true,
        })
        .map(|lesson| ExportRow {
            class_name: class_map
                .get(lesson.class_id.as_str())
                .map(|item| item.name.clone())
                .unwrap_or_else(|| lesson.class_id.clone()),
            subject_name: subject_map
                .get(lesson.subject_id.as_str())
                .map(|item| item.name.clone())
                .unwrap_or_else(|| lesson.subject_id.clone()),
            teacher_name: teacher_map
                .get(lesson.teacher_id.as_str())
                .map(|item| item.name.clone())
                .unwrap_or_else(|| lesson.teacher_id.clone()),
            room_name: room_map
                .get(lesson.room_id.as_str())
                .map(|item| item.name.clone())
                .unwrap_or_else(|| lesson.room_id.clone()),
            day_label: format!("周{}", day_name(lesson.day)),
            period_label: format!("第{}节", lesson.period),
            duration: lesson.duration,
        })
        .collect()
}

fn build_schedule(project: &ProjectDocument) -> Result<ScheduleData, String> {
    let subject_map: HashMap<&str, &Subject> = project.subjects.iter().map(|item| (item.id.as_str(), item)).collect();
    let class_map: HashMap<&str, &Class> = project.classes.iter().map(|item| (item.id.as_str(), item)).collect();

    let mut lessons = Vec::new();
    let mut unscheduled = Vec::new();
    let mut class_slots: HashSet<(String, u8, u8)> = HashSet::new();
    let mut teacher_slots: HashSet<(String, u8, u8)> = HashSet::new();
    let mut room_slots: HashSet<(String, u8, u8)> = HashSet::new();
    let mut teacher_loads: HashMap<String, u16> = HashMap::new();

    let mut requirements = project.requirements.clone();
    requirements.sort_by_key(|item| {
        let teacher_count = available_teachers(item, project).len();
        let has_room_type = item.preferred_room_type.is_some() as usize;
        (teacher_count, has_room_type, usize::MAX - item.weekly_lessons as usize)
    });

    for requirement in requirements {
        let class = class_map
            .get(requirement.class_id.as_str())
            .ok_or_else(|| "课程需求缺少班级".to_string())?;
        let subject = subject_map
            .get(requirement.subject_id.as_str())
            .ok_or_else(|| "课程需求缺少科目".to_string())?;
        let teacher_candidates = available_teachers(&requirement, project);
        let room_candidates = available_rooms(&requirement, class, subject, project);

        if teacher_candidates.is_empty() || room_candidates.is_empty() {
            unscheduled.push(UnscheduledRequirement {
                requirement_id: requirement.id.clone(),
                class_id: requirement.class_id.clone(),
                subject_id: requirement.subject_id.clone(),
                remaining_lessons: requirement.weekly_lessons,
                reason: "没有可用教师或教室".to_string(),
            });
            continue;
        }

        let mut scheduled = 0_u16;
        let mut used_days = HashSet::new();
        let duration = if requirement.prefer_double_periods && subject.requires_special_room {
            2
        } else {
            1
        };

        'slots: for day in 1..=project.format.days_per_week {
            for period in 1..=project.format.periods_per_day {
                if period + duration - 1 > project.format.periods_per_day {
                    continue;
                }
                if used_days.contains(&day) && scheduled + 1 < requirement.weekly_lessons {
                    continue;
                }

                for teacher in &teacher_candidates {
                    if teacher_loads.get(&teacher.id).copied().unwrap_or(0) >= teacher.max_lessons_per_week {
                        continue;
                    }
                    if slot_blocked(&teacher.unavailable_slots, day, period, duration) {
                        continue;
                    }

                    for room in &room_candidates {
                        if slot_blocked(&room.unavailable_slots, day, period, duration) {
                            continue;
                        }
                        if !is_slot_free(&class_slots, &requirement.class_id, day, period, duration)
                            || !is_slot_free(&teacher_slots, &teacher.id, day, period, duration)
                            || !is_slot_free(&room_slots, &room.id, day, period, duration)
                        {
                            continue;
                        }

                        let lesson = Lesson {
                            id: generate_id(),
                            requirement_id: requirement.id.clone(),
                            class_id: requirement.class_id.clone(),
                            subject_id: requirement.subject_id.clone(),
                            teacher_id: teacher.id.clone(),
                            room_id: room.id.clone(),
                            day,
                            period,
                            duration,
                        };
                        occupy_slots(&mut class_slots, &requirement.class_id, day, period, duration);
                        occupy_slots(&mut teacher_slots, &teacher.id, day, period, duration);
                        occupy_slots(&mut room_slots, &room.id, day, period, duration);
                        *teacher_loads.entry(teacher.id.clone()).or_insert(0) += duration as u16;
                        lessons.push(lesson);
                        used_days.insert(day);
                        scheduled += duration as u16;
                        if scheduled >= requirement.weekly_lessons {
                            break 'slots;
                        }
                        continue 'slots;
                    }
                }
            }
        }

        if scheduled < requirement.weekly_lessons {
            unscheduled.push(UnscheduledRequirement {
                requirement_id: requirement.id,
                class_id: requirement.class_id,
                subject_id: requirement.subject_id,
                remaining_lessons: requirement.weekly_lessons - scheduled,
                reason: "可用时间槽不足".to_string(),
            });
        }
    }

    let mut scheduled_project = project.clone();
    scheduled_project.schedule.lessons = lessons.clone();
    scheduled_project.schedule.unscheduled = unscheduled.clone();
    let validation = validate_schedule_data(&scheduled_project);

    Ok(ScheduleData {
        lessons,
        conflicts: validation.conflicts,
        warnings: {
            let mut warnings = validation.warnings;
            if !unscheduled.is_empty() {
                warnings.push(format!("共有 {} 个课程需求未完全排入课表", unscheduled.len()));
            }
            warnings
        },
        unscheduled,
        generation_info: ScheduleGenerationInfo {
            generated_at: Some(timestamp_now()),
            strategy: "constraint-first-greedy".to_string(),
            total_requirements: project.requirements.len(),
            scheduled_lessons: scheduled_project.schedule.lessons.len(),
            unscheduled_count: scheduled_project.schedule.unscheduled.len(),
        },
    })
}

fn validate_schedule_data(project: &ProjectDocument) -> ValidationReport {
    let mut conflicts = Vec::new();
    let mut warnings = Vec::new();
    let class_map: HashMap<&str, &Class> = project.classes.iter().map(|item| (item.id.as_str(), item)).collect();
    let teacher_map: HashMap<&str, &Teacher> = project.teachers.iter().map(|item| (item.id.as_str(), item)).collect();
    let room_map: HashMap<&str, &Room> = project.rooms.iter().map(|item| (item.id.as_str(), item)).collect();
    let subject_map: HashMap<&str, &Subject> = project.subjects.iter().map(|item| (item.id.as_str(), item)).collect();

    let mut class_slots: HashMap<(String, u8, u8), Vec<String>> = HashMap::new();
    let mut teacher_slots: HashMap<(String, u8, u8), Vec<String>> = HashMap::new();
    let mut room_slots: HashMap<(String, u8, u8), Vec<String>> = HashMap::new();
    let mut teacher_loads: HashMap<String, u16> = HashMap::new();

    for lesson in &project.schedule.lessons {
        for offset in 0..lesson.duration {
            let period = lesson.period + offset;
            class_slots
                .entry((lesson.class_id.clone(), lesson.day, period))
                .or_default()
                .push(lesson.id.clone());
            teacher_slots
                .entry((lesson.teacher_id.clone(), lesson.day, period))
                .or_default()
                .push(lesson.id.clone());
            room_slots
                .entry((lesson.room_id.clone(), lesson.day, period))
                .or_default()
                .push(lesson.id.clone());
        }
        *teacher_loads.entry(lesson.teacher_id.clone()).or_insert(0) += lesson.duration as u16;

        if let (Some(room), Some(class)) = (room_map.get(lesson.room_id.as_str()), class_map.get(lesson.class_id.as_str())) {
            if room.capacity < class.student_count {
                warnings.push(format!("教室 {} 容量低于班级 {} 人数", room.name, class.name));
            }
        }

        if let (Some(room), Some(subject)) = (room_map.get(lesson.room_id.as_str()), subject_map.get(lesson.subject_id.as_str())) {
            if subject.requires_special_room && room.room_type == "普通教室" {
                warnings.push(format!("科目 {} 需要特殊教室，但排入了普通教室 {}", subject.name, room.name));
            }
        }

        if let Some(teacher) = teacher_map.get(lesson.teacher_id.as_str()) {
            if slot_blocked(&teacher.unavailable_slots, lesson.day, lesson.period, lesson.duration) {
                conflicts.push(ScheduleConflict {
                    severity: "error".to_string(),
                    kind: "teacherUnavailable".to_string(),
                    message: format!("教师 {} 在不可用时间被排课", teacher.name),
                    lesson_ids: vec![lesson.id.clone()],
                });
            }
        }
    }

    collect_slot_conflicts(class_slots, "classConflict", "同一班级同一时间有多门课", &mut conflicts);
    collect_slot_conflicts(teacher_slots, "teacherConflict", "同一教师同一时间被分配到多个班级", &mut conflicts);
    collect_slot_conflicts(room_slots, "roomConflict", "同一教室同一时间被重复占用", &mut conflicts);

    for teacher in &project.teachers {
        let load = teacher_loads.get(&teacher.id).copied().unwrap_or(0);
        if load > teacher.max_lessons_per_week {
            warnings.push(format!(
                "教师 {} 周课时 {} 超过上限 {}",
                teacher.name, load, teacher.max_lessons_per_week
            ));
        }
    }

    ValidationReport { conflicts, warnings }
}

fn collect_slot_conflicts(
    map: HashMap<(String, u8, u8), Vec<String>>,
    kind: &str,
    message: &str,
    conflicts: &mut Vec<ScheduleConflict>,
) {
    for (_slot, lesson_ids) in map {
        if lesson_ids.len() > 1 {
            conflicts.push(ScheduleConflict {
                severity: "error".to_string(),
                kind: kind.to_string(),
                message: message.to_string(),
                lesson_ids,
            });
        }
    }
}

fn sanitize_project(project: &mut ProjectDocument) {
    project.grades.sort_by_key(|item| item.order);

    let grade_ids: HashSet<String> = project.grades.iter().map(|item| item.id.clone()).collect();
    project.classes.retain(|item| grade_ids.contains(&item.grade_id));
    let class_ids: HashSet<String> = project.classes.iter().map(|item| item.id.clone()).collect();

    let subject_ids: HashSet<String> = project.subjects.iter().map(|item| item.id.clone()).collect();
    let teacher_ids: HashSet<String> = project.teachers.iter().map(|item| item.id.clone()).collect();
    let room_ids: HashSet<String> = project.rooms.iter().map(|item| item.id.clone()).collect();

    for teacher in &mut project.teachers {
        teacher.subject_ids.retain(|id| subject_ids.contains(id));
    }

    project.requirements.retain(|item| {
        class_ids.contains(&item.class_id) && subject_ids.contains(&item.subject_id)
    });
    for requirement in &mut project.requirements {
        requirement.assigned_teacher_id = requirement
            .assigned_teacher_id
            .as_ref()
            .filter(|id| teacher_ids.contains(*id))
            .cloned();
        requirement.candidate_teacher_ids.retain(|id| teacher_ids.contains(id));
    }

    let requirement_ids: HashSet<String> = project.requirements.iter().map(|item| item.id.clone()).collect();
    project.schedule.lessons.retain(|lesson| {
        class_ids.contains(&lesson.class_id)
            && subject_ids.contains(&lesson.subject_id)
            && teacher_ids.contains(&lesson.teacher_id)
            && room_ids.contains(&lesson.room_id)
            && requirement_ids.contains(&lesson.requirement_id)
    });
    project.schedule.unscheduled.retain(|item| {
        requirement_ids.contains(&item.requirement_id)
            && class_ids.contains(&item.class_id)
            && subject_ids.contains(&item.subject_id)
    });

    let validation = validate_schedule_data(project);
    project.schedule.conflicts = validation.conflicts;
    project.schedule.warnings = validation.warnings;
}

fn summary_from_project(project: &ProjectDocument) -> ProjectSummary {
    let progress_steps = [
        !project.grades.is_empty() && !project.classes.is_empty(),
        !project.subjects.is_empty(),
        !project.teachers.is_empty(),
        !project.rooms.is_empty(),
        !project.requirements.is_empty(),
        !project.schedule.lessons.is_empty(),
    ];
    let completed = progress_steps.iter().filter(|item| **item).count() as f32;
    let progress_percent = ((completed / progress_steps.len() as f32) * 100.0).round() as u8;

    ProjectSummary {
        id: project.meta.id.clone(),
        name: project.meta.name.clone(),
        school_name: project.meta.school_name.clone(),
        term_name: project.meta.term_name.clone(),
        status: project.meta.status.clone(),
        created_at: project.meta.created_at,
        updated_at: project.meta.updated_at,
        last_opened_at: project.meta.last_opened_at,
        progress_percent,
        health_status: if !project.schedule.conflicts.is_empty() {
            "error".to_string()
        } else if !project.schedule.warnings.is_empty() || !project.schedule.unscheduled.is_empty() {
            "warning".to_string()
        } else {
            "healthy".to_string()
        },
        grade_count: project.grades.len(),
        class_count: project.classes.len(),
        subject_count: project.subjects.len(),
        teacher_count: project.teachers.len(),
        room_count: project.rooms.len(),
        requirement_count: project.requirements.len(),
        lesson_count: project.schedule.lessons.len(),
        unscheduled_count: project.schedule.unscheduled.len(),
        conflict_count: project.schedule.conflicts.len(),
    }
}

fn available_teachers<'a>(requirement: &Requirement, project: &'a ProjectDocument) -> Vec<&'a Teacher> {
    if let Some(assigned) = &requirement.assigned_teacher_id {
        return project
            .teachers
            .iter()
            .filter(|teacher| teacher.id == *assigned)
            .collect();
    }

    if !requirement.candidate_teacher_ids.is_empty() {
        return project
            .teachers
            .iter()
            .filter(|teacher| requirement.candidate_teacher_ids.contains(&teacher.id))
            .collect();
    }

    project
        .teachers
        .iter()
        .filter(|teacher| teacher.subject_ids.contains(&requirement.subject_id))
        .collect()
}

fn available_rooms<'a>(
    requirement: &Requirement,
    class: &Class,
    subject: &Subject,
    project: &'a ProjectDocument,
) -> Vec<&'a Room> {
    project
        .rooms
        .iter()
        .filter(|room| {
            room.capacity >= class.student_count
                && requirement
                    .preferred_room_type
                    .as_ref()
                    .map(|room_type| room.room_type == *room_type)
                    .unwrap_or(true)
                && (!subject.requires_special_room || room.room_type != "普通教室")
        })
        .collect()
}

fn slot_blocked(slots: &[TimeSlot], day: u8, period: u8, duration: u8) -> bool {
    (0..duration).any(|offset| {
        let current_period = period + offset;
        slots.iter().any(|slot| slot.day == day && slot.period == current_period)
    })
}

fn is_slot_free(occupied: &HashSet<(String, u8, u8)>, owner_id: &str, day: u8, period: u8, duration: u8) -> bool {
    (0..duration).all(|offset| !occupied.contains(&(owner_id.to_string(), day, period + offset)))
}

fn occupy_slots(occupied: &mut HashSet<(String, u8, u8)>, owner_id: &str, day: u8, period: u8, duration: u8) {
    for offset in 0..duration {
        occupied.insert((owner_id.to_string(), day, period + offset));
    }
}

fn empty_schedule() -> ScheduleData {
    ScheduleData {
        lessons: Vec::new(),
        conflicts: Vec::new(),
        warnings: Vec::new(),
        unscheduled: Vec::new(),
        generation_info: ScheduleGenerationInfo {
            generated_at: None,
            strategy: "constraint-first-greedy".to_string(),
            total_requirements: 0,
            scheduled_lessons: 0,
            unscheduled_count: 0,
        },
    }
}

fn day_name(day: u8) -> &'static str {
    match day {
        1 => "一",
        2 => "二",
        3 => "三",
        4 => "四",
        5 => "五",
        6 => "六",
        7 => "日",
        _ => "?",
    }
}

fn generate_id() -> String {
    let value = timestamp_now().wrapping_add(ID_COUNTER.fetch_add(1, Ordering::Relaxed));
    let tail = value as u128 * 2654435761_u128;
    format!(
        "{:08x}-{:04x}-{:04x}-{:04x}-{:012x}",
        (tail & 0xffff_ffff) as u32,
        ((tail >> 32) & 0xffff) as u16,
        (((tail >> 48) & 0x0fff) as u16) | 0x4000,
        (((tail >> 60) & 0x3fff) as u16) | 0x8000,
        (tail >> 74) & 0x0fff_ffff_ffff
    )
}

fn timestamp_now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

fn reassign_grade_ids(items: &mut [Grade]) -> HashMap<String, String> {
    let mut mapping = HashMap::new();
    for item in items {
        let original = item.id.clone();
        item.id = generate_id();
        mapping.insert(original, item.id.clone());
    }
    mapping
}

fn reassign_class_ids(items: &mut [Class]) -> HashMap<String, String> {
    let mut mapping = HashMap::new();
    for item in items {
        let original = item.id.clone();
        item.id = generate_id();
        mapping.insert(original, item.id.clone());
    }
    mapping
}

fn reassign_subject_ids(items: &mut [Subject]) -> HashMap<String, String> {
    let mut mapping = HashMap::new();
    for item in items {
        let original = item.id.clone();
        item.id = generate_id();
        mapping.insert(original, item.id.clone());
    }
    mapping
}

fn reassign_teacher_ids(items: &mut [Teacher]) -> HashMap<String, String> {
    let mut mapping = HashMap::new();
    for item in items {
        let original = item.id.clone();
        item.id = generate_id();
        mapping.insert(original, item.id.clone());
    }
    mapping
}

fn reassign_room_ids(items: &mut [Room]) -> HashMap<String, String> {
    let mut mapping = HashMap::new();
    for item in items {
        let original = item.id.clone();
        item.id = generate_id();
        mapping.insert(original, item.id.clone());
    }
    mapping
}

fn base64_decode(input: &str) -> Result<Vec<u8>, String> {
    let alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut buffer = 0_u32;
    let mut bits = 0_u8;
    let mut output = Vec::new();

    for ch in input.chars() {
        if ch == '=' {
            break;
        }
        let value = alphabet
            .find(ch)
            .ok_or_else(|| "无效的 Base64 数据".to_string())? as u32;
        buffer = (buffer << 6) | value;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            output.push(((buffer >> bits) & 0xff) as u8);
        }
    }

    Ok(output)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let state = AppState::new(&app.handle())?;
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_projects,
            create_project,
            load_project,
            save_project,
            delete_project,
            duplicate_project,
            export_project_backup,
            import_project_backup,
            import_classes_from_excel,
            generate_schedule,
            validate_schedule,
            export_schedule
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn demo_project() -> ProjectDocument {
        let now = timestamp_now();
        let grade_id = generate_id();
        let class_id = generate_id();
        let subject_id = generate_id();
        let teacher_id = generate_id();
        let room_id = generate_id();

        ProjectDocument {
            meta: ProjectMeta {
                id: generate_id(),
                name: "测试项目".to_string(),
                school_name: "测试学校".to_string(),
                term_name: "2026 春".to_string(),
                status: "draft".to_string(),
                created_at: now,
                updated_at: now,
                last_opened_at: Some(now),
            },
            format: TimetableFormat {
                days_per_week: 5,
                periods_per_day: 8,
                period_duration: 45,
                start_time: "08:00".to_string(),
                break_times: Vec::new(),
            },
            grades: vec![Grade {
                id: grade_id.clone(),
                name: "高一".to_string(),
                order: 1,
                description: None,
            }],
            classes: vec![Class {
                id: class_id.clone(),
                grade_id,
                class_number: 1,
                name: "高一(1)班".to_string(),
                student_count: 40,
                class_teacher: None,
                description: None,
            }],
            subjects: vec![Subject {
                id: subject_id.clone(),
                name: "数学".to_string(),
                code: "MATH".to_string(),
                color: "#1677ff".to_string(),
                weekly_hours_default: 5,
                requires_special_room: false,
            }],
            teachers: vec![Teacher {
                id: teacher_id.clone(),
                name: "王老师".to_string(),
                subject_ids: vec![subject_id.clone()],
                max_lessons_per_week: 10,
                unavailable_slots: Vec::new(),
            }],
            rooms: vec![Room {
                id: room_id.clone(),
                name: "101".to_string(),
                room_type: "普通教室".to_string(),
                capacity: 45,
                unavailable_slots: Vec::new(),
            }],
            requirements: vec![Requirement {
                id: generate_id(),
                class_id,
                subject_id,
                weekly_lessons: 4,
                assigned_teacher_id: Some(teacher_id),
                candidate_teacher_ids: Vec::new(),
                preferred_room_type: None,
                prefer_double_periods: false,
            }],
            schedule: empty_schedule(),
            export_settings: ExportSettings {
                include_empty_slots: true,
                default_format: "csv".to_string(),
            },
        }
    }

    #[test]
    fn generates_schedule_lessons() {
        let project = demo_project();
        let schedule = build_schedule(&project).expect("schedule should generate");
        assert!(!schedule.lessons.is_empty());
        assert!(schedule.conflicts.is_empty());
    }

    #[test]
    fn detects_teacher_conflicts() {
        let mut project = demo_project();
        let teacher_id = project.teachers[0].id.clone();
        let room_id = project.rooms[0].id.clone();
        let subject_id = project.subjects[0].id.clone();
        let class_id = project.classes[0].id.clone();
        let requirement_id = project.requirements[0].id.clone();
        project.schedule.lessons = vec![
            Lesson {
                id: generate_id(),
                requirement_id: requirement_id.clone(),
                class_id: class_id.clone(),
                subject_id: subject_id.clone(),
                teacher_id: teacher_id.clone(),
                room_id: room_id.clone(),
                day: 1,
                period: 1,
                duration: 1,
            },
            Lesson {
                id: generate_id(),
                requirement_id,
                class_id,
                subject_id,
                teacher_id,
                room_id,
                day: 1,
                period: 1,
                duration: 1,
            },
        ];
        let report = validate_schedule_data(&project);
        assert!(!report.conflicts.is_empty());
    }

    #[test]
    fn sanitize_removes_invalid_references() {
        let mut project = demo_project();
        project.requirements[0].class_id = "missing".to_string();
        sanitize_project(&mut project);
        assert!(project.requirements.is_empty());
    }

    #[test]
    fn imports_class_rows_into_grade_groups() {
        let result = import_classes_from_excel(vec![
            ImportedClassRow {
                grade: "高一".to_string(),
                class_number: 2,
                class_name: "高一(2)班".to_string(),
                student_count: 42,
                class_teacher: Some("张老师".to_string()),
                description: None,
            },
            ImportedClassRow {
                grade: "高一".to_string(),
                class_number: 1,
                class_name: "高一(1)班".to_string(),
                student_count: 45,
                class_teacher: Some("李老师".to_string()),
                description: None,
            },
            ImportedClassRow {
                grade: "高二".to_string(),
                class_number: 1,
                class_name: "高二(1)班".to_string(),
                student_count: 40,
                class_teacher: None,
                description: None,
            },
        ])
        .expect("excel rows should import");

        assert_eq!(result.grades.len(), 2);
        assert_eq!(result.classes.len(), 3);
        assert_eq!(result.classes[0].class_number, 1);
        assert_eq!(result.classes[1].class_number, 2);
    }
}
