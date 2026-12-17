import type { App } from "./types";
import { createContext, useContext } from "react";

const AppContext = createContext<App | null>(null);

export function AppProvider({ value, children }: { value: App; children: React.ReactNode }) {
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext() {
  const context = useContext(AppContext);
  if (!context) throw new Error("AppContext is not available");
  return context;
}
