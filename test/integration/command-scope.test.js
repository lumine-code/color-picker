const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("color-picker menu command scopes", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  const commands = ["toggle-focus"].map((name) => `color-picker:${name}`);
  let editor, mini, button;

  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("color-picker");
    editor = await lumine.workspace.open();
    mini = lumine.workspace.buildTextEditor({ mini: true });
    button = document.createElement("button");
    lumine.workspace.getElement().append(mini.getElement(), button);
  });

  afterEach(async () => {
    button.remove();
    mini.destroy();
    editor.destroy();
    await lumine.packages.deactivatePackage("color-picker");
  });

  it("requires the focused writable editor rather than an unrelated surface", () => {
    for (const command of commands) {
      assert.equal(lumine.commands.canDispatch(editor.getElement(), command), true, command);
      assert.equal(lumine.commands.canDispatch(button, command), false, command);
      assert.equal(lumine.commands.canDispatch(mini.getElement(), command), false, command);
    }
    editor.getElement().setAttribute("readonly", "");
    for (const command of commands)
      assert.equal(lumine.commands.canDispatch(editor.getElement(), command), false, command);
  });

  it("does not offer document actions in an empty workspace", () => {
    editor.destroy();
    for (const command of commands)
      assert.equal(
        lumine.commands.canDispatch(lumine.workspace.getElement(), command),
        false,
        command,
      );
  });
});
