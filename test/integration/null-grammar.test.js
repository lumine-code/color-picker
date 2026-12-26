const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

describe("color-picker with no grammar", () => {
  let main, editor;
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
    globalThis.attachToDOM(lumine.workspace.getElement());
    main = (await lumine.packages.activatePackage(path.join(__dirname, "..", ".."))).mainModule;
    editor = await lumine.workspace.open();
    editor.setText("#123456");
  });
  afterEach(async () => {
    await lumine.packages.deactivatePackage("color-picker");
    editor?.destroy();
  });

  it("avoids loading the parser, closes a live picker and can open after resume", async (t) => {
    const grammar = lumine.grammars.grammarForScopeName("text.plain");
    editor.setGrammar(lumine.grammars.nullGrammar);
    t.mock.method(main, "loadRuntime");
    await main.open(editor, [0, 3]);
    assert.equal(main.loadRuntime.mock.callCount(), 0);
    assert.equal(
      lumine.commands.canDispatch(editor.getElement(), "color-picker:toggle-focus"),
      false,
    );
    editor.setGrammar(grammar);
    await main.open(editor, [0, 3]);
    const session = main.activeSession;
    assert.notEqual(session, undefined);
    editor.setGrammar(lumine.grammars.nullGrammar);
    assert.equal(session.closed, true);
    assert.equal(main.sessions.size, 0);
    editor.setGrammar(grammar);
    await main.open(editor, [0, 3]);
    assert.notEqual(main.activeSession, session);
  });
});
