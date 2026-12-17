import type { Feature, AuthResult, Bootstrap, Probe } from "../../app/types";
import { apiGet, apiPost } from "../../api/client";

export function createAuthFeature({ state, getApp }: Feature) {
  function setLoginStatus(text: string) {
    state.auth.loginStatus = text;
  }

  function updateAuthStatus() {
    if (state.bootstrap?.baseUrl) setLoginBaseUrl(state.bootstrap.baseUrl);
  }

  function getLoginBaseUrl() {
    if (state.auth.baseUrl === "__custom__") return state.auth.customBaseUrl.trim();
    return state.auth.baseUrl;
  }

  function syncCustomAddressInput() {
    return state.auth.baseUrl === "__custom__";
  }

  function updateAddressOptionLatency(url: string, ms: number) {
    const choice = state.bootstrap?.addressChoices?.find((item) => item.url === url);
    if (choice) choice.latencyMs = ms;
  }

  async function updateSslVerifySetting() {
    const disableSslVerify = state.auth.disableSslVerify;
    if (state.bootstrap) state.bootstrap.disableSslVerify = disableSslVerify;
    await apiPost("/api/settings", { disableSslVerify });
  }

  async function loadBootstrap() {
    const app = getApp();
    state.bootstrap = await apiGet<Bootstrap>("/api/bootstrap");
    state.auth.baseUrl = state.bootstrap.baseUrl || state.bootstrap.addressChoices?.[0]?.url || "";
    if (
      state.bootstrap.baseUrl &&
      !state.bootstrap.addressChoices.some((item) => item.url === state.bootstrap?.baseUrl)
    ) {
      state.auth.baseUrl = "__custom__";
      state.auth.customBaseUrl = state.bootstrap.baseUrl;
    }
    state.auth.disableSslVerify = Boolean(state.bootstrap.disableSslVerify);
    state.auth.studentNumber = state.bootstrap.savedCredentials?.studentNumber || "";
    app.tree.syncSearchScopeOptions();
    app.tree.restoreSavedTabs();
    if (state.bootstrap.authenticated) {
      app.tree.applyTreeState(state.bootstrap.tree);
      state.timetable = state.bootstrap.timetable || state.timetable;
      state.auth.loginVisible = false;
      state.auth.password = "";
      state.auth.cookieInput = "";
      app.tree.syncSearchScopeOptions();
      app.tree.setFilterStatus();
      app.tree.renderTree();

      return;
    }
    state.auth.loginVisible = true;
    if (state.bootstrap.sessionExpired) {
      setLoginStatus("教务会话已过期，请重新登录");
    }
  }

  async function login(method: "saved" | "password" | "cookie") {
    const bootstrap = state.bootstrap;
    const auth = state.auth;
    if (!bootstrap || auth.pending) return;
    auth.pending = true;
    const app = getApp();
    setLoginStatus("正在登录…");
    try {
      const baseUrl = getLoginBaseUrl();
      const options = { baseUrl, disableSslVerify: auth.disableSslVerify };
      const cookies = auth.cookieInput.trim();
      if (method === "cookie" && !cookies) throw new Error("请粘贴 Cookie");
      const result =
        method === "cookie"
          ? await apiPost<AuthResult>("/api/login/cookie", { ...options, cookies })
          : await apiPost<AuthResult>("/api/login", {
              ...options,
              useSaved: method === "saved",
              studentNumber: auth.studentNumber.trim(),
              password: auth.password,
              saveCredentials: auth.saveCredentials,
            });
      Object.assign(bootstrap, options, {
        authenticated: true,
        sessionExpired: false,
        sessionId: result.sessionId,
        studentNumber: result.studentNumber,
        tree: result.tree,
        timetable: result.timetable,
        categories: result.categories,
      });
      if (method === "password" && auth.saveCredentials)
        bootstrap.savedCredentials = {
          available: true,
          studentNumber: result.studentNumber,
          masked: result.studentNumber.replace(/.(?=.{2})/g, "*"),
        };
      app.tree.restoreSavedTabs();
      app.tree.applyTreeState(result.tree);
      app.timetable.applyTimetable(result.timetable);
      state.activeTab = "tree";
      auth.loginVisible = false;
      auth.password = "";
      auth.cookieInput = "";
      updateAuthStatus();
      setLoginStatus("");
    } catch (error) {
      setLoginStatus(error instanceof Error ? error.message : String(error));
    } finally {
      auth.pending = false;
    }
  }
  async function testLoginAddresses() {
    const addresses = (state.bootstrap?.addressChoices || []).map((item) => ({
      label: item.description,
      url: item.url,
    }));
    const customUrl = state.auth.customBaseUrl.trim();
    if (customUrl) addresses.push({ label: "自定义地址", url: customUrl });
    state.speedRows = addresses.map((item) => ({
      ...item,
      statusClass: "is-pending",
      status: "等待中",
      ms: "-",
      message: "-",
    }));
    state.speedModalVisible = true;
    await Promise.all(
      addresses.map(async (address, index) => {
        state.speedRows[index] = { ...state.speedRows[index], status: "测试中" };
        try {
          const data = await apiPost<Probe>("/api/addresses/test", {
            addresses: [address],
            disableSslVerify: state.auth.disableSslVerify,
          });
          const item = data.items?.[0];
          if (!item) throw new Error("无测速结果");
          state.speedRows[index] = {
            ...state.speedRows[index],
            statusClass: item.ok ? "is-ok" : "is-error",
            status: `${item.ok ? "可达" : "失败"}${"status" in item && item.status ? ` / ${item.status}` : ""}`,
            ms: `${item.ms}ms`,
            message: item.message || "",
          };
          if (item.ok) updateAddressOptionLatency(item.url, item.ms);
        } catch (error) {
          state.speedRows[index] = {
            ...state.speedRows[index],
            statusClass: "is-error",
            status: "失败",
            ms: "-",
            message: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    );
  }

  function closeSpeedModal() {
    state.speedModalVisible = false;
  }

  function setLoginBaseUrl(url: string) {
    const matched = state.bootstrap?.addressChoices?.some((option) => option.url === url);
    if (matched) state.auth.baseUrl = url;
    else {
      state.auth.baseUrl = "__custom__";
      state.auth.customBaseUrl = url;
    }
  }

  return {
    setLoginStatus,
    updateAuthStatus,
    getLoginBaseUrl,
    syncCustomAddressInput,
    updateSslVerifySetting,
    loadBootstrap,
    doLogin: (useSaved = false) => login(useSaved ? "saved" : "password"),
    doLoginWithCookie: () => login("cookie"),
    testLoginAddresses,
    closeSpeedModal,
    setLoginBaseUrl,
  };
}
