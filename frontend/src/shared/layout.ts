import { state } from "../app/state";
import { ACTIVITY_HEIGHT_KEY, LEFT_WIDTH_KEY, SIDEBAR_COLLAPSED_KEY } from "./constants";
import { clamp } from "./utils";

export function applyStoredLayout() {
  const storedLeftWidth = Number(window.localStorage.getItem(LEFT_WIDTH_KEY) || 0);
  const storedActivityHeight = Number(window.localStorage.getItem(ACTIVITY_HEIGHT_KEY) || 0);
  if (storedLeftWidth > 0) {
    document.documentElement.style.setProperty("--left-pane-width", `${storedLeftWidth}px`);
  }
  if (storedActivityHeight > 0) {
    document.documentElement.style.setProperty("--activity-height", `${storedActivityHeight}px`);
  }
  state.sidebarCollapsed = window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  document.body.classList.toggle("sidebar-collapsed", state.sidebarCollapsed);
}

export function constrainLayoutVars() {
  const mainLayout = document.querySelector(".main-layout");
  const rightPane = document.querySelector(".right-pane");
  if (mainLayout && window.innerWidth > 960) {
    const saved = document.documentElement.style.getPropertyValue("--left-pane-width");
    if (saved.endsWith("px")) {
      const next = clamp(parseFloat(saved), 360, Math.max(420, mainLayout.clientWidth - 286));
      document.documentElement.style.setProperty("--left-pane-width", next + "px");
    }
  }
  if (rightPane) {
    const current =
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--activity-height")) || 220;
    const next = clamp(current, 120, Math.max(120, rightPane.clientHeight - 120));
    document.documentElement.style.setProperty("--activity-height", `${next}px`);
  }
}

export function bindSplitters() {
  const mainSplitter = document.getElementById("main-splitter");
  const activitySplitter = document.getElementById("activity-splitter");

  if (mainSplitter) {
    mainSplitter.addEventListener("pointerdown", (event) => {
      if (window.innerWidth <= 960) return;
      event.preventDefault();
      mainSplitter.classList.add("is-dragging");
      const onMove = (moveEvent: PointerEvent) => {
        const maxWidth = Math.max(420, window.innerWidth - 280 - 6);
        const next = clamp(moveEvent.clientX, 360, maxWidth);
        document.documentElement.style.setProperty("--left-pane-width", `${next}px`);
        window.localStorage.setItem(LEFT_WIDTH_KEY, String(next));
      };
      const onUp = () => {
        mainSplitter.classList.remove("is-dragging");
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });
  }

  if (activitySplitter) {
    activitySplitter.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      activitySplitter.classList.add("is-dragging");
      const pane = document.querySelector(".right-pane");
      const onMove = (moveEvent: PointerEvent) => {
        if (!pane) return;
        const rect = pane.getBoundingClientRect();
        const next = clamp(rect.bottom - moveEvent.clientY, 120, Math.max(120, pane.clientHeight - 120));
        document.documentElement.style.setProperty("--activity-height", `${next}px`);
        window.localStorage.setItem(ACTIVITY_HEIGHT_KEY, String(next));
      };
      const onUp = () => {
        activitySplitter.classList.remove("is-dragging");
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });
  }

  window.addEventListener("resize", constrainLayoutVars);
}
