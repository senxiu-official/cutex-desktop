// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { BrowserCdpExecutor } from "@cutex-desktop/browser-cdp";
import { permitsControlValue } from "../../../packages/browser-cdp/src/evidence";
import { ARM_RECEIPT, CONTROL_PRIVACY, SELECT_OPTIONS, SET_TEMPORAL_VALUE } from "../../../packages/browser-cdp/src/page-functions";

// Run only the executor's fixed functions. Use actual HTML labels, form owners, shadow
// hosts and slot assignment rather than a mock which already knows the privacy result.
const check = (0, eval)(`(${CONTROL_PRIVACY})`);
const arm = (0, eval)(`(${ARM_RECEIPT})`);
function armFill(node: Element, enabled: boolean) {
  return arm.call(node, "fill", "", 0, enabled);
}
const select = (0, eval)(`(${SELECT_OPTIONS})`);
const temporal = (0, eval)(`(${SET_TEMPORAL_VALUE})`);
function field(html: string): HTMLInputElement {
  document.body.innerHTML = html;
  return document.querySelector("input")!;
}
function safe(node: Element, evidence = false): boolean {
  const attributes = Array.from(node.attributes).flatMap(a => [a.name, a.value]);
  return permitsControlValue({ nodeName: node.nodeName, attributes }, evidence) && check.call(node, evidence).safe;
}
afterEach(() => document.body.replaceChildren());

describe("browser field privacy in the isolated world", () => {
  it.each([
    '<div class="acc-panel"><input></div>',
    '<main class="succ-cc-layout"><input name="city"></main>',
    '<section id="identity-settings"><input name="display_name" autocomplete="name"></section>',
    '<form title="Sign in with your password manager"><input name="username"></form>',
    '<div aria-labelledby="missing"><input name="city"></div>',
    '<div class="foo_otp x-cvc-"><input></div>',
    '<div aria-label="Identity and Access Management"><label>用户姓名<input autocomplete="name"></label></div>',
    '<input class="acc-panel" id="account" title="Display name" autocomplete="given-name">',
    '<div class="ant-input-password" title="Password"><span><input type="text"></span></div>',
    '<password-field><input></password-field>',
    '<div id="otp_code" name="password" placeholder="CVV"><input></div>',
    '<div class="otp-input otp-group passport payment-field" title="Identity number"><input></div>',
    '<div data-testid="cardNumber"><input></div>',
    '<form id="login"><input name="email"></form>',
    '<form id="signin_form"><input name="username"></form>',
    '<div aria-labelledby="password-hint"><input></div>',
    '<span id="otp">Display name</span><div aria-labelledby="otp"><input></div>',
    '<input name="nonidentity" title="cc-layout" placeholder="acc-panel">',
    '<form><input name="display_name"><input type="password"></form>',
  ])("retains the ordinary value in both modes for %s", html => {
    const node = field(html);
    for (const enabled of [false, true]) {
      node.value = "Alice";
      expect(safe(node, enabled)).toBe(true);
      const receipt = armFill(node, enabled);
      try {
        node.value = "Bea";
        expect(receipt.read()).toMatchObject({ sensitive: false, before: enabled ? "Alice" : undefined, value: "Bea" });
      } finally { receipt.cleanup(); }
    }
  });

  it.each([
    '<input type="password">',
    '<div type="password"><input type="text"></div>',
    '<div class="ant-input-password" aria-label="Password"><span><input type="text"></span></div>',
    '<password-field data-sensitive><input></password-field>',
    '<section data-sensitive><input></section>',
    '<label>支付密码<input></label>',
    '<div aria-label="OTP"><input></div>',
    '<div autocomplete="one-time-code"><input></div>',
    '<div autocomplete="billing cc-number"><input></div>',
    '<input name="cc-number">',
    '<input id="cc-csc">',
    '<input name="identity number">',
    '<input id="cardNumber">',
    '<input autocomplete="section-billing cc-future-field">',
    '<input autocomplete="one-time-code">',
    '<input autocomplete="username webauthn">',
    '<form><input name="username"><input type="password"></form>',
    '<input form="f"><form id="f"><input autocomplete="current-password"></form>',
    '<form id="f"><input name="email"><input name="elements"></form><input type="password" form="f">',
    '<label for="id">CVV</label><input id="id">',
    '<span id="h">Verification code</span><section aria-labelledby="h"><input></section>',
  ])("keeps protected values private in both modes for %s", html => {
    const node = field(html);
    for (const enabled of [false, true]) {
      expect(safe(node, enabled)).toBe(false);
      expect(check.call(node, enabled).safe).toBe(false);
      const receipt = armFill(node, enabled);
      try { expect(receipt.read()).toMatchObject({ sensitive: true, before: undefined }); }
      finally { receipt.cleanup(); }
    }
  });

  it.each([
    '<input aria-labelledby="missing">',
    '<input class="otp-input">',
    '<input title="Password">',
    '<input data-testid="cardNumber">',
    '<input name="signin_field">',
  ])("uses additional field hints only for negotiated evidence on %s", html => {
    const node = field(html);
    expect(safe(node, false)).toBe(true);
    expect(safe(node, true)).toBe(false);
    for (const enabled of [false, true]) {
      const receipt = armFill(node, enabled);
      try { expect(receipt.read().sensitive).toBe(enabled); }
      finally { receipt.cleanup(); }
    }
  });

  it.each([true, false])("keeps IAM region prose and public values in snapshot and find (2B=%s)", async actionEvidence => {
    const input = field(`<section role="region" id="identity-settings" class="acc-panel" aria-label="Identity and Access Management">
      <p>Users, roles and policies for your account</p><input aria-label="Display name" value="Alice">
    </section>`);
    const region = input.parentElement!, prose = region.querySelector("p")!.textContent!;
    // jsdom supplies the actual DOM. Stand in only for Chromium's AX and CDP transport.
    const executor = new BrowserCdpExecutor({
      onEvent: () => () => {}, onDetach: () => () => {},
      async send(method, params = {}) {
        if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "main", url: "about:blank" } } };
        if (method === "Accessibility.getFullAXTree") return { nodes: [
          { nodeId: "1", childIds: ["2", "3"], backendDOMNodeId: 1, role: { value: "region" }, name: { value: region.getAttribute("aria-label") } },
          { nodeId: "2", parentId: "1", backendDOMNodeId: 2, role: { value: "StaticText" }, name: { value: prose } },
          { nodeId: "3", parentId: "1", backendDOMNodeId: 3, role: { value: "textbox" }, name: { value: "Display name" }, value: { value: input.value } },
        ] };
        if (method === "DOM.describeNode") return { node: { nodeName: "INPUT", attributes: Array.from(input.attributes).flatMap(a => [a.name, a.value]) } };
        if (method === "Page.createIsolatedWorld") return { executionContextId: 3 };
        if (method === "DOM.resolveNode") return { object: { objectId: "input" } };
        if (method === "Runtime.callFunctionOn" && params.functionDeclaration === CONTROL_PRIVACY) {
          const args = params.arguments as { value: boolean }[];
          return { result: { value: check.call(input, args[0]?.value) } };
        }
        return {};
      },
    }, { nextPageGeneration: () => 1, authorize() {}, ensureVisible() {}, allowUrl: () => true });
    try {
      const snapshot = await executor.read({ actionEvidence });
      expect(snapshot.nodes.map(n => n.name)).toEqual(["Identity and Access Management", prose, "Display name"]);
      expect(snapshot.nodes[2]?.value).toBe("Alice");
      expect((await executor.find({ text: "policies" }, { actionEvidence })).nodes[0]?.name).toBe(prose);
      region.setAttribute("data-sensitive", "");
      const redacted = await executor.read({ actionEvidence });
      expect(redacted.nodes[1]?.name).toBe(prose);
      expect(redacted.nodes[2]?.value).toBeUndefined();
    } finally { executor.dispose(); }
  });

  it.each(["light DOM", "slot", "host"] as const)("checks the %s with an assigned slot", where => {
    const node = field("<x-field><div><input></div></x-field>");
    const host = document.querySelector("x-field")!;
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = "<section><slot></slot></section>";
    expect(safe(node)).toBe(true);
    const wrapper = where === "host" ? host : where === "slot" ? root.querySelector("section")! : node.parentElement!;
    wrapper.className = "password-input";
    expect(safe(node, true)).toBe(true);
    wrapper.setAttribute("aria-label", "Password");
    expect(safe(node)).toBe(false);
  });

  it("reads only semantic attributes from an ancestor, including on the legacy path", () => {
    const node = field('<div id="login" class="otp" title="Password" data-testid="cardNumber"><input></div>');
    const parent = node.parentElement!;
    const attrs = new Set<string>();
    parent.getAttribute = key => {
      attrs.add(key);
      return Element.prototype.getAttribute.call(parent, key);
    };
    expect(check.call(node, false)).toEqual({ safe: true });
    expect(check.call(node, true)).toMatchObject({ safe: true, disabled: false, editable: true });
    expect([...attrs].sort()).toEqual(["aria-label", "aria-labelledby", "autocomplete", "data-sensitive", "type"]);
  });

  it("preserves protection across a password reveal and rechecks after reclassification", () => {
    const node = field('<div><input type="password"></div>');
    const first = armFill(node, true);
    node.type = "text";
    try { expect(first.read()).toMatchObject({ sensitive: true, before: undefined }); }
    finally { first.cleanup(); }
    const second = armFill(node, true);
    node.parentElement!.setAttribute("data-sensitive", "");
    try { expect(second.read()).toMatchObject({ sensitive: true, before: undefined }); }
    finally { second.cleanup(); }
  });

  it.each([
    '<div contenteditable data-sensitive><a href="#local">Private</a></div>',
    '<section contenteditable="false"><div contenteditable aria-label="Password">Private</div></section>',
    '<span data-sensitive>Private</span>',
    '<textarea autocomplete="one-time-code">Private</textarea>',
    '<input type="password">',
    '<input autocomplete="cc-number">',
  ])("excludes an editor aggregate containing %s from both kinds of readback", child => {
    for (const enabled of [false, true]) {
      document.body.innerHTML = '<div contenteditable><p>Public</p>' + child + '</div>';
      const editor = document.body.firstElementChild!;
      expect(check.call(editor, enabled)).toMatchObject({ safe: true, separate: true });
      const receipt = armFill(editor, enabled);
      try {
        editor.innerHTML = "<p>Public</p>";
        expect(check.call(editor, enabled)).not.toHaveProperty("separate");
        expect(receipt.read()).toMatchObject({ sensitive: true, before: undefined });
      } finally { receipt.cleanup(); }
    }
  });
  it("checks the real DOM parent of text when Chromium omits the private inline wrapper", () => {
    document.body.innerHTML = '<div contenteditable><span data-sensitive>Private</span><span>Public</span></div>';
    const [privateSpan, publicSpan] = document.querySelectorAll("span");
    expect(check.call(privateSpan!.firstChild, false, true)).toEqual({ safe: false });
    expect(check.call(publicSpan!.firstChild, true, true)).toEqual({ safe: true });
  });

  it.each([false, true])("uses the same decision for select and temporal readback (protected=%s)", hidden => {
    document.body.innerHTML = `<div class="acc-panel" ${hidden ? 'autocomplete="cc-exp"' : ""}>
      <select><option>a</option><option>b</option></select><input type="month" value="2026-12"></div>`;
    for (const enabled of [false, true]) {
      expect(select.call(document.querySelector("select"), "value", ["b"], true, enabled).sensitive).toBe(hidden);
      expect(temporal.call(document.querySelector("input"), "month", "2027-01", true, enabled).sensitive).toBe(hidden);
    }
  });

  it.each([false, true])("gates extra hints for select and temporal readback (2B=%s)", enabled => {
    document.body.innerHTML = '<select data-testid="otp"><option>a</option><option>b</option></select>' +
      '<input data-testid="otp" type="month" value="2026-12">';
    expect(select.call(document.querySelector("select"), "value", ["b"], true, enabled).sensitive).toBe(enabled);
    expect(temporal.call(document.querySelector("input"), "month", "2027-01", true, enabled).sensitive).toBe(enabled);
  });

  it("fails closed when the ancestry budget runs out", () => {
    expect(safe(field("<div>".repeat(129) + "<input>" + "</div>".repeat(129)))).toBe(false);
  });
  it("does not assume the form is safe when the field inspection budget runs out", () => {
    expect(safe(field("<form>" + "<input>".repeat(1025) + "</form>"))).toBe(false);
  });
});
