import { useEffect } from "react";
import { useAppContext } from "./app/app-context";
import { LoginOverlay } from "./features/auth/LoginOverlay";
import { AppShell } from "./shell/AppShell";
import { ModalLayer } from "./shell/ModalLayer";

export default function App() {
  const app = useAppContext();
  useEffect(() => {
    app.start().catch(console.error);
  }, [app]);
  return (
    <>
      <LoginOverlay />
      <AppShell />
      <ModalLayer />
    </>
  );
}
