use csv::Writer;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Manager, State};

mod model;
mod scheduling;

pub use model::*;
use scheduling::{build_schedule, empty_schedule, refresh_schedule, schedule_status};

static ID_COUNTER: AtomicU64 = AtomicU64::new(1);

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
    #[serde(default)]
    pub draft_export: bool,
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
        write_atomic(&self.index_path(), content.as_bytes()).map_err(|err| format!("写入索引失败: {err}"))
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

fn write_atomic(path: &Path, content: &[u8]) -> std::io::Result<()> {
    let temporary = path.with_extension(format!("{}.tmp", generate_id()));
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&temporary)?;
    let result = file.write_all(content).and_then(|()| file.sync_all());
    drop(file);
    let result = result.and_then(|()| fs::rename(&temporary, path));
    if result.is_err() {
        let _ = fs::remove_file(temporary);
    }
    result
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
            default_format: "excel".to_string(),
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
    let count_missing = project.schedule.generation_info.generated_at.is_some()
        || !project.schedule.lessons.is_empty() || !project.schedule.unscheduled.is_empty();
    refresh_schedule(&mut project, count_missing);
    project.meta.updated_at = timestamp_now();
    if project.meta.created_at == 0 {
        project.meta.created_at = project.meta.updated_at;
    }

    let content =
        serde_json::to_string_pretty(&project).map_err(|err| format!("项目序列化失败: {err}"))?;
    write_atomic(&state.project_path(&project.meta.id), content.as_bytes())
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
    let source = load_project(project_id, state.clone())?;
    save_project(duplicate_project_document(source, new_name), state)
}

fn duplicate_project_document(
    mut source: ProjectDocument,
    new_name: Option<String>,
) -> ProjectDocument {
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
    let teacher_id_map = reassign_teacher_ids(&mut source.teachers, &subject_id_map);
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

    for item in &mut source.schedule.unscheduled {
        item.requirement_id = requirement_id_map.get(&item.requirement_id).cloned().unwrap_or_default();
        item.class_id = class_id_map.get(&item.class_id).cloned().unwrap_or_default();
        item.subject_id = subject_id_map.get(&item.subject_id).cloned().unwrap_or_default();
    }

    source
}

#[tauri::command]
fn export_project_backup(project_id: String, path: String, state: State<AppState>) -> Result<(), String> {
    let content = fs::read(state.project_path(&project_id)).map_err(|err| format!("读取项目失败: {err}"))?;
    write_atomic(Path::new(&path), &content).map_err(|err| format!("写入备份失败: {err}"))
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
fn generate_schedule(mut project: ProjectDocument, mode: Option<ReplanMode>) -> Result<ProjectDocument, String> {
    sanitize_project(&mut project);
    let generated = build_schedule(&project, mode.unwrap_or_default())?;
    project.schedule = generated;
    project.meta.status = schedule_status(&project, true).to_string();
    project.meta.updated_at = timestamp_now();
    Ok(project)
}

#[tauri::command]
fn validate_schedule(mut project: ProjectDocument) -> Result<ScheduleData, String> {
    sanitize_project(&mut project);
    refresh_schedule(&mut project, true);
    Ok(project.schedule)
}

#[tauri::command]
fn export_schedule(request: ExportScheduleRequest) -> Result<(), String> {
    let mut project = request.project.clone();
    refresh_schedule(&mut project, true);
    if project.schedule.lessons.is_empty() {
        return Err("课表还没有已排课程".to_string());
    }
    if !request.draft_export && (!project.schedule.conflicts.is_empty() || !project.schedule.unscheduled.is_empty()) {
        return Err("课表仍有硬冲突或未排课时，请导出草稿".to_string());
    }
    match request.format.as_str() {
        "csv" => write_schedule_csv(&request),
        "excel" => write_schedule_excel(&request),
        other => Err(format!("不支持的导出格式: {other}")),
    }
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
    let mut writer = Writer::from_writer(vec![0xef, 0xbb, 0xbf]);
    let mut headings = vec![
            "班级",
            "科目",
            "教师",
            "教室",
            "星期",
            "节次",
            "时长",
    ];
    if request.draft_export {
        headings.push("课表状态");
    }
    writer.write_record(headings).map_err(|err| format!("写入表头失败: {err}"))?;

    for row in rows {
        let mut fields = vec![
                csv_text(row.class_name),
                csv_text(row.subject_name),
                csv_text(row.teacher_name),
                csv_text(row.room_name),
                row.day_label,
                row.period_label,
                row.duration.to_string(),
        ];
        if request.draft_export {
            fields.push("草稿".to_string());
        }
        writer.write_record(fields).map_err(|err| format!("写入行失败: {err}"))?;
    }
    let bytes = writer.into_inner().map_err(|err| format!("读取 CSV 失败: {err}"))?;
    write_atomic(Path::new(&request.path), &bytes).map_err(|err| format!("写入 CSV 失败: {err}"))
}

fn csv_text(text: String) -> String {
    if text.trim_start().starts_with(['=', '+', '-', '@']) {
        format!("'{text}")
    } else {
        text
    }
}

fn write_schedule_excel(request: &ExportScheduleRequest) -> Result<(), String> {
    let base64 = request
        .workbook_base64
        .as_ref()
        .ok_or_else(|| "Excel 导出缺少工作簿数据".to_string())?;
    let bytes = base64_decode(base64)?;
    write_atomic(Path::new(&request.path), &bytes).map_err(|err| format!("写入 Excel 失败: {err}"))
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

fn reassign_teacher_ids(
    items: &mut [Teacher],
    subject_id_map: &HashMap<String, String>,
) -> HashMap<String, String> {
    let mut mapping = HashMap::new();
    for item in items {
        let original = item.id.clone();
        item.id = generate_id();
        mapping.insert(original, item.id.clone());
        item.subject_ids = item.subject_ids
            .iter()
            .filter_map(|id| subject_id_map.get(id).cloned())
            .collect();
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
    use crate::scheduling::validate_schedule_data;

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
    fn duplicate_keeps_teacher_subjects_schedulable() {
        let mut original = demo_project();
        let mut second = original.subjects[0].clone();
        second.id = "other-subject".into();
        original.teachers[0].subject_ids.insert(0, second.id.clone());
        original.subjects.push(second);
        let original_links = original.teachers[0].subject_ids.clone();

        let mut copy = duplicate_project_document(original.clone(), None);
        sanitize_project(&mut copy); // save_project applies this before writing the copy.
        assert_eq!(
            copy.teachers[0].subject_ids,
            [copy.subjects[1].id.clone(), copy.subjects[0].id.clone()]
        );
        assert!(copy.teachers[0].subject_ids.iter().all(|id| !original_links.contains(id)));
        assert_eq!(original.teachers[0].subject_ids, original_links);
        let generated = generate_schedule(copy, None).unwrap();
        assert!(!generated.schedule.lessons.is_empty());
        assert!(generated.schedule.unscheduled.is_empty());
    }

    #[test]
    fn duplicate_keeps_unscheduled_reason_after_save_refresh() {
        let mut project = demo_project(); // One requirement with four weekly periods.
        project.teachers[0].max_lessons_per_week = 3;
        let original = generate_schedule(project, None).unwrap();
        let before = original.schedule.unscheduled[0].clone();
        assert!(before.reason.contains("周课时上限"));

        let mut copy = duplicate_project_document(original, None);
        // save_project sanitizes references, then rebuilds the list of missing periods.
        sanitize_project(&mut copy);
        refresh_schedule(&mut copy, true);
        assert_eq!(copy.schedule.unscheduled.len(), 1);
        let after = &copy.schedule.unscheduled[0];
        assert_eq!(after.reason, before.reason);
        assert_eq!(after.remaining_lessons, 1);
        assert_eq!(after.requirement_id, copy.requirements[0].id);
        assert_eq!(after.class_id, copy.classes[0].id);
        assert_eq!(after.subject_id, copy.subjects[0].id);
        assert_ne!(after.requirement_id, before.requirement_id);
        assert_ne!(after.class_id, before.class_id);
        assert_ne!(after.subject_id, before.subject_id);
    }

    #[test]
    fn generates_schedule_lessons() {
        let project = demo_project();
        let schedule = build_schedule(&project, ReplanMode::All).expect("schedule should generate");
        assert!(!schedule.lessons.is_empty());
        assert!(schedule.conflicts.is_empty());
    }

    #[test]
    fn reserves_the_only_available_period_for_a_tied_requirement() {
        let mut project = demo_project();
        project.format.days_per_week = 1;
        project.format.periods_per_day = 2;
        project.requirements[0].weekly_lessons = 1;
        let flexible_id = project.requirements[0].id.clone();

        let tight_subject = Subject { id: generate_id(), ..project.subjects[0].clone() };
        let tight_teacher = Teacher {
            id: generate_id(),
            subject_ids: vec![tight_subject.id.clone()],
            unavailable_slots: vec![TimeSlot { day: 1, period: 2 }],
            ..project.teachers[0].clone()
        };
        let tight_id = generate_id();
        project.requirements.push(Requirement {
            id: tight_id.clone(),
            subject_id: tight_subject.id.clone(),
            assigned_teacher_id: Some(tight_teacher.id.clone()),
            ..project.requirements[0].clone()
        });
        project.subjects.push(tight_subject);
        project.teachers.push(tight_teacher);

        let schedule = build_schedule(&project, ReplanMode::All).unwrap();
        assert!(schedule.unscheduled.is_empty());
        assert!(schedule.conflicts.is_empty());
        assert_eq!(schedule.lessons.len(), 2);
        assert!(schedule.lessons.iter().any(|l| l.requirement_id == tight_id && l.period == 1));
        assert!(schedule.lessons.iter().any(|l| l.requirement_id == flexible_id && l.period == 2));
    }

    #[test]
    fn fills_weekly_demand_with_double_and_single_periods() {
        let mut project = demo_project();
        project.requirements[0].weekly_lessons = 5;
        project.requirements[0].prefer_double_periods = true;
        let schedule = build_schedule(&project, ReplanMode::All).unwrap();
        let durations: Vec<_> = schedule.lessons.iter().map(|lesson| lesson.duration).collect();
        assert_eq!(durations, [2, 2, 1]);
        assert!(schedule.unscheduled.is_empty());
    }

    #[test]
    fn respects_teacher_limit_and_reports_remaining_periods() {
        let mut project = demo_project();
        project.teachers[0].max_lessons_per_week = 3;
        project.requirements[0].prefer_double_periods = true;
        let schedule = build_schedule(&project, ReplanMode::All).unwrap();
        assert_eq!(schedule.lessons.iter().map(|lesson| lesson.duration).sum::<u8>(), 3);
        assert_eq!(schedule.unscheduled[0].remaining_lessons, 1);
        assert!(schedule.conflicts.is_empty());
    }

    #[test]
    fn keeps_locked_lessons_when_regenerating_and_rejects_invalid_locks() {
        let mut project = demo_project();
        let mut locked = build_schedule(&project, ReplanMode::All).unwrap().lessons.remove(0);
        locked.day = 5;
        locked.period = 8;
        locked.locked = true;
        project.schedule.lessons.push(locked.clone());
        let schedule = build_schedule(&project, ReplanMode::All).unwrap();
        let preserved = schedule.lessons.iter().find(|lesson| lesson.id == locked.id).unwrap();
        assert_eq!((preserved.day, preserved.period, preserved.locked), (5, 8, true));
        assert_eq!(schedule.lessons.iter().map(|lesson| lesson.duration).sum::<u8>(), 4);
        project.rooms[0].unavailable_slots.push(TimeSlot { day: 5, period: 8 });
        assert!(build_schedule(&project, ReplanMode::All).is_err());

        let mut legacy = serde_json::to_value(locked).unwrap();
        legacy.as_object_mut().unwrap().remove("locked");
        assert!(!serde_json::from_value::<Lesson>(legacy).unwrap().locked);
    }

    #[test]
    fn repairs_only_missing_periods_alongside_a_satisfied_requirement() {
        let mut project = demo_project();
        project.requirements[0].weekly_lessons = 2;
        project.requirements[0].prefer_double_periods = true;
        let first_id = project.requirements[0].id.clone();
        let second_id = generate_id();
        project.requirements.push(Requirement { id: second_id.clone(), ..project.requirements[0].clone() });
        project.schedule = build_schedule(&project, ReplanMode::All).unwrap();
        assert_eq!(project.schedule.lessons.len(), 2);
        let first = project.schedule.lessons.iter().find(|l| l.requirement_id == first_id).unwrap().id.clone();
        let partial = project.schedule.lessons.iter_mut().find(|l| l.requirement_id == second_id).unwrap();
        partial.duration = 1;
        let partial_id = partial.id.clone();

        let repaired = build_schedule(&project, ReplanMode::Issues).unwrap();
        assert!(repaired.unscheduled.is_empty() && repaired.conflicts.is_empty());
        assert_eq!(repaired.lessons.len(), 3);
        assert!(repaired.lessons.iter().any(|l| l.id == first && l.duration == 2));
        assert!(repaired.lessons.iter().any(|l| l.id == partial_id && l.duration == 1));
        assert_eq!(repaired.lessons.iter().filter(|l| l.requirement_id == second_id).map(|l| l.duration).sum::<u8>(), 2);
    }

    #[test]
    fn replans_conflicts_without_moving_valid_assignments() {
        let mut project = demo_project();
        project.schedule = build_schedule(&project, ReplanMode::All).unwrap();
        let changed = project.schedule.lessons[0].clone();
        project.teachers[0].unavailable_slots.push(TimeSlot { day: changed.day, period: changed.period });
        let before = serde_json::to_value(&project.schedule).unwrap();
        let candidate = build_schedule(&project, ReplanMode::Issues).unwrap();
        assert!(candidate.conflicts.is_empty());
        assert!(candidate.unscheduled.is_empty());
        assert!(!candidate.lessons.iter().any(|lesson| lesson.id == changed.id));
        for original in &project.schedule.lessons[1..] {
            let retained = candidate.lessons.iter().find(|lesson| lesson.id == original.id).unwrap();
            assert_eq!(serde_json::to_value(retained).unwrap(), serde_json::to_value(original).unwrap());
        }
        assert_eq!(serde_json::to_value(&project.schedule).unwrap(), before);
    }

    #[test]
    fn validates_room_availability_and_boundaries_after_manual_changes() {
        let mut project = demo_project();
        project.schedule = build_schedule(&project, ReplanMode::All).unwrap();
        let first = &mut project.schedule.lessons[0];
        project.rooms[0].unavailable_slots.push(TimeSlot { day: first.day, period: first.period });
        let second = &mut project.schedule.lessons[1];
        second.period = 8;
        second.duration = 2;
        let report = validate_schedule_data(&project);
        for kind in ["roomUnavailable", "invalidSlot", "requirementLoad"] {
            assert!(report.conflicts.iter().any(|conflict| conflict.kind == kind));
        }
    }

    #[test]
    fn uses_single_periods_when_breaks_prevent_double_periods() {
        let mut project = demo_project();
        project.requirements[0].prefer_double_periods = true;
        project.format.periods_per_day = 2;
        project.format.break_times.push(BreakTime { after_period: 1, duration: 20, name: "课间".to_string() });
        let schedule = build_schedule(&project, ReplanMode::All).unwrap();
        assert_eq!(schedule.lessons.len(), 4);
        assert!(schedule.lessons.iter().all(|lesson| lesson.duration == 1));
        assert!(schedule.unscheduled.is_empty());
    }

    #[test]
    fn counts_missing_periods_after_removing_a_lesson() {
        let mut project = demo_project();
        project.schedule = build_schedule(&project, ReplanMode::All).unwrap();
        project.schedule.lessons.pop();
        let schedule = validate_schedule(project).unwrap();
        assert_eq!(schedule.unscheduled[0].remaining_lessons, 1);
        assert_eq!(schedule.generation_info.scheduled_lessons, 3);
    }

    #[test]
    fn exports_an_incomplete_schedule_only_with_draft_marking() {
        let mut project = demo_project();
        project.schedule = build_schedule(&project, ReplanMode::All).unwrap();
        project.schedule.lessons.pop();
        let target = std::env::temp_dir().join(format!("timetable-{}.csv", generate_id()));
        write_atomic(&target, b"previous file").unwrap();
        let request = ExportScheduleRequest {
            project,
            export_type: "master".to_string(),
            format: "csv".to_string(),
            path: target.to_string_lossy().into_owned(),
            target_id: None,
            draft_export: false,
            workbook_base64: None,
        };
        assert!(export_schedule(request.clone()).is_err());
        assert_eq!(fs::read(&target).unwrap(), b"previous file");
        export_schedule(ExportScheduleRequest { draft_export: true, ..request }).unwrap();
        let result = fs::read_to_string(&target).unwrap();
        fs::remove_file(&target).unwrap();
        assert!(result.starts_with('\u{feff}'));
        assert!(result.contains("课表状态"));
        assert_eq!(result.matches("草稿").count(), 3);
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
                locked: false,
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
                locked: false,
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
