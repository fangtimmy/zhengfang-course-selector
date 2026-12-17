import { createRoot } from "react-dom/client";
import { AppProvider } from "./app/app-context";
import App from "./App";
import "./styles/index.css";
import { createApp } from "./app/create-app";

async function main() {
  const app = createApp();
  await app.auth.loadBootstrap();
  const root = createRoot(document.getElementById("app")!);
  root.render(
    <AppProvider value={app}>
      <App />
    </AppProvider>,
  );
}

main().catch((error) => {
  console.error(error);
  alert(error.message || String(error));
});
