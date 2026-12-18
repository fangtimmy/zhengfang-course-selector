import { Button } from "./ui/button";
import { cx } from "../shared/utils";

export function createCourseColors() {
  const colors = new Map<string, number>();
  return (key: string) => {
    if (!colors.has(key)) colors.set(key, colors.size % 8);
    return colors.get(key);
  };
}

type Props = {
  name?: string;
  color?: number | string;
  details: (string | false | undefined)[];
  title?: string;
  changed?: boolean;
  onInspect?: () => void;
};

export function WeekCourse({ name, color, details, title, changed, onInspect }: Props) {
  const props = { className: cx("week-course", changed && "is-different"), "data-color": color, title };
  const content = (
    <>
      {name && <span>{name}</span>}
      {details.map((detail, index) => detail && <small key={index}>{detail}</small>)}
    </>
  );
  if (onInspect)
    return (
      <Button variant="ghost" {...props} onClick={onInspect}>
        {content}
      </Button>
    );
  return <div {...props}>{content}</div>;
}
