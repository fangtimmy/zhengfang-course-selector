import { Check, ChevronDown, LogOut, Trash2, UserPlus, Users } from "lucide-react";
import { useSnapshot } from "valtio";
import { useAppContext } from "../../app/app-context";
import { state } from "../../app/state";
import type { AccountList } from "../../app/types";
import { Button } from "../../components/ui/button";
import { Menu, MenuTrigger, MenuPopup, MenuItem, MenuSeparator } from "../../components/ui/menu";

type Account = AccountList["accounts"][number];
function name(account: Account) {
  return account.studentNumber || "Cookie 账号 " + account.id.slice(0, 4);
}

function AccountLabel({ account }: { account: Account }) {
  return (
    <span className="grid min-w-0 gap-0.5 text-left">
      <span className="truncate font-medium">{name(account)}</span>
      <span className="truncate text-xs text-muted-foreground" title={account.baseUrl ?? undefined}>
        {account.baseUrl?.replace(/^https?:\/\//, "") || "使用所选教务地址"}
      </span>
    </span>
  );
}

export function AccountMenu() {
  const app = useAppContext();
  const { bootstrap, auth, enrolling } = useSnapshot(state);
  const online = bootstrap?.accounts.filter((a) => a.loggedIn) ?? [];
  const current = online.find((a) => a.id === bootstrap?.activeAccountId);
  return (
    <Menu>
      <MenuTrigger
        disabled={auth.pending || enrolling}
        render={
          <Button
            id="account-action"
            variant="outline"
            size="sm"
            className="max-w-[220px] min-h-[26px] text-[13px]"
          />
        }
      >
        <span className="truncate">{current ? name(current) : "未登录账号"}</span>
        <ChevronDown />
      </MenuTrigger>
      <MenuPopup align="end" className="min-w-52 max-w-80">
        {online.map((account) => (
          <MenuItem
            key={account.id}
            disabled={account.id === current?.id}
            onClick={() => app.auth.useAccount(account.id)}
          >
            <AccountLabel account={account} />
            {account.id === current?.id ? (
              <Check className="ml-auto" />
            ) : (
              <span className="ml-auto text-xs text-muted-foreground">切换</span>
            )}
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuItem onClick={() => app.auth.showLogin("password")}>
          <UserPlus />
          添加账号
        </MenuItem>
        <MenuItem onClick={() => app.auth.showLogin()}>
          <Users />
          管理账号
        </MenuItem>
        <MenuSeparator />
        <MenuItem onClick={() => app.auth.logout()}>
          <LogOut />
          退出当前账号
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

export function AccountRows() {
  const app = useAppContext();
  const { bootstrap, auth } = useSnapshot(state);
  return (
    <ul className="max-h-[38vh] overflow-y-auto divide-y rounded-lg border bg-background">
      {bootstrap?.accounts.map((account) => {
        const current = account.id === bootstrap.activeAccountId;
        return (
          <li key={account.id} className="flex items-center gap-2 p-2.5">
            <AccountLabel account={account} />
            <span className="ml-auto flex shrink-0 items-center gap-1.5">
              {current ? (
                <span className="px-2 text-xs text-muted-foreground">当前账号</span>
              ) : (
                <Button
                  size="sm"
                  variant={account.loggedIn ? "outline" : "default"}
                  disabled={auth.pending}
                  onClick={() => app.auth.useAccount(account.id)}
                >
                  {account.loggedIn ? "切换" : "登录"}
                </Button>
              )}
              {account.saved && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  disabled={auth.pending}
                  title="删除保存的密码"
                  aria-label={"删除 " + name(account) + " 保存的密码"}
                  onClick={() => {
                    if (window.confirm("删除 " + name(account) + " 在本机保存的密码？"))
                      app.auth.forget(account.id).catch(app.showError);
                  }}
                >
                  <Trash2 />
                </Button>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
