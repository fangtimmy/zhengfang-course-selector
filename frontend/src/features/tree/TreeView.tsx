import type { Category, Entity, Section } from "../../app/types";
import { useEffect, useRef } from "react";
import { useSnapshot } from "valtio";
import { useAppContext } from "../../app/app-context";
import {
  classConflicts,
  classHasCapacity,
  classMuted,
  courseCompleted,
  courseExceedsCredit,
  courseMuted,
  isSelectedClass,
  isSelectedCourse,
  state,
} from "../../app/state";
import { classMatchesSearch, courseMatchesSearch, normalizedSearchQuery, textMatchesSearch } from "./search";
import { cx } from "../../shared/utils";
import { Button } from "../../components/ui/button";
import {
  Check,
  ChevronRight,
  ChevronDown,
  CircleMinus,
  CirclePlus,
  Ellipsis,
  Eye,
  Minus,
  RefreshCw,
  X,
} from "lucide-react";
import { Spinner } from "../../components/ui/spinner";
import { Badge } from "../../components/ui/badge";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../../components/ui/menu";

function TreeRow({
  level,
  selected,
  muted,
  expandable,
  expanded,
  onClick,
  refreshing,
  children,
}: {
  level: number;
  selected?: boolean;
  muted?: boolean;
  expandable?: boolean;
  expanded?: boolean;
  onClick?: (event: React.MouseEvent | React.KeyboardEvent) => void;
  refreshing?: boolean;
  children: React.ReactNode;
}) {
  const labelColor = selected
    ? "text-success"
    : muted
      ? "text-muted-foreground"
      : level === 0
        ? "text-foreground font-medium"
        : level === 1
          ? "text-foreground"
          : "";
  return (
    <div
      className={cx(
        "tree-row",
        `level-${level}`,
        selected && "selected",
        muted && "muted",
        "group text-foreground hover:bg-accent",
      )}
      role="treeitem"
      tabIndex={0}
      onClick={onClick}
      aria-expanded={expandable ? expanded : undefined}
      aria-level={level + 1}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        onClick?.(e);
      }}
    >
      <span className="tree-indicator">
        {refreshing ? (
          <Spinner className="size-3.5" aria-label="刷新中" />
        ) : (
          expandable && (expanded ? <ChevronDown /> : <ChevronRight />)
        )}
      </span>
      <div
        className={cx(
          "tree-label flex-1 min-w-0 whitespace-pre-wrap break-words text-[13px] leading-[1.45]",
          labelColor,
        )}
      >
        {children}
      </div>
    </div>
  );
}

function TreeStatus({
  label,
  loading = false,
  count = 1,
  onRetry,
}: {
  label: string;
  loading?: boolean;
  count?: number;
  onRetry?: () => void;
}) {
  return (
    <div role="status" className="tree-status text-[13px] leading-[1.45] text-muted-foreground">
      <div className="tree-row">
        <span className="tree-indicator" />
        <div className="tree-row-grid">
          {loading ? <Spinner aria-hidden="true" className="size-3.5" /> : <span />}
          <div className="flex items-center gap-2">
            <span>{label}</span>
            {onRetry && (
              <Button size="xs" variant="ghost" onClick={onRetry}>
                重试
              </Button>
            )}
          </div>
        </div>
      </div>
      {loading &&
        Array.from({ length: Math.min(8, count) - 1 }, (_, i) => (
          <div className="tree-row" key={i} aria-hidden="true">
            <span />
            <div className="tree-row-grid">
              <span />
              <span className="h-2 w-1/3 rounded bg-muted" />
            </div>
          </div>
        ))}
    </div>
  );
}

function RowChrome({
  selectionState,
  checkLabel,
  onToggleCheck,
  children,
}: {
  selectionState: string;
  checkLabel: string;
  onToggleCheck: () => void;
  children: React.ReactNode;
}) {
  const sel = selectionState || "inherit";
  return (
    <div className="tree-row-grid">
      <button
        type="button"
        className={cx(
          "relative inline-flex size-4 shrink-0 items-center justify-center rounded-[.25rem] border transition-colors",
          sel === "include"
            ? "border-primary bg-primary text-primary-foreground"
            : sel === "exclude"
              ? "border-destructive bg-destructive text-primary"
              : sel === "inherited"
                ? "border-primary/30 bg-primary/10 text-primary"
                : sel === "partial"
                  ? "border-primary/30 bg-primary/10 text-primary"
                  : "border-input bg-background shadow-xs/5 dark:bg-input/32",
          "group-[.muted]:opacity-55",
        )}
        aria-label={checkLabel || "切换选择"}
        onClick={(e) => {
          e.stopPropagation();
          onToggleCheck?.();
        }}
      >
        {sel === "include" && <Check className="size-3" strokeWidth={3} />}
        {sel === "exclude" && <X className="size-3" strokeWidth={2.5} />}
        {sel === "inherited" && <Check className="size-3" strokeWidth={3} />}
        {sel === "partial" && <Minus className="size-3" strokeWidth={3} />}
      </button>
      {children}
    </div>
  );
}

function RowMoreMenu({ children }: { children: React.ReactNode }) {
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            className="opacity-0 group-hover:opacity-100 group-[.selected]:opacity-100"
            onClick={(e) => e.stopPropagation()}
          />
        }
      >
        <Ellipsis />
      </MenuTrigger>
      <MenuPopup align="end">{children}</MenuPopup>
    </Menu>
  );
}

function Cell({ className, children }: { className?: string; children: React.ReactNode }) {
  return <span className={cx(className, "min-w-0 truncate")}>{children || "-"}</span>;
}

function TreeChip({ type, children }: { type?: string; children: React.ReactNode }) {
  return <Badge variant={type === "selected" ? "info" : "secondary"}>{children}</Badge>;
}

function CourseSummary({ category, course }: { category: Category; course: Entity }) {
  const app = useAppContext();
  const snap = useSnapshot(state);
  const reasons = [
    isSelectedCourse(course) ? "已选" : null,
    snap.filters.credit && courseExceedsCredit(course) ? "超学分" : null,
    snap.filters.completed && courseCompleted(course) ? "已修读" : null,
  ].filter(Boolean);

  return (
    <RowChrome
      selectionState={app.tree.selectionDisplayState("course", category.id, course.kchId)}
      checkLabel={`切换课程 ${course.courseName} 的排课选择`}
      onToggleCheck={() => app.tree.toggleCourseSelection(category.id, course.kchId)}
    >
      <div className="tree-table tree-course-table">
        <Cell className="tree-table-main text-inherit">
          {course.courseName}{" "}
          {reasons.map((r) => (
            <TreeChip key={r} type={r === "已选" ? "selected" : ""}>
              {r}
            </TreeChip>
          ))}
        </Cell>
        <Cell className="tree-table-code text-muted-foreground">{course.kchId}</Cell>
        <Cell className="tree-table-credit text-foreground">
          {course.creditText ? `${course.creditText}学分` : "-"}
        </Cell>
        <Cell className="tree-table-count text-muted-foreground">
          {course.classesLoaded ? course.classIds?.length : course.classCount} 教学班
        </Cell>
      </div>
      <RowMoreMenu>
        <MenuItem onClick={() => app.timetable.openCourseModal(category.id, course)}>
          <Eye aria-hidden="true" />
          显示详情
        </MenuItem>
        <MenuItem
          onClick={() => app.tree.refreshCourseClasses(category.id, course.kchId).catch(app.showError)}
        >
          <RefreshCw aria-hidden="true" />
          刷新教学班
        </MenuItem>
      </RowMoreMenu>
    </RowChrome>
  );
}

function ClassSummary({ category, course, item }: { category: Category; course: Entity; item: Section }) {
  const app = useAppContext();
  const snap = useSnapshot(state);
  const teacher = item.teacherTitle
    ? `${item.teacherName}/${item.teacherTitle}`
    : item.teacherName || "未标注教师";
  const hasCap = classHasCapacity(item);
  const timeReasons = [
    snap.filters.conflict && classConflicts(item) && !isSelectedClass(item) ? "时间冲突" : null,
  ].filter(Boolean);

  return (
    <RowChrome
      selectionState={app.tree.selectionDisplayState("class", category.id, course.kchId, item)}
      checkLabel={`切换教学班 ${item.classNo} 的排课选择`}
      onToggleCheck={() => app.tree.toggleClassSelection(category.id, course.kchId, item)}
    >
      <div className="tree-table tree-class-table">
        <Cell className="tree-table-code text-muted-foreground">
          {item.index}. {item.classNo}
          {isSelectedClass(item) ? <TreeChip type="selected">已选</TreeChip> : null}
        </Cell>
        <Cell className="tree-table-teacher text-muted-foreground">{teacher}</Cell>
        <Cell className="tree-table-time text-muted-foreground">
          {item.sksj}{" "}
          {timeReasons.map((r) => (
            <TreeChip key={r}>{r}</TreeChip>
          ))}
        </Cell>
        <Cell className="tree-table-location text-muted-foreground">{item.location}</Cell>
        <Cell className="tree-table-prop text-muted-foreground">{item.courseProperty}</Cell>
        <Cell
          className={cx(
            "tree-table-count",
            snap.filters.highlightCapacity && hasCap
              ? "is-has-capacity text-success"
              : "text-muted-foreground",
          )}
        >
          {item.selectedCount}/{item.capacity}
        </Cell>
      </div>
      <RowMoreMenu>
        <MenuItem onClick={() => app.timetable.openClassModal(category.id, course, item)}>
          <Eye aria-hidden="true" />
          显示详情
        </MenuItem>
        <MenuItem onClick={() => app.timetable.chooseOrWithdrawClass(category.id, item).catch(app.showError)}>
          {isSelectedClass(item) ? (
            <>
              <CircleMinus aria-hidden="true" />
              退选
            </>
          ) : (
            <>
              <CirclePlus aria-hidden="true" />
              选课
            </>
          )}
        </MenuItem>
      </RowMoreMenu>
    </RowChrome>
  );
}

function ClassRows({ category, course }: { category: Category; course: Entity }) {
  const app = useAppContext();
  const snap = useSnapshot(state);
  void snap.treeVersion;
  const tab = app.tree.activeCourseTab();
  const courseKey = `${category.id}:${course.kchId}`;
  const classItems = app.tree.classBucket(category.id, course.kchId);
  const query = tab?.localFilter || "";
  const loading = app.tree.loadingCourses(tab).has(courseKey);
  const filter =
    normalizedSearchQuery(state, query) && !textMatchesSearch(state, query, course.courseName, course.kchId);
  const items = filter ? classItems?.filter((item) => classMatchesSearch(state, item, query)) : classItems;
  return (
    <div className="tree-children" role="group" aria-busy={loading}>
      {!items ? (
        loading ? (
          <TreeStatus loading label="加载教学班中…" count={course.classCount} />
        ) : (
          <TreeStatus
            label="教学班未加载"
            onRetry={() => app.tree.loadCourseClasses(category.id, course.kchId).catch(app.showError)}
          />
        )
      ) : !items.length ? (
        <TreeStatus label={classItems?.length ? "无匹配教学班" : "暂无教学班"} />
      ) : (
        items.map((item) => (
          <TreeRow
            key={`${item.classKey || item.jxbId}`}
            level={2}
            selected={isSelectedClass(item)}
            muted={classMuted(course, item)}
            onClick={() => app.timetable.openClassModal(category.id, course, item)}
          >
            <ClassSummary category={category} course={course} item={item} />
          </TreeRow>
        ))
      )}
    </div>
  );
}

function CourseRows({ category, course }: { category: Category; course: Entity }) {
  const app = useAppContext();
  const snap = useSnapshot(state);
  void snap.treeVersion;
  const tab = app.tree.activeCourseTab();
  const courseKey = `${category.id}:${course.kchId}`;
  const expanded = app.tree.expandedCourses(tab)?.has(courseKey);

  return (
    <>
      <TreeRow
        level={1}
        refreshing={course.classesLoaded && app.tree.loadingCourses(tab).has(courseKey)}
        selected={isSelectedCourse(course)}
        muted={courseMuted(category.id, course)}
        expandable
        expanded={expanded}
        onClick={() => app.tree.toggleCourse(category.id, course.kchId)}
      >
        <CourseSummary category={category} course={course} />
      </TreeRow>
      {expanded && <ClassRows category={category} course={course} />}
    </>
  );
}

function CategoryRows({
  category,
  shouldRenderCourse,
}: {
  category: Category;
  shouldRenderCourse: (id: number, course: Entity) => boolean;
}) {
  const app = useAppContext();
  const snap = useSnapshot(state);
  void snap.treeVersion;
  const tab = app.tree.activeCourseTab();
  const bucket = app.tree.categoryBucket(category.id, tab);
  const courses = bucket?.courses || [];
  const query = tab?.localFilter || "";
  let renderCourses = courses;
  if (normalizedSearchQuery(state, query)) {
    renderCourses = courses.filter((course) => shouldRenderCourse(category.id, course));
  }
  const categoryMuted =
    renderCourses.length > 0 && renderCourses.every((course) => courseMuted(category.id, course));
  const expanded = app.tree.expandedCategories(tab)?.has(category.id);
  const loading = app.tree.loadingCategories(tab)?.has(category.id);
  const countText = (() => {
    if (!bucket?.loaded) return "";
    const count = renderCourses.length;
    return bucket.hasMore ? `${count}+` : String(count);
  })();

  return (
    <>
      <TreeRow
        level={0}
        refreshing={bucket.loaded && loading}
        muted={categoryMuted}
        expandable
        expanded={expanded}
        onClick={() => app.tree.toggleCategory(category.id)}
      >
        <RowChrome
          selectionState={app.tree.selectionDisplayState("category", category.id)}
          checkLabel={`切换大类 ${category.name} 的排课选择`}
          onToggleCheck={() => app.tree.toggleCategorySelection(category.id)}
        >
          {category.name}
          {countText && ` (${countText})`}
          <RowMoreMenu>
            <MenuItem onClick={() => app.tree.refreshCategoryCourses(category.id).catch(app.showError)}>
              <RefreshCw aria-hidden="true" />
              刷新课程
            </MenuItem>
          </RowMoreMenu>
        </RowChrome>
      </TreeRow>
      {expanded && (
        <div className="tree-children" role="group" aria-busy={loading}>
          {!bucket.loaded ? (
            loading ? (
              <TreeStatus loading label="加载课程中…" />
            ) : (
              <TreeStatus
                label="课程未加载"
                onRetry={() => app.tree.loadSearchCategoryCourses(tab, category.id, 1).catch(app.showError)}
              />
            )
          ) : (
            <>
              {!renderCourses.length && <TreeStatus label={courses.length ? "无匹配课程" : "暂无课程"} />}
              {renderCourses.map((course) => (
                <CourseRows key={course.kchId} category={category} course={course} />
              ))}
              {bucket.hasMore && (
                <Button
                  variant="ghost"
                  size="sm"
                  loading={loading}
                  className="tree-more"
                  onClick={() => {
                    app.tree
                      .loadSearchCategoryCourses(tab, category.id, bucket.nextPage)
                      .catch(app.showError);
                  }}
                >
                  加载更多
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}

export function TreeView() {
  const app = useAppContext();
  const snap = useSnapshot(state);
  void snap.treeVersion;
  const treeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = treeRef.current;
    if (!container) return;
    // restore new tab's scroll
    const newTab = app.tree.activeCourseTab();
    requestAnimationFrame(() => {
      container.scrollTop = newTab.scrollTop || 0;
    });
  }, [snap.activeCourseTabId]);

  const shouldRenderCourse = (categoryId: number, course: Entity) => {
    return courseMatchesSearch(state, categoryId, course, app.tree.activeCourseTab()?.localFilter || "");
  };

  return (
    <div
      id="course-tree"
      role="tree"
      aria-label="课程"
      ref={treeRef}
      className="tree-view flex-1 py-1 pb-2 bg-background"
      data-tree-version={snap.treeVersion}
      onScroll={(e) => {
        app.tree.activeCourseTab().scrollTop = e.currentTarget.scrollTop;
      }}
    >
      {snap.categories.map((category) => (
        <CategoryRows key={category.id} category={category} shouldRenderCourse={shouldRenderCourse} />
      ))}
    </div>
  );
}
