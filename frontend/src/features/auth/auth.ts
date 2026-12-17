import type { Feature, AccountList, Bootstrap, Probe } from "../../app/types";
import { resetWorkspace } from "../../app/state";
import { apiGet, apiPost, RequestError } from "../../api/client";

export function createAuthFeature({ state, getApp }: Feature) {
  function setLoginStatus(text: string) {
    state.auth.loginStatus = text;
  }

  function getLoginBaseUrl() {
    if (state.auth.baseUrl === "__custom__") return state.auth.customBaseUrl.trim();
    return state.auth.baseUrl;
  }

  function updateAddressOptionLatency(url: string, ms: number) {
    const choice = state.bootstrap?.addressChoices?.find((item) => item.url === url);
    if (choice) choice.latencyMs = ms;
  }

  async function updateSslVerifySetting() {
    const disableSslVerify = state.auth.disableSslVerify;
    if (state.bootstrap?.authenticated) return;
    if (state.bootstrap) state.bootstrap.disableSslVerify = disableSslVerify;
    await apiPost("/api/settings", { disableSslVerify });
  }

  let bootstrapVersion = 0;
  async function loadBootstrap() {
    const version = ++bootstrapVersion;
    const next = await apiGet<Bootstrap>("/api/bootstrap");
    if (version !== bootstrapVersion) return;
    const app = getApp();
    if (state.bootstrap?.sessionId !== next.sessionId) resetWorkspace();
    state.bootstrap = next;
    const auth = state.auth;
    auth.customBaseUrl = "";
    setLoginBaseUrl(next.baseUrl);
    auth.disableSslVerify = next.disableSslVerify;
    auth.studentNumber = next.accounts.length === 1 ? next.accounts[0].studentNumber : "";
    auth.password = "";
    auth.cookieInput = "";
    auth.saveCredentials = false;
    auth.loginTab = next.accounts.length ? "saved" : "password";
    auth.loginVisible = !next.authenticated;
    setLoginStatus(next.sessionExpired ? "教务会话已过期，请重新登录" : "");
    if (next.authenticated) {
      app.tree.applyTreeState(next.tree);
      if (next.timetable) state.timetable = next.timetable;
    }
    app.tree.restoreSavedTabs();
    app.tree.syncSearchScopeOptions();
    app.tree.setFilterStatus();
    app.tree.renderTree();
  }

  function showLogin(tab = "saved") {
    const auth = state.auth;
    setLoginBaseUrl(state.bootstrap?.baseUrl || getLoginBaseUrl());
    auth.disableSslVerify = state.bootstrap?.disableSslVerify ?? true;
    auth.studentNumber = "";
    auth.password = "";
    auth.cookieInput = "";
    auth.saveCredentials = false;
    auth.loginTab = tab;
    auth.loginVisible = true;
    setLoginStatus("");
  }

  async function changeAccount(action: () => Promise<unknown>) {
    const auth = state.auth;
    if (auth.pending) return;
    auth.pending = true;
    setLoginStatus("");
    try {
      await action();
      await loadBootstrap();
    } catch (error) {
      if (error instanceof RequestError && (error.code === "session_changed" || error.code === "cancelled"))
        await loadBootstrap();
      if (!auth.loginVisible) getApp().showError(error);
      else setLoginStatus(error instanceof Error ? error.message : String(error));
    } finally {
      auth.pending = false;
    }
  }

  function login(method: "password" | "cookie", accountId?: string) {
    const auth = state.auth;
    return changeAccount(async () => {
      const saved = state.bootstrap?.accounts.find((a) => a.id === accountId);
      const baseUrl = saved?.baseUrl || getLoginBaseUrl();
      const options = { baseUrl, disableSslVerify: auth.disableSslVerify };
      if (method === "cookie") {
        const cookies = auth.cookieInput.trim();
        if (!cookies) throw new Error("请粘贴 Cookie");
        return apiPost("/api/login/cookie", { ...options, cookies });
      }
      if (accountId) return apiPost("/api/login", { ...options, useSaved: true, accountId });
      return apiPost("/api/login", {
        ...options,
        studentNumber: auth.studentNumber.trim(),
        password: auth.password,
        saveCredentials: auth.saveCredentials,
      });
    });
  }
  function useAccount(accountId: string) {
    const account = state.bootstrap?.accounts.find((a) => a.id === accountId);
    if (!account?.loggedIn) return login("password", accountId);
    return changeAccount(() => apiPost("/api/accounts/switch", { accountId }));
  }
  async function forget(accountId: string) {
    const result = await apiPost<AccountList>("/api/accounts/forget", { accountId });
    if (state.bootstrap?.sessionId === result.sessionId && state.bootstrap)
      state.bootstrap.accounts = result.accounts;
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
    showLogin,
    useAccount,
    forget,
    logout: () => changeAccount(() => apiPost("/api/logout", {})),
    updateSslVerifySetting,
    loadBootstrap,
    doLogin: () => login("password"),
    doLoginWithCookie: () => login("cookie"),
    testLoginAddresses,
    closeSpeedModal,
    setLoginBaseUrl,
  };
}
