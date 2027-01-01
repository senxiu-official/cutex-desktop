// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initializeDesktopInstall, receiptFrom, DESKTOP_RECEIPT } from "../src/renderer/src/modules/desktopInstall";
import { FirstChat } from "../src/renderer/src/modules/start/FirstChat";
import { I18nProvider, translate } from "../src/renderer/src/i18n";
import { useFirstChatActive } from "../src/renderer/src/lib/firstChatActive";

const fx = vi.hoisted(() => ({
  daemon: {kind:"connected"}, hosts:{ active:"local", hosts:[{id:"local",conn:{ epoch:"a" }}] },
  features:new Set<string>(), featuresKnown:true, owner:true, openSettings:vi.fn(), openExternal:vi.fn(), reconnectHost:vi.fn(),
  listProfiles:vi.fn(), profilePresets:vi.fn(), profileLoginHints:vi.fn(), checkProfileKey:vi.fn(),
  profileAccount:vi.fn(), profileLogin:vi.fn(), profileLoginStatus:vi.fn(), profileLoginCancel:vi.fn(),
  getProfile:vi.fn(), createProfile:vi.fn(), claudeAccounts:vi.fn(), createClaudeAccount:vi.fn(), startDefaultClaudeLogin:vi.fn(), cancelDefaultClaudeLogin:vi.fn(), checkClaudeAccount:vi.fn(),
}));
vi.mock("../src/renderer/src/store", () => ({
  useApp:Object.assign((select: (s:typeof fx)=>unknown)=>select(fx), {getState:()=>fx}), featuresOf:()=>fx.features,
}));
vi.mock("../src/renderer/src/bridge", () => ({api:fx, apiFor:()=>fx, bridge:{modulePacks:{installMissing:vi.fn()}}}));
vi.mock("../src/renderer/src/modules/app", () => ({
  appModules: () => ({ modules: [{id:"goal", titleKey:"modules.title"}] }),
  hostInput: () => ({ id: "local", kind: "local", features: fx.featuresKnown ? fx.features : null }),
}));
vi.mock("../src/renderer/src/modules/react", () => ({ useModuleStatuses: () => new Map() }));
vi.mock("../src/renderer/src/modules/packs", () => ({
  usePackRuntime: () => ({ active: {}, view: {installed:[], broken:[], local:{held:[]}} }), packRuntime: vi.fn(), settlePackView: vi.fn(),
}));
vi.mock("../src/renderer/src/lib/hostAccess", () => ({useHostAccess:()=>({isOwner:fx.owner,scope:"full"})}));
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({rememberProfileList:vi.fn()}));
vi.mock("../src/renderer/src/components/OnboardingClaudeRuntime", () => ({OnboardingClaudeRuntime:()=><p>runtime</p>}));
vi.mock("../src/renderer/src/modules/start/FirstChatLaunch", () => ({
  FirstChatLaunch:({profile,model}:{profile:{name:string};model:string})=><div id="launch">{profile.name}/{model}</div>,
}));

Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT:true});
const checked = { status:"ok", failureKind:null, connection:"verified", responses:"supported", balance:{status:"available",amount:"9.50",currency:"CNY"} };
const profile = {name:"ChatGPT",id:"id",cliKind:"codex",authPresent:true,authKind:"chatgpt",model:"m"};
let el:HTMLDivElement, root:Root;
const mount = () => act(async () => {
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  root.render(<StrictMode><I18nProvider><FirstChat/></I18nProvider></StrictMode>);
});
const click = (text:string) => act(async()=>{
  const button = [...el.querySelectorAll("button")].find(b=>b.textContent?.includes(text));
  expect(button?.disabled, text).toBe(false);
  button!.click();
});
const type = (text:string, selector='input[type="password"]')=>act(async()=>{
  const input = el.querySelector(selector)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,text);
  input.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"insertFromPaste"}));
});
beforeEach(()=>{
  vi.resetAllMocks();
  el=document.createElement("div");document.body.appendChild(el);root=createRoot(el);
  fx.daemon.kind="connected"; fx.owner=true;
  fx.features=new Set(["profile-login-hints","profile-key-check-v2","profile-create","claude-accounts"]);
  fx.profileLoginHints.mockResolvedValue(null);
  fx.listProfiles.mockResolvedValue({profiles:[]});
  fx.profilePresets.mockResolvedValue(["openai","deepseek","moonshot-cn","qwen","zhipu-api"].map(id=>({id,baseUrl:"https://"+id+".invalid/v1",candidateModels:["first"]})));
  fx.createProfile.mockImplementation(async body=>({id:"id",name:body.name,model:body.model,authPresent:true,authKind:body.kind}));
  fx.checkProfileKey.mockResolvedValue(checked);
  fx.startDefaultClaudeLogin.mockResolvedValue(false);
  fx.cancelDefaultClaudeLogin.mockResolvedValue(undefined);
});
afterEach(()=>{act(()=>root.unmount());localStorage.removeItem("cutex-desktop.locale");el.remove();vi.useRealTimers();});

it("renders the product name while connecting without interpolation arguments", async () => {
  fx.daemon.kind = "connecting";
  await mount();
  expect(el.querySelector('[role="status"]')?.textContent).toBe("正在准备 TethysUNE");
});

it.each([false, true])("offers all three desktop presets only on a fresh device (upgrading %s)", async upgrading => {
  localStorage.clear();
  vi.resetModules();
  try {
    if (upgrading) localStorage.setItem("cutex-desktop.start", JSON.stringify({ launches: 1, replied: true }));
    // Mirror main.tsx. Launch bookkeeping runs after the startup snapshot but before module startup.
    const { hadDesktopSettings } = await import("../src/renderer/src/lib/accountRenamePrime");
    const { noteAppLaunch, getStartState } = await import("../src/renderer/src/lib/startState");
    noteAppLaunch();
    expect(getStartState()).toMatchObject({ launches: upgrading ? 2 : 1, dismissed: upgrading });
    expect(localStorage.getItem("cutex-desktop.start")).not.toBeNull();
    initializeDesktopInstall(localStorage, { modules: [] }, hadDesktopSettings);
    expect(receiptFrom(localStorage.getItem(DESKTOP_RECEIPT))?.state).toBe(upgrading ? "existing" : "new");
    await mount();
    expect(el.querySelectorAll("[data-first-card]")).toHaveLength(4);
    expect([...el.querySelectorAll("[data-desktop-preset]")].map(n => n.getAttribute("data-desktop-preset")))
      .toEqual(upgrading ? [] : ["slim", "standard", "custom"]);
  } finally { localStorage.clear(); }
});

it("disables standard with a waiting tip until host capabilities arrive, without blocking slim", async () => {
  localStorage.clear();
  fx.featuresKnown = false;
  try {
    initializeDesktopInstall(localStorage, { modules: [] }, false);
    await mount();
    const apply = () => el.querySelector<HTMLButtonElement>("[data-desktop-apply]")!;
    expect(apply().getAttribute("aria-disabled")).toBe("true");
    expect(apply().dataset.tip).toBe("主机连上后可用");
    expect(apply().textContent).toBe("等待主机能力…");
    expect(el.querySelector('[data-desktop-preset="standard"]')?.textContent).not.toMatch(/预选 \d+ 项/);
    await act(async () => apply().click());
    expect(receiptFrom(localStorage.getItem(DESKTOP_RECEIPT))?.state).toBe("new");
    await click("精简");
    expect(apply().hasAttribute("aria-disabled")).toBe(false);
    await click("标准");
    fx.featuresKnown = true;
    await mount();
    expect(apply().hasAttribute("aria-disabled")).toBe(false);
    expect(apply().textContent).toBe("应用选择");
    expect(el.querySelector('[data-desktop-preset="standard"]')?.textContent).toMatch(/预选 \d+ 项/);
  } finally { fx.featuresKnown = true; localStorage.clear(); }
});

it("uses four ordered entry points and never probes actual credentials on mount",async()=>{
  fx.profileLoginHints.mockResolvedValue({codexAuthPresent:true});
  await mount();
  expect([...el.querySelectorAll("[data-first-card]")].map(n=>n.getAttribute("data-first-card"))).toEqual(["chatgpt","claude","api","domestic"]);
  expect(el.textContent).toContain("检测到 ChatGPT 登录记录");
  await click("继续");
  expect(fx.profileAccount).not.toHaveBeenCalled();
  expect(fx.checkClaudeAccount).not.toHaveBeenCalled();
  expect(fx.createProfile).not.toHaveBeenCalled();
  expect(el.querySelector("#launch")).toBeNull();
});
it("offers saved defaults ahead of hints and keeps the chooser mounted through launch",async()=>{
  fx.listProfiles.mockResolvedValue({profiles:[{...profile,name:"Other"},profile],defaultProfile:"ChatGPT"});
  await mount();await click("继续");
  expect(el.textContent).toBe("ChatGPT/m");
  expect(useFirstChatActive.getState().host).toBe("local");
});
it.each([["DeepSeek","deepseek"],["Kimi","moonshot-cn"],["智谱","zhipu-api"],["通义","qwen"]])("checks %s inline with explicit paste consent, then saves the exact preset",async(label,id)=>{
  await mount();await click("国产模型");await click(label);
  await act(async()=>el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await type("dummy-example");
  expect(fx.checkProfileKey).toHaveBeenCalledWith({apiKey:"dummy-example",preset:id,confirmSend:true});
  expect(fx.createProfile).not.toHaveBeenCalled();
  expect(el.textContent).toContain("9.50 CNY");
  await click("保存并继续");
  expect(fx.createProfile).toHaveBeenCalledWith(expect.objectContaining({preset:id,model:"first"}));
  expect(el.textContent).toContain("/first");
  expect(localStorage.getItem("apiKey")).toBeNull();
});
it.each([
  [["deepseek","moonshot-cn","zhipu-api","qwen"], "DeepSeek、Kimi、智谱 GLM 或通义千问"],
  // The r360 host: `zhipu` is the Coding Plan, billed differently, and never stands in for zhipu-api.
  [["deepseek","moonshot-cn","zhipu"], "DeepSeek 或 Kimi"],
  [["zhipu"], null],
])("offers only the Chinese providers the host has (%j)",async(ids,hint)=>{
  fx.profilePresets.mockResolvedValue(["openai",...ids].map(id=>({id,aliases:["qwen"],baseUrl:"https://"+id+".invalid/v1",candidateModels:["first"]})));
  await mount();
  const card = el.querySelector('[data-first-card="domestic"]');
  if (!hint) {
    expect(card).toBeNull();
    expect(el.querySelectorAll("[data-first-card]")).toHaveLength(3);
    return;
  }
  expect(card!.lastChild!.textContent).toBe(hint);
  expect(card!.querySelectorAll("[aria-hidden] svg, [aria-hidden] img")).toHaveLength(hint.split(/、| 或/).length);
  await click("国产模型");
  const names = {deepseek:"DeepSeek","moonshot-cn":"Kimi","zhipu-api":"智谱 GLM",qwen:"通义千问"};
  const offered = ids.filter(id=>id!=="zhipu") as (keyof typeof names)[];
  expect([...el.querySelectorAll("[aria-pressed]")].map(b=>b.lastChild!.textContent)).toEqual(offered.map(id=>names[id]));
  for (const id of offered) { await click(names[id]); expect(el.textContent).not.toContain("请更新 TethysUNE Core"); }
});
it("does not send an Anthropic key under consent for a different destination and resumes a partial save",async()=>{
  await mount();await click("API key");
  await act(async()=>el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await type("sk-ant-dummy");
  expect(fx.checkProfileKey).not.toHaveBeenCalled();
  fx.checkProfileKey.mockResolvedValue({...checked,responses:"not_applicable"});
  await click("验证密钥");
  expect(fx.checkProfileKey).toHaveBeenCalledWith(expect.objectContaining({preset:"anthropic"}));
  fx.claudeAccounts.mockResolvedValue({accounts:[{label:"Anthropic"}]});
  fx.createClaudeAccount.mockResolvedValue({ok:true,account:{id:"ca-test"}});
  fx.createProfile.mockRejectedValueOnce(Error("sk-ant-dummy"));
  await click("保存并继续");
  expect(el.innerHTML).not.toContain("sk-ant-dummy");
  await click("完成账号设置");
  expect(fx.createClaudeAccount).toHaveBeenCalledTimes(1);
  expect(fx.createClaudeAccount).toHaveBeenCalledWith(expect.objectContaining({label:"Anthropic-2"}));
  expect(fx.createProfile).toHaveBeenLastCalledWith({name:"Anthropic",kind:"claude",claudeAccount:"ca-test"});
});
it("validates explicit gateways only at the entered address, clears old secrets and requires a model",async()=>{
  await mount();await click("API key"); await type("dummy");
  await type("https://user@invalid.example/v1","input");
  expect(el.textContent).toContain("HTTPS");
  await type("https://gateway.example/v1/","input");
  expect(el.querySelector<HTMLInputElement>('input[type=password]')!.value).toBe("");
  await type("sk-ant-dummy");await click("验证密钥");
  expect(fx.checkProfileKey).toHaveBeenCalledWith({preset:"custom",baseUrl:"https://gateway.example/v1",apiKey:"sk-ant-dummy",confirmSend:true});
  await type("custom-model","label:last-of-type input");
  await click("保存并继续");
  expect(fx.createProfile).toHaveBeenCalledWith({kind:"apiKey",name:"API",baseUrl:"https://gateway.example/v1",apiKey:"sk-ant-dummy",model:"custom-model"});
});
it("keeps key failures in the card and ignores stale results after reconnect",async()=>{
  await mount();await click("API key");await type("dummy");
  fx.checkProfileKey.mockResolvedValueOnce({...checked,status:"failed",failureKind:"insufficient_balance"});
  await click("验证密钥");
  expect(el.textContent).toContain("余额不足");
  expect(el.textContent).not.toContain("保存并继续");
  let finish!:(r:unknown)=>void;
  fx.checkProfileKey.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  await click("验证密钥");
  fx.hosts.hosts[0]!.conn.epoch+="b";await mount();
  await act(async()=>finish(checked));
  expect(el.textContent).toContain("想用什么");
  expect(fx.createProfile).not.toHaveBeenCalled();
});
it("only proceeds on an explicit unverified save when the check endpoint is unavailable",async()=>{
  fx.features.delete("profile-key-check-v2");fx.features.delete("profile-login-hints");
  fx.profilePresets.mockResolvedValue(null);
  await mount();await click("API key");await type("dummy");await click("不验证，直接保存");
  expect(fx.profileLoginHints).not.toHaveBeenCalled();
  expect(fx.checkProfileKey).not.toHaveBeenCalled();
  expect(fx.createProfile).toHaveBeenCalledOnce();
});
it("resumes a pending browser login and waits for a signed-in profile",async()=>{
  vi.useFakeTimers();
  const pending={type:"chatgpt",loginId:"l",status:"pending",authUrl:"https://auth.openai.com/oauth/authorize"};
  fx.listProfiles.mockResolvedValue({profiles:[{...profile,authPresent:false,authKind:"none",providerFamily:"openai-chatgpt"}]});
  fx.profileAccount.mockResolvedValue({account:{loggedIn:false},activeLogin:pending});
  fx.profileLoginStatus.mockResolvedValue({...pending,status:"succeeded"});fx.getProfile.mockResolvedValue(profile);
  await mount();await click("ChatGPT 账号");await click("登录 ChatGPT");
  expect(fx.createProfile).not.toHaveBeenCalled();expect(fx.profileLogin).not.toHaveBeenCalled();
  expect(fx.openExternal).toHaveBeenCalledOnce();
  await act(async()=>{await vi.advanceTimersByTimeAsync(1200);});
  expect(el.textContent).toBe("ChatGPT/m");
});
it("keeps Claude fallback local to the card and only starts after default status confirms login",async()=>{
  await mount();await click("Claude 账号");await click("登录 Claude");
  expect(fx.startDefaultClaudeLogin).toHaveBeenCalledWith();
  expect(el.textContent).toContain("cutex human claude account login default");
  expect(fx.checkClaudeAccount).not.toHaveBeenCalled();
  fx.checkClaudeAccount.mockResolvedValue({ok:true,account:{id:"default",isDefault:true,kind:"subscription",status:{loggedIn:true}}});
  await click("检查登录状态");
  expect(fx.createProfile).toHaveBeenCalledWith({kind:"claude",name:"Claude",claudeAccount:"default"});
});
it("does not load owner hints when access is restricted or offline",async()=>{
  fx.owner=false;await mount();expect(el.textContent).toContain("管理权限");
  fx.daemon.kind="unreachable";await mount();expect(el.textContent).toContain("无法连接");
  expect(fx.profileLoginHints).not.toHaveBeenCalled();
});

it("cancels pending Claude login, ignores late success and allows retry",async()=>{
  let finish!: (value: boolean) => void;
  const pending=new Promise<boolean>(resolve => { finish=resolve; });
  fx.startDefaultClaudeLogin.mockReturnValueOnce(pending).mockResolvedValueOnce(true);
  fx.checkClaudeAccount.mockResolvedValue({ok:true,account:{id:"default",isDefault:true,kind:"subscription",status:{loggedIn:true}}});
  await mount();await click("Claude 账号");await click("登录 Claude");await click("取消登录");
  expect(fx.cancelDefaultClaudeLogin).toHaveBeenCalledOnce();
  await act(async()=>finish(true));
  expect(fx.checkClaudeAccount).not.toHaveBeenCalled();
  expect(fx.createProfile).not.toHaveBeenCalled();
  await click("登录 Claude");
  expect(fx.checkClaudeAccount).toHaveBeenCalledWith("default");
  expect(fx.createProfile).toHaveBeenCalledOnce();
  expect(fx.cancelDefaultClaudeLogin).toHaveBeenCalledOnce();
});
it("offers interactive sign-in before launch and cancels the browser attempt on switching",async()=>{
  fx.startDefaultClaudeLogin.mockReturnValue(new Promise(()=>{}));
  await mount();await click("Claude 账号");await click("需要验证码");
  expect(fx.startDefaultClaudeLogin).not.toHaveBeenCalled();
  expect(el.querySelector("code")?.textContent).toBe("cutex human claude account login default");
  await click("登录 Claude");
  expect(el.querySelector("code")).toBeNull();
  await click("需要验证码");
  expect(fx.cancelDefaultClaudeLogin).toHaveBeenCalledOnce();
  expect(el.textContent).toContain("只在终端");
  expect(el.querySelector("input")).toBeNull();
  expect(fx.createProfile).not.toHaveBeenCalled();
});
it("explains competing Core roots, keeps terminal sign-in and clears the warning on retry",async()=>{
  fx.startDefaultClaudeLogin.mockResolvedValueOnce("backendRootConflict").mockResolvedValueOnce(false);
  await mount();await click("Claude 账号");await click("登录 Claude");
  expect(el.querySelector('[role="alert"]')?.textContent).toContain("一键登录");
  expect(el.querySelector("code")?.textContent).toBe("cutex human claude account login default");
  expect(fx.checkClaudeAccount).not.toHaveBeenCalled();
  expect(fx.createProfile).not.toHaveBeenCalled();
  expect(fx.openExternal).not.toHaveBeenCalled();
  await click("登录 Claude");
  expect(el.querySelector('[role="alert"]')).toBeNull();
  expect(el.querySelector("code")).not.toBeNull();
});
it("offers a fresh terminal sign-in after the main process timeout",async()=>{
  fx.startDefaultClaudeLogin.mockResolvedValue("timeout");
  await mount();await click("Claude 账号");await click("登录 Claude");
  expect(el.querySelector('[role="alert"]')?.textContent).toContain("超时");
  expect(el.querySelector("code")?.textContent).toBe("cutex human claude account login default");
  expect(fx.checkClaudeAccount).not.toHaveBeenCalled();
});
it("cancels an active Claude login on leaving the card",async()=>{
  fx.startDefaultClaudeLogin.mockReturnValue(new Promise(()=>{}));
  await mount();await click("Claude 账号");await click("登录 Claude");await click("换一种方式");
  expect(fx.cancelDefaultClaudeLogin).toHaveBeenCalledOnce();
});

it("never binds an unrelated signed-in Claude account when checking the terminal result",async()=>{
  fx.checkClaudeAccount.mockResolvedValue({ok:true,account:{id:"ca-other",isDefault:false,kind:"subscription",status:{loggedIn:true}}});
  await mount();await click("Claude 账号");await click("需要验证码");await click("检查登录状态");
  expect(fx.checkClaudeAccount).toHaveBeenCalledWith("default");
  expect(fx.createProfile).not.toHaveBeenCalled();
  expect(el.querySelector('[role="alert"]')).toBeTruthy();
});
it("shows only the fixed default command on rejected browser login",async()=>{
  fx.startDefaultClaudeLogin.mockRejectedValue(new Error("private-fixture-never-display"));
  await mount();await click("Claude 账号");await click("登录 Claude");
  expect(el.textContent).not.toContain("private-fixture-never-display");
  expect(el.querySelector("code")?.textContent).toBe("cutex human claude account login default");
  expect(el.querySelector("input")).toBeNull();
});

it.each(["gatewayRestricted", "gatewayUpgradeRequired"] as const)("offers settings without the draft when the gateway check reports %s",async refusal=>{
  await mount();await click("API key");
  await type("https://169.254.169.254/v1","input");
  await type("dummy");
  expect(el.textContent).toContain(translate("firstChat.badURL"));
  expect(fx.checkProfileKey).not.toHaveBeenCalled();
  await type("https://gateway.example/v1","input");await type("dummy");
  fx.checkProfileKey.mockResolvedValueOnce({...checked,status:"unknown",[refusal]:true});
  await click("验证密钥");
  expect(el.textContent).toContain(translate(refusal === "gatewayRestricted" ? "firstChat.gatewayRestricted" : "firstChat.gatewayUpgrade"));
  await click(translate("firstChat.gatewaySettings"));
  expect(fx.openSettings).toHaveBeenCalledWith("profiles",{create:true,createKind:"custom"});
  expect(el.querySelector<HTMLInputElement>('input[type=password]')!.value).toBe("");
  expect(fx.createProfile).not.toHaveBeenCalled();
});

it("does not skip the public gateway check on a host without the key-check route",async()=>{
  fx.features.delete("profile-key-check-v2");
  await mount();await click("API key");
  await type("https://gateway.example/v1","input");await type("dummy");
  expect(el.textContent).toContain("这台设备的 TethysUNE Core 版本太旧，无法安全验证自定义网关。");
  await click(translate("firstChat.gatewaySettings"));
  expect(fx.checkProfileKey).not.toHaveBeenCalled();
  expect(fx.createProfile).not.toHaveBeenCalled();
});
