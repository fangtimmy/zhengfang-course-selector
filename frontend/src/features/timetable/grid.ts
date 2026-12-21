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

export function gridData(courses: Course[]) {
  const hues = courseHues(courses.map((course) => course.courseCode || course.name));
  const items: GridEntry[] = [];
  const counts = new Map<number, Set<string>>();
  let periods = maxJieci;
  let weeks = maxWeek;
  for (const course of courses) {
    for (const meeting of course.meetings) {
      const slots: Slot[] = [];
      for (const week of meeting.weeks) {
        weeks = Math.max(weeks, week);
        const ids = counts.get(week) ?? new Set<string>();
        ids.add(course.id);
        counts.set(week, ids);
        for (const period of meeting.periods) {
          periods = Math.max(periods, period);
          slots.push([week, meeting.weekday, period]);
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
  const weekCounts = Array.from({ length: weeks }, (_, i) => ({
    week: i + 1,
    count: counts.get(i + 1)?.size ?? 0,
  }));
  return { items, periods, weeks, weekCounts };
}
