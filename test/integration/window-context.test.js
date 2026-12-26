const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("color picker in editor windows", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("color-picker");
  });
  afterEach(async () => {
    await lumine.packages.deactivatePackage("color-picker");
    await lumine.workspace.discardEditorWindows();
  });
  it("owns independent overlays and cancels the local overlay on an outside click or transfer", async () => {
    const workspace = lumine.workspace;
    const first = await workspace.open();
    first.setText("#ff0000");
    const extra = await workspace.openEditorWindow({ show: false });
    const second = workspace.buildTextEditor();
    second.setText("#00ff00");
    extra.getEditorContainer().getActivePane().activateItem(second, { activatePane: true });
    await lumine.commands.dispatch(first.getElement(), "color-picker:toggle-focus");
    await lumine.commands.dispatch(second.getElement(), "color-picker:toggle-focus");
    const main = lumine.packages.getActivePackage("color-picker").mainModule;
    const local = main.sessions.get(workspace.getMainWindow());
    const remote = main.sessions.get(extra);
    assert.equal(local.isOpen(), true);
    assert.equal(remote.isOpen(), true);
    const nativeWindow = extra.getDocument().defaultView;
    extra.getElement().dispatchEvent(new nativeWindow.MouseEvent("mousedown", { bubbles: true }));
    assert.equal(remote.isOpen(), false);
    assert.equal(local.isOpen(), true);
    await workspace.detachItem(first, { show: false });
    assert.equal(local.isOpen(), false);
  });

  it("owns its format popup in the same detached document as its picker", async () => {
    const extra = await lumine.workspace.openEditorWindow({ show: false });
    const editor = lumine.workspace.buildTextEditor();
    editor.setText("#00ff00");
    extra.getEditorContainer().getActivePane().activateItem(editor, { activatePane: true });
    await lumine.commands.dispatch(editor.getElement(), "color-picker:toggle-focus");
    const main = lumine.packages.getActivePackage("color-picker").mainModule;
    const session = main.sessions.get(extra);
    const select = session.picker.formatSelect;
    await select.open();
    assert.equal(select.popup.element.ownerDocument, extra.getDocument());
    const option = [...select.listElement.querySelectorAll('[role="option"]')].find(
      (element) => element.textContent === "HSL",
    );
    const nativeWindow = extra.getDOMWindow();
    option.dispatchEvent(new nativeWindow.MouseEvent("mousedown", { bubbles: true }));
    option.click();
    assert.equal(session.isOpen(), true);
    assert.equal(session.picker.format, "hsl");
  });
});
