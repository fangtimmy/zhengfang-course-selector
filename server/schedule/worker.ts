import { solve, type Input } from "./solver";
import type { RuleDocument } from "./rules";

export type Command = { input: Input } | { rules: RuleDocument } | { offset: number };
let search: ReturnType<typeof solve>;
self.onmessage = ({ data }: MessageEvent<Command>) => {
  if ("input" in data) {
    search = solve(data.input);
    self.postMessage(search.initial);
  } else if ("rules" in data) self.postMessage(search.rank(data.rules));
  else self.postMessage(search.page(data.offset));
};
