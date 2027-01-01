import { expect, it } from "vitest";
import { checkBody, checkResult, loginHintsOf } from "../src/main/firstChat";
import { localLoginPaths, LOGIN_ARGS } from "../src/main/firstChatClaude";
import { agentDiagnosticWire } from "../src/shared/agentDiagnostics";
import { gatewayAddress } from "../src/shared/firstChat";
import { checked, freeName, safeLoginLink } from "../src/renderer/src/modules/start/firstChatModel";
import { zhCN as launchMessages } from "../src/renderer/src/lib/firstAgentMessages";
import { en, zhCN } from "../src/renderer/src/lib/firstChatMessages";

it("requires explicit consent and a valid destination, dropping extraneous wire fields",()=>{
  const input={preset:"custom",apiKey:"dummy",confirmSend:true,baseUrl:"https://gateway.example/v1/"} as const;
  expect(checkBody({...input,more:1,publicGatewayOnly:false} as typeof input)).toEqual({...input,publicGatewayOnly:true,baseUrl:"https://gateway.example/v1"});
  expect(()=>checkBody({...input,confirmSend:false} as unknown as typeof input)).toThrow();
  expect(()=>checkBody({...input,apiKey:"bad key"})).toThrow();
  expect(()=>checkBody({...input,preset:"deepseek"})).toThrow();
  for (const address of ["http://127.0.0.1:9999/v1", "https://localhost", "https://router.local",
    "https://localhost.", "https://a.localhost", "https://host", "https://metadata.google.internal",
    "https://gateway.example:0/v1", "https://127.1", "https://2130706433", "https://0x7f000001",
    "https://10.0.0.1", "https://10.0.0.2", "https://10.0.0.1", "https://169.254.169.254",
    "https://100.64.0.1", "https://198.18.0.1", "https://[::1]", "https://[::ffff:127.0.0.1]",
    "https://[fe80::1]", "https://[fc00::1]", "https://[2001:db8::1]", "https://[3fff::1]"]) {
    expect(gatewayAddress(address),address).toBeNull();
    expect(()=>checkBody({...input,baseUrl:address})).toThrow();
  }
  for (const address of ["https://1.1.1.1/v1", "https://[2606:4700:4700::1111]:9443/v1", "https://gateway.example/v1"])
    expect(gatewayAddress(address)).toBe(address);
  for(const value of ["file:///tmp","http://gateway.example","https://u:p@example.net","https://host/?token","https://host/#token","https://host/\\x"])
    expect(gatewayAddress(value)).toBeNull();
});
it("reduces responses to flags, enums, and numeric balances",()=>{
  const exposed="private-example";
  const result=checkResult({status:"ok",connection:"verified",responses:"unknown",failureKind:null,
    message:exposed,balance:{status:"available",amount:exposed,currency:exposed}});
  expect(checked(result,"custom")).toBe(false);
  expect(JSON.stringify(result)).not.toContain(exposed);
  expect(JSON.stringify(loginHintsOf({codexAuthPresent:exposed,auth:exposed}))).not.toContain(exposed);
  expect(checked(checkResult({...result,responses:"supported",failureKind:exposed}),"deepseek")).toBe(false);
});
it("passes bounded model candidates to first-agent recovery without unrelated details",()=>{
  const wire=agentDiagnosticWire({code:"profile_model_unset",details:{candidateModels:["x","x","y","invalid name",null],secret:"private-example"}});
  expect(wire).toContain('"candidateModels":["x","y"]');
  expect(wire).not.toContain("private-example");
});
it("pins the local login executable, arguments, home and browser origins",()=>{
  const home="C:\\Users\\example", data=home+"\\AppData\\Local";
  expect(localLoginPaths(data,home,home+"\\.cutex\\claude-home")?.exe).toBe(data+"\\cutex\\bin\\cutex.exe");
  expect(localLoginPaths(data,home,"C:\\other")).toBeNull();
  expect(localLoginPaths("\\\\remote\\host",home,home+"\\.cutex\\claude-home")).toBeNull();
  expect(LOGIN_ARGS).toEqual(["human","claude","account","login","default"]);
  for(const url of ["file:///tmp","https://auth.openai.com.example","https://auth.openai.com@evil.example","http://auth.openai.com"])
    expect(safeLoginLink(url)).toBeNull();
});
it("keeps automatic profile names and login labels distinct from recovery actions",()=>{
  expect(freeName("DeepSeek",["deepseek","DEEPSEEK-2"])).toBe("DeepSeek-3");
  expect(Object.keys(zhCN).filter(key=>key in launchMessages)).toEqual([]);
  expect(Object.keys(zhCN).sort()).toEqual(Object.keys(en).sort());
});
