import type { Course } from "../../../../server/client/course-query";
import type { Slot } from "../../../../server/client/parse";
import { courseHues } from "../../components/WeekCourse";
import { maxJieci, maxWeek } from "../../shared/constants";

type GridEntry = {
  course: Course;
  teacher: string;
  location: string;
  slots: Slot[];
  hue?: number;
};

export type WeekCount = {
  week: number;
  count: number;
  hours: number;
  days: number[];
  dayCourses: Set<string>[];
  courseHours: Map<string, number>;
};

function emptyWeek(week: number): WeekCount {
  return {
    week,
    count: 0,
    hours: 0,
    days: Array(7).fill(0),
    dayCourses: Array.from({ length: 7 }, () => new Set()),
    courseHours: new Map(),
  };
}

export function gridData(courses: Course[]) {
  const hues = courseHues(courses.map((course) => course.courseCode || course.name));
  const items: GridEntry[] = [];
  const workload = new Map<number, WeekCount>();
  let periods = maxJieci;
  let weeks = maxWeek;
  for (const course of courses) {
    // Multiple rooms or teachers can describe the same period of one course.
    const seen = new Set<string>();
    for (const meeting of course.meetings) {
      const slots: Slot[] = [];
      for (const week of meeting.weeks) {
        weeks = Math.max(weeks, week);
        for (const period of meeting.periods) {
          periods = Math.max(periods, period);
          slots.push([week, meeting.weekday, period]);
          const key = [week, meeting.weekday, period].join(":");
          if (seen.has(key)) continue;
          seen.add(key);
          let row = workload.get(week);
          if (!row) {
            row = emptyWeek(week);
            workload.set(week, row);
          }
          row.hours++;
          row.days[meeting.weekday - 1]++;
          row.dayCourses[meeting.weekday - 1].add(course.id);
          row.courseHours.set(course.id, (row.courseHours.get(course.id) ?? 0) + 1);
          row.count = row.courseHours.size;
        }
      }
      items.push({
        course,
        slots,
        teacher: meeting.teacher,
        location: [...new Set(meeting.location.split(/[,，、]\s*/).filter(Boolean))].join("、"),
        hue: hues.get(course.courseCode || course.name),
      });
    }
  }
  const weekCounts = Array.from({ length: weeks }, (_, i) => workload.get(i + 1) ?? emptyWeek(i + 1));
  return { items, periods, weeks, weekCounts };
}
