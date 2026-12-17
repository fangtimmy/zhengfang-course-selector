export interface Job {
  id: string;
  name: string;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  message: string;
  completed?: number;
  total?: number;
  queuedAt: number;
  startedAt?: number;
  endedAt?: number;
  cancellable: boolean;
  position?: number;
  errorCode?: string;
}
export interface LogEntry {
  id: number;
  timestamp: string;
  level: "info" | "warn" | "error";
  type: "request" | "business" | "system" | "debug";
  message: string;
  requestId?: string;
  phase?: "start" | "finish";
  method?: string;
  path?: string;
  status?: number;
  ms?: number;
}
export const isActive = (task: Job) => task.status === "queued" || task.status === "running";
