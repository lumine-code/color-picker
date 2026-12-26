const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const path = require("node:path");
const runParserChild = require("../helpers/parser-child");
const parser = path.resolve(__dirname, "../../lib/color.js");

describe("Color parser child deadlines", () => {
  beforeEach(() => {});

  it(
    "allows delayed bootstrap while keeping actual padded parsing bounded",
    { timeout: 15000 },
    async (t) => {
      const spawn = childProcess.spawn.bind(childProcess);
      t.mock.method(childProcess, "spawn", (binary, args, options) =>
        spawn(
          binary,
          [
            args[0],
            "Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3200);\n" + args[1],
            ...args.slice(2),
          ],
          options,
        ),
      );
      const result = await runParserChild(
        process.execPath,
        `const {parseColor}=require(process.argv[1]);
       const parsed=parseColor("rgb("+" ".repeat(100000)+"1, 2, 3)");
       if(!parsed||parsed.color.r!==1||parsed.color.g!==2||parsed.color.b!==3)throw Error("Expected padded RGB");
       console.log("completed delayed-bootstrap production parser");`,
        parser,
      );
      assert.equal(result.error, undefined, result.error?.message);
      assert.ok(result.status === 0, result.stderr);
      assert.ok(result.stdout.includes("completed delayed-bootstrap production parser"));
      assert.ok(result.startupMs >= 3200);
      assert.ok(result.executionMs < 3000);
      assert.equal(result.reaped, true);
    },
  );

  it("terminates and reaps a child stuck after execution starts", { timeout: 15000 }, async () => {
    const result = await runParserChild(process.execPath, "while (true) {}", parser);
    assert.equal(result.error?.code, "ETIMEDOUT");
    assert.match(result.error.message, /execution timed out after 3000ms/);
    assert.equal(result.phase, "execution");
    assert.notEqual(result.status, 0);
    assert.equal(result.reaped, true);
  });

  it("preserves an actual nonzero parser process exit", { timeout: 15000 }, async () => {
    const result = await runParserChild(process.execPath, "process.exit(23)", parser);
    assert.equal(result.error, undefined);
    assert.equal(result.status, 23);
    assert.equal(result.reaped, true);
  });

  it("preserves an unavailable executable error", { timeout: 15000 }, async () => {
    const result = await runParserChild(
      path.join(__dirname, "missing-parser-executable"),
      "",
      parser,
    );
    assert.equal(result.error?.code, "ENOENT");
    assert.notEqual(result.status, 0);
    assert.equal(result.reaped, true);
  });
});
