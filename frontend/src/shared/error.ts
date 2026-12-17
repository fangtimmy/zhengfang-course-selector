export function showError(error: unknown) {
  console.error(error);
  alert(error instanceof Error ? error.message : String(error));
}
