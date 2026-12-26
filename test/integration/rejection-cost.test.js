const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const runParserChild = require("../helpers/parser-child");

describe("Color Picker malformed functional values", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let main, editor;
  beforeEach(async (t) => {
    for (const method of ["openPath", "openExternal", "openApplication", "showItemInFolder"])
      t.mock.method(lumine.shell, method, async () => {});
    t.mock.method(lumine.application, "openWindow", async () => {});
    globalThis.attachToDOM(lumine.workspace.getElement());
    main = (await lumine.packages.activatePackage("color-picker")).mainModule;
    editor = await lumine.workspace.open();
  });
  afterEach(async () => {
    await lumine.packages.deactivatePackage("color-picker");
    editor.destroy();
  });

  it(
    "rejects an unfinished whitespace-heavy function within a bounded child",
    { timeout: 15000 },
    async () => {
      const script = `
      const {parseColor}=require(process.argv[1]);
      if(parseColor("rgb("+" ".repeat(16000)+"!")!==null)throw Error("Expected invalid color");
      const parsed=parseColor("rgb("+" ".repeat(4000)+"1, 2, 3"+" ".repeat(4000)+")");
      if(!parsed||parsed.color.r!==1||parsed.color.g!==2||parsed.color.b!==3)throw Error("Expected padded RGB");
      console.log("completed production parser controls");
    `;
      const result = await runParserChild(
        process.execPath,
        script,
        path.resolve(__dirname, "../../lib/color.js"),
      );
      assert.equal(result.error, undefined, result.error?.message);
      assert.equal(result.status, 0, result.stderr);
      assert.ok(result.stdout.includes("completed production parser controls"));
    },
  );

  it("keeps malformed picker input invalid and accepts padded RGB through actual Apply and undo", async () => {
    const original = "color: #123456;";
    editor.setText(original);
    editor.setCursorBufferPosition([0, 10]);
    await lumine.commands.dispatch(lumine.views.getView(editor), "color-picker:toggle-focus");
    const session = main.activeSession;
    const input = session.picker.element.querySelector(".color-picker-text");
    const apply = session.picker.element.querySelector(".btn-primary");
    input.getModel().setText("rgb(" + " ".repeat(512) + "!");
    assert.equal(input.getAttribute("aria-invalid"), "true");
    assert.equal(apply.disabled, true);
    apply.click();
    assert.equal(editor.getText(), original);
    input.getModel().setText("rgb(" + " ".repeat(512) + "1, 2, 3" + " ".repeat(512) + ")");
    assert.equal(apply.disabled, false);
    apply.click();
    assert.equal(editor.getText(), "color: rgb(1, 2, 3);");
    assert.equal(main.activeSession, null);
    editor.undo();
    assert.equal(editor.getText(), original);
  });

  it(
    "parses a whitespace-heavy valid function without repeatedly searching for a missing slash",
    { timeout: 30000 },
    async () => {
      const script = `
      const {parseColor}=require(process.argv[1]);
      const parsed=parseColor("rgb("+" ".repeat(100000)+"1, 2, 3)");
      if(!parsed||parsed.color.r!==1||parsed.color.g!==2||parsed.color.b!==3)throw Error("Expected padded RGB");
      console.log("completed padded production parser", JSON.stringify(process.versions));
    `;
      for (const [label, binary] of [
        ["plain Node", "node"],
        ["Electron Node", process.execPath],
      ]) {
        const result = await runParserChild(
          binary,
          script,
          path.resolve(__dirname, "../../lib/color.js"),
        );
        console.info(
          "Color parser runtime control",
          label,
          result.stdout.trim(),
          result.error?.code ?? "completed",
          { phase: result.phase, startupMs: result.startupMs, executionMs: result.executionMs },
        );
        assert.equal(result.error, undefined, `${label}: ${result.error?.message}`);
        assert.equal(result.status, 0, `${label}: ${result.stderr}`);
        assert.ok(result.stdout.includes("completed padded production parser"), label);
      }
    },
  );
});
