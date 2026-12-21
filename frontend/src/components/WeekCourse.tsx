import type { CSSProperties } from "react";
import { Button } from "./ui/button";
import { cx } from "../shared/utils";

// Build the palette before filtering by week so each course keeps its hue.
export function courseHues(keys: string[]) {
  const unique = [...new Set(keys)].sort();
  return new Map(unique.map((key, index) => [key, (235 + (index * 360) / unique.length) % 360]));
}

function courseStyle(hue = 235) {
  return { "--course-hue": hue } as CSSProperties;
}

export function CourseDot({ hue }: { hue?: number }) {
  return <span className="course-dot" style={courseStyle(hue)} />;
}

type Props = {
  name?: string;
  hue?: number;
  details: (string | false | undefined)[];
  title?: string;
  ariaLabel?: string;
  changed?: boolean;
  onInspect?: () => void;
};

export function WeekCourse({ name, hue, details, title, ariaLabel, changed, onInspect }: Props) {
  const props = { className: cx("week-course", changed && "is-different"), style: courseStyle(hue), title };
  const content = (
    <>
      {name && <span>{name}</span>}
      {details.map((detail, index) => detail && <small key={index}>{detail}</small>)}
    </>
  );
  if (onInspect)
    return (
      <Button variant="ghost" {...props} aria-label={ariaLabel} onClick={onInspect}>
        {content}
      </Button>
    );
  return <div {...props}>{content}</div>;
}
