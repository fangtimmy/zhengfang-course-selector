import type { LogEntry } from "../shared/jobs";

export class Events {
  private listeners = new Set<(frame: string) => void>();
  logs: LogEntry[] = [];
  private seq = 0;
  emit(event: string, data: unknown) {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const send of this.listeners) send(frame);
  }
  log(message: string, fields: Partial<LogEntry> = {}) {
    const timestamp = new Date().toTimeString().slice(0, 8);
    const item: LogEntry = { id: ++this.seq, type: "business", level: "info", message, timestamp, ...fields };
    this.logs.push(item);
    if (this.logs.length > 300) this.logs.shift();
    this.emit("log", item);
  }
  stream(signal: AbortSignal, initial: () => [string, unknown][]) {
    const encoder = new TextEncoder();
    let stop: () => void;
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        const send = (text: string) => {
          if (!signal.aborted) controller.enqueue(encoder.encode(text));
        };
        const timer = setInterval(() => send(": keepalive\n\n"), 15000);
        stop = () => {
          clearInterval(timer);
          this.listeners.delete(send);
          signal.removeEventListener("abort", stop);
        };
        signal.addEventListener("abort", stop);
        this.listeners.add(send);
        for (const [event, data] of initial()) send(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      },
      cancel: () => stop(),
    });
    return new Response(stream, {
      headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" },
    });
  }
}
