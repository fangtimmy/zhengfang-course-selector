import { isActive, type Job } from "../../../shared/jobs";
import { waitForCompletion } from "./tasks";
export class RequestError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
  }
}
async function request<T>(path: string, method = "GET", payload?: unknown): Promise<T> {
  const response = await fetch(path.replace("/api/", "/api/v1/"), {
    method,
    headers: {
      Prefer: "respond-async",
      ...(payload !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok)
    throw new RequestError(data.error || "HTTP " + response.status, data.code, response.status);
  if (response.status !== 202) return data;
  let task: Job & { result: T };
  do {
    await waitForCompletion(data.id);
    task = await request("/api/jobs/" + data.id);
  } while (isActive(task));
  if (task.status !== "succeeded") throw new RequestError(task.message, task.errorCode || "failed", 409);
  return task.result;
}
export function apiGet<T>(path: string) {
  return request<T>(path);
}
export function apiPost<T>(path: string, payload: unknown) {
  return request<T>(path, "POST", payload);
}
export const apiPostEmpty = (path: string) => apiPost(path, {});
export const cancelJob = (id: string) => request("/api/jobs/" + id, "DELETE");
