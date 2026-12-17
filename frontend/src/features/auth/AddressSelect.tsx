import { Gauge } from "lucide-react";
import { useSnapshot } from "valtio";
import { useAppContext } from "../../app/app-context";
import { state } from "../../app/state";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectPopup,
  SelectItem,
  SelectGroup,
  SelectGroupLabel,
  SelectSeparator,
} from "../../components/ui/select";

const displayUrl = (url: string) => url.replace(/^https?:\/\//, "");
export function AddressSelect({ workspace = false }: { workspace?: boolean }) {
  const app = useAppContext();
  const { bootstrap, auth } = useSnapshot(state);
  const id = workspace ? "workspace-base-url" : "base-url";
  const value = workspace ? bootstrap?.baseUrl : auth.baseUrl;
  function change(next: string | null) {
    if (!next) return;
    if (next === "__test__") return void app.auth.testLoginAddresses().catch(app.showError);
    if (workspace && next !== bootstrap?.baseUrl) app.auth.showLogin("password");
    state.auth.baseUrl = next;
  }
  return (
    <Select value={value ?? ""} onValueChange={change} disabled={auth.pending}>
      <SelectTrigger
        id={id}
        aria-label="教务地址"
        className={workspace ? "max-w-[220px] min-h-[26px] text-[13px]" : "flex-1"}
      >
        <SelectValue placeholder="选择教务地址">
          {value === "__custom__" ? "自定义地址" : displayUrl(value || "")}
        </SelectValue>
      </SelectTrigger>
      <SelectPopup>
        <SelectGroup>
          <SelectGroupLabel>教务地址</SelectGroupLabel>
          {bootstrap?.addressChoices.map((item) => (
            <SelectItem key={item.url} value={item.url}>
              {displayUrl(item.url)} ({item.description}
              {item.latencyMs != null ? `, ${item.latencyMs}ms` : ""})
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectGroupLabel>操作</SelectGroupLabel>
          <SelectItem value="__test__">
            <Gauge className="size-4" />
            测速
          </SelectItem>
          <SelectItem value="__custom__">{auth.customBaseUrl || "自定义地址"}</SelectItem>
        </SelectGroup>
      </SelectPopup>
    </Select>
  );
}
