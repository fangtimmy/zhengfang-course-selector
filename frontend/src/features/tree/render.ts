import type { Feature } from "../../app/types";
export function createTreeRenderer({ state }: Pick<Feature, "state">) {
  return function renderTree() {
    state.treeVersion += 1;
  };
}
