use std::collections::{HashMap, HashSet};

use crate::model::*;
use crate::{day_name, generate_id, timestamp_now};

#[derive(Debug, Clone)]
pub(crate) struct ValidationReport {
    pub(crate) conflicts: Vec<ScheduleConflict>,
    pub(crate) warnings: Vec<String>,
}

pub(crate) fn build_schedule(project: &ProjectDocument, mode: ReplanMode) -> Result<ScheduleData, String> {
    let subject_map: HashMap<&str, &Subject> = project.subjects.iter().map(|item| (item.id.as_str(), item)).collect();
    let class_map: HashMap<&str, &Class> = project.classes.iter().map(|item| (item.id.as_str(), item)).collect();

    let baseline = match mode {
        ReplanMode::All => None,
        ReplanMode::Issues => Some(validate_schedule_data(project)),
    };
    let conflicting_ids: HashSet<&str> = baseline.iter()
        .flat_map(|report| &report.conflicts)
        .flat_map(|conflict| conflict.lesson_ids.iter().map(String::as_str))
        .collect();
    let mut lessons: Vec<_> = project.schedule.lessons.iter().filter(|lesson| {
        lesson.locked || (baseline.is_some() && !conflicting_ids.contains(lesson.id.as_str()))
    }).cloned().collect();
    let mut unscheduled = Vec::new();
    let mut class_slots: HashSet<(String, u8, u8)> = HashSet::new();
    let mut teacher_slots: HashSet<(String, u8, u8)> = HashSet::new();
    let mut room_slots: HashSet<(String, u8, u8)> = HashSet::new();
    let mut teacher_loads: HashMap<String, u32> = HashMap::new();

    let mut locked_project = project.clone();
    locked_project.schedule.lessons = lessons.clone();
    let locked_report = validate_schedule_data(&locked_project);
    if let Some(conflict) = locked_report.conflicts.first() {
        return Err(format!("请先调整或解锁无法保留的课程：{}", conflict.message));
    }
    let mut retained_periods: HashMap<&str, u32> = HashMap::new();
    for lesson in &lessons {
        *retained_periods.entry(lesson.requirement_id.as_str()).or_default() += u32::from(lesson.duration);
        occupy_slots(&mut class_slots, &lesson.class_id, lesson.day, lesson.period, lesson.duration);
        occupy_slots(&mut teacher_slots, &lesson.teacher_id, lesson.day, lesson.period, lesson.duration);
        occupy_slots(&mut room_slots, &lesson.room_id, lesson.day, lesson.period, lesson.duration);
        *teacher_loads.entry(lesson.teacher_id.clone()).or_default() += u32::from(lesson.duration);
    }

    let mut requirements = Vec::with_capacity(project.requirements.len());
    for requirement in &project.requirements {
        let class = class_map
            .get(requirement.class_id.as_str())
            .ok_or_else(|| "课程需求缺少班级".to_string())?;
        let subject = subject_map
            .get(requirement.subject_id.as_str())
            .ok_or_else(|| "课程需求缺少科目".to_string())?;
        // A satisfied requirement cannot consume another slot. Keep validating its
        // references above, but leave it out of candidate selection and tie scoring.
        if retained_periods.get(requirement.id.as_str()).copied().unwrap_or(0) == u32::from(requirement.weekly_lessons) {
            continue;
        }
        let teachers = available_teachers(requirement, project);
        let rooms = available_rooms(requirement, class, subject, project);
        let key = (teachers.len(), rooms.len(), std::cmp::Reverse(requirement.weekly_lessons));
        requirements.push((key, requirement, teachers, rooms));
    }
    requirements.sort_by_key(|entry| entry.0);
    // Only break ties: give the requirement with fewer legal single-period placements first choice.
    for tied in requirements.chunk_by_mut(|a, b| a.0 == b.0) {
        if tied.len() < 2 || tied[0].2.is_empty() || tied[0].3.is_empty() {
            continue;
        }
        tied.sort_by_cached_key(|(_, req, teachers, rooms)| {
            if lessons.is_empty()
                && teachers.iter().any(|t| t.max_lessons_per_week > 0 && t.unavailable_slots.is_empty())
                && rooms.iter().any(|r| r.unavailable_slots.is_empty())
            {
                return usize::from(project.format.days_per_week) * usize::from(project.format.periods_per_day);
            }
            let mut count = 0;
            for day in 1..=project.format.days_per_week {
                for period in 1..=project.format.periods_per_day {
                    if is_slot_free(&class_slots, &req.class_id, day, period, 1)
                        && teachers.iter().any(|t| teacher_available(t, &teacher_loads, &teacher_slots, day, period, 1))
                        && rooms.iter().any(|r| room_available(r, &room_slots, day, period, 1))
                    {
                        count += 1;
                    }
                }
            }
            count
        });
    }

    for (_, requirement, teacher_candidates, room_candidates) in requirements {
        let mut day_loads = vec![0_u16; usize::from(project.format.days_per_week)];
        let mut scheduled = 0_u16;
        for lesson in lessons.iter().filter(|lesson| lesson.requirement_id == requirement.id) {
            let duration = u16::from(lesson.duration);
            scheduled += duration;
            day_loads[usize::from(lesson.day - 1)] += duration;
        }
        if scheduled == requirement.weekly_lessons {
            continue;
        }

        if teacher_candidates.is_empty() || room_candidates.is_empty() {
            unscheduled.push(UnscheduledRequirement {
                requirement_id: requirement.id.clone(),
                class_id: requirement.class_id.clone(),
                subject_id: requirement.subject_id.clone(),
                remaining_lessons: requirement.weekly_lessons - scheduled,
                reason: if teacher_candidates.is_empty() {
                    "没有符合任课设置的教师"
                } else {
                    "没有符合类型和容量要求的教室"
                }.to_string(),
            });
            continue;
        }

        while scheduled < requirement.weekly_lessons {
            let mut days: Vec<_> = (1..=project.format.days_per_week).collect();
            days.sort_by_key(|day| day_loads[usize::from(*day - 1)]);
            let max_duration = if requirement.prefer_double_periods && requirement.weekly_lessons - scheduled >= 2 {
                2
            } else {
                1
            };
            let mut placement = None;
            'search: for duration in (1..=max_duration).rev() {
                for &day in &days {
                    for period in 1..=project.format.periods_per_day {
                        if !lesson_fits(&project.format, day, period, duration)
                            || !is_slot_free(&class_slots, &requirement.class_id, day, period, duration)
                        {
                            continue;
                        }
                        let teacher = teacher_candidates.iter()
                            .find(|t| teacher_available(t, &teacher_loads, &teacher_slots, day, period, duration));
                        let room = room_candidates.iter()
                            .find(|r| room_available(r, &room_slots, day, period, duration));
                        if let (Some(teacher), Some(room)) = (teacher, room) {
                            placement = Some((day, period, duration, *teacher, *room));
                            break 'search;
                        }
                    }
                }
            }
            let Some((day, period, duration, teacher, room)) = placement else { break };
            occupy_slots(&mut class_slots, &requirement.class_id, day, period, duration);
            occupy_slots(&mut teacher_slots, &teacher.id, day, period, duration);
            occupy_slots(&mut room_slots, &room.id, day, period, duration);
            *teacher_loads.entry(teacher.id.clone()).or_default() += u32::from(duration);
            day_loads[usize::from(day - 1)] += u16::from(duration);
            scheduled += u16::from(duration);
            lessons.push(Lesson {
                id: generate_id(),
                requirement_id: requirement.id.clone(),
                class_id: requirement.class_id.clone(),
                subject_id: requirement.subject_id.clone(),
                teacher_id: teacher.id.clone(),
                room_id: room.id.clone(),
                day,
                period,
                duration,
                locked: false,
            });
        }

        if scheduled < requirement.weekly_lessons {
            unscheduled.push(UnscheduledRequirement {
                requirement_id: requirement.id.clone(),
                class_id: requirement.class_id.clone(),
                subject_id: requirement.subject_id.clone(),
                remaining_lessons: requirement.weekly_lessons - scheduled,
                reason: if teacher_candidates.iter().all(|teacher| {
                    teacher_loads.get(&teacher.id).copied().unwrap_or(0) >= u32::from(teacher.max_lessons_per_week)
                }) {
                    "可任课教师均已达到周课时上限"
                } else {
                    "在当前排课结果中，班级、教师和教室没有共同可用的时段"
                }.to_string(),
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
        warnings: validation.warnings,
        unscheduled,
        generation_info: ScheduleGenerationInfo {
            generated_at: Some(timestamp_now()),
            strategy: match mode {
                ReplanMode::All => "constraint-first-greedy",
                ReplanMode::Issues => "repair-conflicts",
            }.to_string(),
            total_requirements: project.requirements.len(),
            scheduled_lessons: scheduled_project.schedule.lessons.len(),
            unscheduled_count: scheduled_project.schedule.unscheduled.len(),
        },
    })
}

pub(crate) fn validate_schedule_data(project: &ProjectDocument) -> ValidationReport {
    let mut conflicts = Vec::new();
    let mut warnings = Vec::new();
    let class_map: HashMap<&str, &Class> = project.classes.iter().map(|item| (item.id.as_str(), item)).collect();
    let teacher_map: HashMap<&str, &Teacher> = project.teachers.iter().map(|item| (item.id.as_str(), item)).collect();
    let room_map: HashMap<&str, &Room> = project.rooms.iter().map(|item| (item.id.as_str(), item)).collect();
    let subject_map: HashMap<&str, &Subject> = project.subjects.iter().map(|item| (item.id.as_str(), item)).collect();
    let requirement_map: HashMap<_, _> = project.requirements.iter().map(|item| (item.id.as_str(), item)).collect();

    let mut class_slots: HashMap<(String, u8, u8), Vec<String>> = HashMap::new();
    let mut teacher_slots: HashMap<(String, u8, u8), Vec<String>> = HashMap::new();
    let mut room_slots: HashMap<(String, u8, u8), Vec<String>> = HashMap::new();
    let mut teacher_lessons: HashMap<&str, Vec<&Lesson>> = HashMap::new();
    let mut requirement_lessons: HashMap<&str, Vec<&Lesson>> = HashMap::new();

    for lesson in &project.schedule.lessons {
        teacher_lessons.entry(&lesson.teacher_id).or_default().push(lesson);
        requirement_lessons.entry(&lesson.requirement_id).or_default().push(lesson);
        let mut add_conflict = |kind: &str, message: String| {
            conflicts.push(ScheduleConflict {
                severity: "error".to_string(),
                kind: kind.to_string(),
                message,
                lesson_ids: vec![lesson.id.clone()],
            });
        };
        let (Some(requirement), Some(class), Some(subject), Some(teacher), Some(room)) = (
            requirement_map.get(lesson.requirement_id.as_str()),
            class_map.get(lesson.class_id.as_str()),
            subject_map.get(lesson.subject_id.as_str()),
            teacher_map.get(lesson.teacher_id.as_str()),
            room_map.get(lesson.room_id.as_str()),
        ) else {
            add_conflict("missingReference", "课程引用了不存在的课程需求、班级、科目、教师或教室".to_string());
            continue;
        };
        if !lesson_fits(&project.format, lesson.day, lesson.period, lesson.duration) {
            add_conflict("invalidSlot", format!("{}的{}超出课表范围或跨越休息时段", class.name, subject.name));
            continue;
        }
        if requirement.class_id != lesson.class_id || requirement.subject_id != lesson.subject_id {
            add_conflict("requirementMismatch", format!("{}的{}与课程需求的班级或科目不符", class.name, subject.name));
        }
        if !available_teachers(requirement, project).iter().any(|item| item.id == teacher.id) {
            add_conflict("teacherMismatch", format!("{}不符合{}的{}任课设置", teacher.name, class.name, subject.name));
        }
        if !room_matches_requirement(requirement, class, subject, room) {
            add_conflict("roomMismatch", format!("教室 {} 的类型或容量不符合{}的{}需求", room.name, class.name, subject.name));
        }
        if slot_blocked(&teacher.unavailable_slots, lesson.day, lesson.period, lesson.duration) {
            add_conflict("teacherUnavailable", format!("教师 {} 在不可用时间被排课", teacher.name));
        }
        if slot_blocked(&room.unavailable_slots, lesson.day, lesson.period, lesson.duration) {
            add_conflict("roomUnavailable", format!("教室 {} 在不可用时间被占用", room.name));
        }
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
    }

    collect_slot_conflicts(class_slots, "classConflict", "同一班级同一时间有多门课", &mut conflicts);
    collect_slot_conflicts(teacher_slots, "teacherConflict", "同一教师同一时间被分配到多个班级", &mut conflicts);
    collect_slot_conflicts(room_slots, "roomConflict", "同一教室同一时间被重复占用", &mut conflicts);

    for teacher in &project.teachers {
        check_weekly_limit(
            teacher_lessons.get(teacher.id.as_str()).map(Vec::as_slice),
            teacher.max_lessons_per_week,
            "teacherLoad",
            &format!("教师 {}", teacher.name),
            &mut conflicts,
        );
    }
    for requirement in &project.requirements {
        if let Some((class, subject)) = class_map.get(requirement.class_id.as_str()).zip(subject_map.get(requirement.subject_id.as_str())) {
            let lessons = requirement_lessons.get(requirement.id.as_str()).map(Vec::as_slice);
            check_weekly_limit(
                lessons,
                requirement.weekly_lessons,
                "requirementLoad",
                &format!("{}的{}", class.name, subject.name),
                &mut conflicts,
            );
            if requirement.prefer_double_periods && requirement.weekly_lessons > 1 {
                if let Some(lessons) = lessons {
                    let singles = lessons.iter().filter(|lesson| lesson.duration == 1).count();
                    if singles > 1 {
                        warnings.push(format!("{}的{}优先连排，仍有 {singles} 节为单节", class.name, subject.name));
                    }
                }
            }
        }
    }

    ValidationReport { conflicts, warnings }
}

fn check_weekly_limit(
    lessons: Option<&[&Lesson]>,
    limit: u16,
    kind: &str,
    name: &str,
    conflicts: &mut Vec<ScheduleConflict>,
) {
    let Some(lessons) = lessons else { return };
    let load: u32 = lessons.iter().map(|lesson| u32::from(lesson.duration)).sum();
    if load > u32::from(limit) {
        conflicts.push(ScheduleConflict {
            severity: "error".to_string(),
            kind: kind.to_string(),
            message: format!("{name}周课时 {load} 超过上限 {limit}"),
            lesson_ids: lessons.iter().map(|lesson| lesson.id.clone()).collect(),
        });
    }
}

fn lesson_fits(format: &TimetableFormat, day: u8, period: u8, duration: u8) -> bool {
    if day == 0 || day > format.days_per_week || period == 0 || duration == 0 {
        return false;
    }
    let end = u16::from(period) + u16::from(duration) - 1;
    end <= u16::from(format.periods_per_day)
        && !format.break_times.iter().any(|item| {
            item.duration > 0 && item.after_period >= period && u16::from(item.after_period) < end
        })
}

pub(crate) fn refresh_schedule(project: &mut ProjectDocument, count_missing: bool) {
    let report = validate_schedule_data(project);
    project.schedule.conflicts = report.conflicts;
    project.schedule.warnings = report.warnings;
    let reasons: HashMap<_, _> = project.schedule.unscheduled.drain(..)
        .map(|item| (item.requirement_id, item.reason)).collect();
    if count_missing {
        let mut scheduled = HashMap::<_, u32>::new();
        for lesson in &project.schedule.lessons {
            *scheduled.entry(lesson.requirement_id.as_str()).or_default() += u32::from(lesson.duration);
        }
        for requirement in &project.requirements {
            let placed = scheduled.get(requirement.id.as_str()).copied().unwrap_or(0);
            if placed < u32::from(requirement.weekly_lessons) {
                project.schedule.unscheduled.push(UnscheduledRequirement {
                    requirement_id: requirement.id.clone(),
                    class_id: requirement.class_id.clone(),
                    subject_id: requirement.subject_id.clone(),
                    remaining_lessons: requirement.weekly_lessons - placed as u16,
                    reason: reasons.get(&requirement.id).cloned().unwrap_or_else(|| "尚未排入课表".to_string()),
                });
            }
        }
    }
    let info = &mut project.schedule.generation_info;
    info.total_requirements = project.requirements.len();
    info.scheduled_lessons = project.schedule.lessons.len();
    info.unscheduled_count = project.schedule.unscheduled.len();
    project.meta.status = schedule_status(project, count_missing).to_string();
}

pub(crate) fn schedule_status(project: &ProjectDocument, count_missing: bool) -> &'static str {
    if !count_missing || project.requirements.is_empty() {
        "draft"
    } else if project.schedule.conflicts.is_empty() && project.schedule.unscheduled.is_empty() {
        "scheduled"
    } else {
        "warning"
    }
}

fn collect_slot_conflicts(
    map: HashMap<(String, u8, u8), Vec<String>>,
    kind: &str,
    message: &str,
    conflicts: &mut Vec<ScheduleConflict>,
) {
    let mut slots: Vec<_> = map.into_iter().filter(|(_, ids)| ids.len() > 1).collect();
    slots.sort_unstable_by(|((owner_a, day_a, period_a), _), ((owner_b, day_b, period_b), _)| {
        (day_a, period_a, owner_a).cmp(&(day_b, period_b, owner_b))
    });
    for ((_, day, period), lesson_ids) in slots {
        conflicts.push(ScheduleConflict {
            severity: "error".to_string(),
            kind: kind.to_string(),
            message: format!("周{}第{period}节，{message}", day_name(day)),
            lesson_ids,
        });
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
        .filter(|room| room_matches_requirement(requirement, class, subject, room))
        .collect()
}

fn room_matches_requirement(requirement: &Requirement, class: &Class, subject: &Subject, room: &Room) -> bool {
    room.capacity >= class.student_count
        && requirement.preferred_room_type.as_ref().map_or(true, |room_type| room.room_type == *room_type)
        && (!subject.requires_special_room || room.room_type != "普通教室")
}

fn teacher_available(
    teacher: &Teacher, loads: &HashMap<String, u32>, slots: &HashSet<(String, u8, u8)>,
    day: u8, period: u8, duration: u8,
) -> bool {
    loads.get(&teacher.id).copied().unwrap_or(0) + u32::from(duration) <= u32::from(teacher.max_lessons_per_week)
        && !slot_blocked(&teacher.unavailable_slots, day, period, duration)
        && is_slot_free(slots, &teacher.id, day, period, duration)
}

fn room_available(room: &Room, slots: &HashSet<(String, u8, u8)>, day: u8, period: u8, duration: u8) -> bool {
    !slot_blocked(&room.unavailable_slots, day, period, duration)
        && is_slot_free(slots, &room.id, day, period, duration)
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

pub(crate) fn empty_schedule() -> ScheduleData {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slot_conflicts_exclude_singletons_and_preserve_order() {
        let mut slots = HashMap::new();
        for i in 0..100 {
            slots.insert((format!("single-{i}"), 1, 1), vec![format!("lesson-{i}")]);
        }
        // Deliberately mix the days, periods and owners; lesson IDs stay in input order.
        for (owner, day, period, ids) in [
            ("zeta", 2, 1, ["d", "c"]),
            ("alpha", 1, 3, ["b", "a"]),
            ("zeta", 1, 2, ["z", "y"]),
            ("alpha", 1, 2, ["x", "w"]),
        ] {
            slots.insert((owner.to_owned(), day, period), ids.map(str::to_owned).to_vec());
        }
        let mut conflicts = Vec::new();
        collect_slot_conflicts(slots, "classConflict", "重叠", &mut conflicts);

        assert_eq!(conflicts.len(), 4);
        for (conflict, (message, ids)) in conflicts.iter().zip([
            ("周一第2节，重叠", ["x", "w"]),
            ("周一第2节，重叠", ["z", "y"]),
            ("周一第3节，重叠", ["b", "a"]),
            ("周二第1节，重叠", ["d", "c"]),
        ]) {
            assert_eq!(conflict.severity, "error");
            assert_eq!(conflict.kind, "classConflict");
            assert_eq!(conflict.message, message);
            assert!(conflict.lesson_ids.iter().map(String::as_str).eq(ids));
        }
    }
}
