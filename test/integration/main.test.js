const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { ipcRenderer } = require("electron");

const packageRoot = path.join(__dirname, "..", "..");

function overlayDecorations(editor) {
  return editor
    .getOverlayDecorations()
    .filter((decoration) => decoration.getProperties().class === "color-picker-overlay");
}

function pickerElement(editor) {
  return overlayDecorations(editor)[0]?.getProperties().item || null;
}

describe("color-picker", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let editor;
  let editorElement;
  let mainModule;

  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    editor = await lumine.workspace.open();
    editorElement = lumine.views.getView(editor);
    editorElement.focus();
    const pack = await lumine.packages.activatePackage(packageRoot);
    mainModule = pack.mainModule;
  });

  afterEach(async () => {
    lumine.config.unset("color-picker.preferredFormat");
    lumine.config.unset("color-picker.uppercaseHex");
    lumine.config.unset("color-picker.abbreviateValues");
    lumine.config.unset("color-picker.alwaysIncludeAlpha");
    await lumine.packages.deactivatePackage("color-picker");
    for (const openEditor of lumine.workspace.getTextEditors()) openEditor.destroy();
  });

  function dispatch(target = editorElement) {
    return lumine.commands.dispatch(target, "color-picker:toggle-focus");
  }

  async function openAt(text, position) {
    editor.setText(text);
    editor.setCursorBufferPosition(position);
    await dispatch();
    return pickerElement(editor);
  }

  it("opens an accessible boundary overlay without changing the buffer", async () => {
    const picker = await openAt("color: rgba(10, 20, 30, .5);", [0, 20]);
    assert.notEqual(picker, null);
    assert.equal(picker.getAttribute("role"), "dialog");
    assert.equal(picker.hasAttribute("data-context-menu-boundary"), true);
    assert.equal(mainModule.activeSession.picker.formatSelect.value, "rgb");
    assert.equal(
      picker.querySelector(".color-picker-text").getModel().getText(),
      "rgba(10, 20, 30, 0.5)",
    );
    assert.equal(editor.getText(), "color: rgba(10, 20, 30, .5);");
  });

  it("uses the detected format instead of the insertion preference", async () => {
    lumine.config.set("color-picker.preferredFormat", "vec");
    const picker = await openAt("color: hsl(120, 100%, 50%);", [0, 18]);
    assert.equal(mainModule.activeSession.picker.formatSelect.value, "hsl");
    assert.equal(
      picker.querySelector(".color-picker-text").getModel().getText(),
      "hsl(120, 100%, 50%)",
    );
  });

  it("keeps the changing opaque gradient endpoint local to the alpha slider", async () => {
    const picker = await openAt("rgba(255, 0, 0, .5)", [0, 8]);
    editorElement.getComponent().updateSync();
    const hue = picker.querySelector(".color-picker-hue input");
    const alpha = picker.querySelector(".color-picker-alpha input");
    const text = picker.querySelector(".color-picker-text");
    const endpoint = (node) => getComputedStyle(node).getPropertyValue("--color-picker-current");
    assert.equal(endpoint(alpha), "rgba(255, 0, 0, 1)");
    hue.value = "120";
    hue.dispatchEvent(new Event("input", { bubbles: true }));
    assert.equal(endpoint(alpha), "rgba(0, 255, 0, 1)");
    assert.equal(endpoint(text), "");
    assert.equal(text.getModel().getText(), "rgba(0, 255, 0, 0.5)");
  });

  it("retains an achromatic HSL hue when saturation is increased", async () => {
    const picker = await openAt("hsl(120, 0%, 50%)", [0, 8]);
    assert.equal(picker.querySelector(".color-picker-hue input").value, "120");
    assert.equal(
      picker.querySelector(".color-picker-text").getModel().getText(),
      "hsl(120, 0%, 50%)",
    );
    picker
      .querySelector(".color-picker-saturation-value")
      .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    assert.ok(mainModule.activeSession.picker.color.g > mainModule.activeSession.picker.color.r);
    assert.equal(picker.querySelector(".color-picker-hue input").value, "120");
  });

  it("retains an HSV hue and saturation while value is zero", async () => {
    const picker = await openAt("hsv(240, 100%, 0%)", [0, 8]);
    assert.equal(picker.querySelector(".color-picker-hue input").value, "240");
    assert.equal(
      picker.querySelector(".color-picker-text").getModel().getText(),
      "hsv(240, 100%, 0%)",
    );
    picker
      .querySelector(".color-picker-saturation-value")
      .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    assert.ok(mainModule.activeSession.picker.color.b > mainModule.activeSession.picker.color.r);
    assert.equal(picker.querySelector(".color-picker-hue input").value, "240");
  });

  it("invoking toggle-focus again cancels without applying", async () => {
    const original = "color: #123456;";
    const picker = await openAt(original, [0, 10]);
    const input = picker.querySelector(".color-picker-text");
    input.getModel().setText("#abcdef");
    await dispatch();
    assert.equal(overlayDecorations(editor).length, 0);
    assert.equal(editor.getText(), original);
  });

  it("allows its own input to cancel once through the owning editor scope", async (t) => {
    const picker = await openAt("#123456", [0, 3]);
    const input = picker.querySelector(".color-picker-text");
    const toggle = t.mock.method(mainModule, "toggleFocus");
    assert.equal(lumine.commands.canDispatch(input, "color-picker:toggle-focus"), true);
    await dispatch(input);
    assert.equal(toggle.mock.callCount(), 1);
    assert.equal(overlayDecorations(editor).length, 0);
  });

  it("Escape and an outside click cancel the session", async () => {
    let picker = await openAt("#123456", [0, 3]);
    picker.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(overlayDecorations(editor).length, 0);
    picker = await openAt("#123456", [0, 3]);
    assert.notEqual(picker, null);
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    assert.equal(overlayDecorations(editor).length, 0);
    assert.equal(editor.getText(), "#123456");
  });

  it("keeps its owned format popup open through pointer selection", async () => {
    await openAt("#123456", [0, 3]);
    const session = mainModule.activeSession;
    const select = session.picker.formatSelect;
    await select.open();
    const option = [...select.listElement.querySelectorAll('[role="option"]')].find(
      (element) => element.textContent === "HSL",
    );
    option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    option.click();
    assert.equal(session.isOpen(), true);
    assert.equal(session.picker.format, "hsl");
    assert.equal(editor.getText(), "#123456");
  });

  it("preserves Format activation while browser focus briefly passes through the body", async (t) => {
    await openAt("#123456", [0, 3]);
    const session = mainModule.activeSession;
    const select = session.picker.formatSelect;
    t.mock.method(document, "hasFocus", () => true);
    session.picker.focus();
    const activeElementResult = document.body;
    const active = t.mock.getter(document, "activeElement", () => activeElementResult);
    session.picker.textInput.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    await Promise.resolve();
    assert.equal(session.isOpen(), true);
    const mockResult = select.element;
    active.mock.mockImplementation(() => mockResult);
    select.element.click();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    assert.equal(session.isOpen(), true);
    assert.notEqual(select.popup, null);
  });

  it("keeps initial focus and a pending focus-out check independent", async (t) => {
    await openAt("#123456", [0, 3]);
    const session = mainModule.activeSession;
    const { picker } = session;
    const initialFocus = t.mock.method(picker, "focus", () => {});
    const focusCheck = t.mock.method(document, "hasFocus", () => false);
    if (!picker.element.isConnected) document.body.append(picker.element);

    picker.textInput.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    picker.textInput.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    await new Promise((resolve) => requestAnimationFrame(resolve));

    assert.equal(initialFocus.mock.callCount(), 1);
    assert.ok(focusCheck.mock.callCount() > 0);
    assert.equal(session.isOpen(), true);
  });

  globalThis.itWithDocumentFocus(
    "opens Format through a real mouse press without closing its picker",
    async (t) => {
      await openAt("#123456", [0, 3]);
      const session = mainModule.activeSession;
      const select = session.picker.formatSelect;
      // Keep the real picker visible independently of the spec editor's marker layout.
      session.picker.element.style.cssText = "position:fixed;left:40px;top:80px;z-index:100000";
      document.body.append(session.picker.element);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const rect = select.element.getBoundingClientRect();
      const hit = document.elementFromPoint(
        Math.round(rect.left + rect.width / 2),
        Math.round(rect.top + rect.height / 2),
      );
      assert.equal(hit?.closest(".select-box"), select.element, JSON.stringify(rect.toJSON()));
      const pressed = t.mock.fn();
      select.element.addEventListener("mousedown", pressed);
      for (const type of ["mouseMove", "mouseDown", "mouseUp"]) {
        await ipcRenderer.invoke("lumine:window", "sendInputEvent", {
          type,
          x: Math.round(rect.left + rect.width / 2),
          y: Math.round(rect.top + rect.height / 2),
          button: "left",
          clickCount: 1,
        });
      }
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      assert.equal(pressed.mock.callCount(), 1);
      assert.equal(session.isOpen(), true);
      assert.notEqual(select.popup, null);
      assert.equal(editor.getText(), "#123456");
    },
  );

  it("cancels when focus leaves its owned format popup without committing the draft", async (t) => {
    await openAt("#123456", [0, 3]);
    const session = mainModule.activeSession;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const outside = document.createElement("button");
    globalThis.attachToDOM(outside);
    t.mock.method(document, "hasFocus", () => true);
    await session.picker.formatSelect.open();
    await Promise.resolve();
    assert.equal(session.isOpen(), true);
    outside.focus();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    assert.equal(session.isOpen(), false);
    assert.equal(editor.getText(), "#123456");
  });

  it("preserves its draft when its document loses application focus", async (t) => {
    await openAt("#123456", [0, 3]);
    const session = mainModule.activeSession;
    session.picker.textEditor.setText("#abcdef");
    const outside = document.createElement("button");
    globalThis.attachToDOM(outside);
    session.picker.focus();
    t.mock.method(document, "hasFocus", () => false);
    outside.focus();
    window.dispatchEvent(new Event("blur"));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    assert.equal(session.isOpen(), true);
    assert.equal(session.picker.textEditor.getText(), "#abcdef");
    assert.equal(editor.getText(), "#123456");
  });

  it("applies an edited value and places the cursor after it", async () => {
    const picker = await openAt("border: #123456 solid;", [0, 10]);
    const input = picker.querySelector(".color-picker-text");
    input.getModel().setText("rgba(1, 2, 3, .5)");
    picker.querySelector(".btn-primary").click();
    assert.equal(editor.getText(), "border: rgba(1, 2, 3, 0.5) solid;");
    assert.equal(editor.getCursorBufferPosition().isEqual([0, 26]), true);
    assert.equal(overlayDecorations(editor).length, 0);
  });

  it("confirms the mini editor through its own command and releases the input registration", async () => {
    const baseline = lumine.textEditors.getEditors().length;
    const picker = await openAt("color: #123456;", [0, 10]);
    const input = picker.querySelector(".color-picker-text");
    const valueEditor = input.getModel();
    assert.equal(lumine.textEditors.getEditors().length, baseline + 1);
    valueEditor.setText("#abcdef");
    lumine.commands.dispatch(input, "core:confirm");
    assert.equal(editor.getText(), "color: #abcdef;");
    assert.equal(valueEditor.isDestroyed(), true);
    assert.equal(lumine.textEditors.getEditors().length, baseline);
  });

  it("keeps overflow hue input invalid and leaves the editor untouched until corrected", async () => {
    const original = "color: #123456;";
    const picker = await openAt(original, [0, 10]);
    const input = picker.querySelector(".color-picker-text");
    const apply = picker.querySelector(".btn-primary");
    input.getModel().setText(`hsl(${"9".repeat(400)}, 100%, 50%)`);
    assert.equal(input.getAttribute("aria-invalid"), "true");
    assert.equal(apply.disabled, true);
    apply.click();
    assert.equal(editor.getText(), original);
    assert.equal(overlayDecorations(editor).length, 1);
    input.getModel().setText("hsl(-240deg, 100%, 50%)");
    assert.equal(apply.disabled, false);
    apply.click();
    assert.equal(editor.getText(), "color: hsl(120, 100%, 50%);");
    editor.undo();
    assert.equal(editor.getText(), original);
  });

  it("opens insertion mode at an overflow literal without selecting it as a valid color", async () => {
    const original = `color: hsl(${"9".repeat(400)}, 100%, 50%);`;
    const picker = await openAt(original, [0, 12]);
    assert.equal(mainModule.activeSession.insertion, true);
    assert.equal(mainModule.activeSession.originalText, "");
    assert.equal(picker.querySelector(".color-picker-text").getModel().getText(), "#ff0000");
    await dispatch();
    assert.equal(editor.getText(), original);
  });

  it("does not create a buffer edit when an existing literal is unchanged", async (t) => {
    await openAt("#123456", [0, 3]);
    const change = t.mock.fn();
    const subscription = editor.getBuffer().onDidChangeText(change);
    pickerElement(editor).querySelector(".btn-primary").click();
    subscription.dispose();
    assert.equal(change.mock.callCount(), 0);
    assert.equal(editor.getText(), "#123456");
  });

  it("inserts the default color and remembers the last confirmed color", async () => {
    let picker = await openAt("value: ", [0, 7]);
    assert.equal(picker.querySelector(".color-picker-text").getModel().getText(), "#ff0000");
    const input = picker.querySelector(".color-picker-text");
    input.getModel().setText("rgb(0, 255, 0)");
    picker.querySelector(".btn-primary").click();
    assert.equal(editor.getText(), "value: rgb(0, 255, 0)");

    editor.setText("next: ");
    editor.setCursorBufferPosition([0, 6]);
    await dispatch();
    picker = pickerElement(editor);
    assert.equal(picker.querySelector(".color-picker-text").getModel().getText(), "#00ff00");
  });

  it("uses the last cursor when several cursors exist", async () => {
    editor.setText("#f00 and #00f");
    editor.setCursorBufferPosition([0, 1]);
    editor.addCursorAtBufferPosition([0, 11]);
    await dispatch();
    assert.equal(mainModule.activeSession.originalText, "#00f");
  });

  it("prefers a valid nonempty selection", async () => {
    editor.setText("red then hsl(240, 100%, 50%)");
    editor.setSelectedBufferRange([
      [0, 9],
      [0, 30],
    ]);
    await dispatch();
    assert.equal(mainModule.activeSession.originalText, "hsl(240, 100%, 50%)");
    assert.equal(mainModule.activeSession.picker.formatSelect.value, "hsl");
  });

  it("closes when the editor buffer changes externally", async () => {
    await openAt("#123456", [0, 3]);
    editor.insertText("x");
    assert.equal(overlayDecorations(editor).length, 0);
  });

  it("does nothing when dispatched from a mini editor", async () => {
    const miniEditor = lumine.workspace.buildTextEditor({ mini: true });
    const miniElement = lumine.views.getView(miniEditor);
    lumine.workspace.getElement().appendChild(miniElement);
    miniElement.focus();
    await dispatch(miniElement);
    assert.equal(mainModule.activeSession, null);
    miniEditor.destroy();
    miniElement.remove();
  });

  it("honors output settings for a new color", async () => {
    lumine.config.set("color-picker.preferredFormat", "hex");
    lumine.config.set("color-picker.uppercaseHex", true);
    lumine.config.set("color-picker.abbreviateValues", true);
    lumine.config.set("color-picker.alwaysIncludeAlpha", true);
    const picker = await openAt("", [0, 0]);
    assert.equal(picker.querySelector(".color-picker-text").getModel().getText(), "#F00F");
  });
});
