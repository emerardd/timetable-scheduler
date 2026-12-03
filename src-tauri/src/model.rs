use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ReplanMode {
    #[default]
    All,
    Issues,
}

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
    #[serde(default)]
    pub locked: bool,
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
