const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("color-picker pending native imports", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let main, editor;

  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    if (lumine.packages.isPackageLoaded("color-picker")) {
      await lumine.packages.unloadPackage("color-picker");
    }
    main = (await lumine.packages.activatePackage("color-picker")).mainModule;
    editor = await lumine.workspace.open();
    editor.setText("#123456");
    editor.setCursorBufferPosition([0, 3]);
  });

  afterEach(async () => {
    await lumine.packages.unloadPackage("color-picker");
    editor?.destroy();
  });

  function open() {
    return lumine.commands.dispatch(editor.getElement(), "color-picker:toggle-focus");
  }

  async function holdImport(t) {
    const runtime = await main.importRuntime();
    let release;
    const importRuntimeResult = new Promise((resolve) => (release = () => resolve(runtime)));
    t.mock.method(main, "importRuntime", () => importRuntimeResult);
    return release;
  }

  it("registers its command before loading color parsers or session constructors", async () => {
    assert.equal(main.runtimePromise, undefined);
    assert.equal(main.sessions.size, 0);
    await open();
    const PickerSession = require("../../lib/picker-session");
    assert.equal(main.activeSession instanceof PickerSession, true);
    assert.equal(main.activeSession.originalText, "#123456");
  });

  it("cancels a pending opening when toggle-focus is invoked again", async (t) => {
    const release = await holdImport(t);
    const pending = open();
    assert.equal(main.pendingOpens.size, 1);
    await open();
    release();
    await pending;
    assert.equal(main.sessions.size, 0);
    assert.equal(main.pendingOpens.size, 0);
    assert.equal(editor.getText(), "#123456");
    await open();
    assert.equal(main.activeSession.originalText, "#123456");
    assert.equal(main.importRuntime.mock.callCount(), 1);
  });

  for (const [reason, cancel] of [
    ["buffer changes", (target) => target.insertText("x")],
    ["cursor movement", (target) => target.setCursorBufferPosition([0, 1])],
    [
      "Escape",
      () =>
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    ],
    [
      "outside clicks",
      () => document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })),
    ],
    ["editor destruction", (target) => target.destroy()],
  ]) {
    it(`drops a pending opening after ${reason}`, async (t) => {
      const release = await holdImport(t);
      const pending = open();
      cancel(editor);
      release();
      await pending;
      assert.equal(main.sessions.size, 0);
      assert.equal(main.pendingOpens.size, 0);
    });
  }

  it("does not create an old overlay after unloading and activating a new generation", async (t) => {
    const release = await holdImport(t);
    const retired = main;
    const pending = open();
    await lumine.packages.unloadPackage("color-picker");
    main = (await lumine.packages.activatePackage("color-picker")).mainModule;
    release();
    await pending;
    assert.equal(retired.sessions.size, 0);
    assert.equal(main.sessions.size, 0);
    await open();
    assert.equal(main.activeSession.originalText, "#123456");
  });

  it("does not open a background overlay after switching the active editor without a pointer event", async (t) => {
    const pane = lumine.workspace.paneForItem(editor);
    const second = lumine.workspace.buildTextEditor();
    pane.addItem(second);
    const release = await holdImport(t);
    const pending = open();
    pane.activateItem(second);
    release();
    await pending;
    assert.equal(main.sessions.size, 0);
    assert.equal(main.pendingOpens.size, 0);
    assert.equal(pane.getActiveItem(), second);
    second.destroy();
  });

  it("does not take keyboard focus back from another control after its import", async (t) => {
    const input = document.createElement("input");
    document.body.append(input);
    try {
      const release = await holdImport(t);
      const pending = open();
      input.focus();
      release();
      await pending;
      assert.equal(main.sessions.size, 0);
      assert.equal(document.activeElement, input);
    } finally {
      input.remove();
    }
  });

  it("keeps a pending opening independent of active editor changes in another window", async (t) => {
    const extra = await lumine.workspace.openEditorWindow({ show: false });
    const other = lumine.workspace.buildTextEditor();
    try {
      const release = await holdImport(t);
      const pending = open();
      extra.getEditorContainer().getActivePane().activateItem(other, { activatePane: true });
      release();
      await pending;
      assert.equal(main.sessions.get(lumine.workspace.getMainWindow())?.editor, editor);
    } finally {
      other.destroy();
      await lumine.workspace.discardEditorWindows();
    }
  });

  it("retries a failed native import without leaving a pending overlay", async (t) => {
    const originalImportRuntime = main.importRuntime;
    const importRuntimeFailure = new Error("Held picker import failed");
    t.mock.method(main, "importRuntime", () => Promise.reject(importRuntimeFailure));
    await assert.rejects(
      main.open(editor, [0, 3]),
      (error) => error instanceof Error && error.message === "Held picker import failed",
    );
    assert.equal(main.pendingOpens.size, 0);
    assert.equal(main.runtimePromise, null);
    main.importRuntime.mock.mockImplementation(originalImportRuntime);
    await open();
    assert.equal(main.activeSession.originalText, "#123456");
  });
});
