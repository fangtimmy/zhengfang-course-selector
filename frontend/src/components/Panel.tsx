import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function PanelHeader({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="panel-header">
      <h2>
        <Icon aria-hidden className="size-3.5" />
        {title}
      </h2>
      {children}
    </header>
  );
}

export function FieldRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="class-meta">
      <div>{label}</div>
      <div>{children}</div>
    </div>
  );
}
