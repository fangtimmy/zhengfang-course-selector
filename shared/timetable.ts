import type { Course } from "../server/client/course-query";

export function academicCourses(courses: Course[], status = "all", semester = "all") {
  return courses.filter(
    (course) =>
      (status === "all" || course.status.code === status) &&
      (semester === "all" || course.details.学期 === semester),
  );
}
