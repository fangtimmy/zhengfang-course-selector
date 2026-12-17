import type { AcademicNode, AcademicCourse, NodeCourses, View } from "../../app/types";
function collectNodeCourses(nodes: View<AcademicNode[]>, nodeCourses: View<NodeCourses>) {
  const out: AcademicCourse[] = [];
  function walk(items: View<AcademicNode[]>) {
    for (const item of items || []) {
      const loaded = nodeCourses?.[item.id];
      if (Array.isArray(loaded)) out.push(...loaded);
      out.push(...(item.courses || []));
      walk(item.children || []);
    }
  }
  walk(nodes || []);
  return out;
}

export function academicFilterTerms(nodes: View<AcademicNode[]>, nodeCourses: View<NodeCourses>) {
  const terms = new Set<string>();
  for (const course of collectNodeCourses(nodes, nodeCourses)) {
    const value = [course.suggestedYear, course.suggestedTerm].filter(Boolean).join(" / ");
    if (value) terms.add(value);
  }
  return [...terms].filter(Boolean).sort();
}

export function academicFilterNatures(nodes: View<AcademicNode[]>, nodeCourses: View<NodeCourses>) {
  const natures = new Set<string>();
  for (const course of collectNodeCourses(nodes, nodeCourses)) {
    if (course.courseNature) natures.add(String(course.courseNature).trim());
  }
  return [...natures].filter(Boolean).sort();
}
