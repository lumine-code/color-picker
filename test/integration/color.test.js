const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

function isCloseTo(actual, expected, precision = 2) {
  if (actual === null || expected === null) throw new TypeError("Expected numbers");
  if (Math.abs(expected) === Infinity) return actual === expected;
  const scale = 10 ** (precision + 1);
  return Math.round(Math.abs(expected - actual) * scale) <= (10 ** -precision / 2) * scale;
}
const {
  colorsEqual,
  hslToRgb,
  hsvToRgb,
  parseColor,
  rgbToHsl,
  rgbToHsv,
  serializeColor,
} = require("../../lib/color");

function expectColor(actual, expected, precision = 5) {
  assert.notEqual(actual, null);
  for (const channel of ["r", "g", "b", "a"]) {
    assert.ok(isCloseTo(actual.color[channel], expected[channel], precision));
  }
}

describe("color parsing and serialization", () => {
  it("rejects non-finite hue numbers in every supported angle unit", () => {
    const overflow = "9".repeat(400);
    for (const unit of ["", "deg", "grad", "rad", "turn"]) {
      for (const sign of ["", "-"]) {
        for (const name of ["hsl", "hsla", "hsv", "hsva"]) {
          assert.equal(
            parseColor(`${name}(${sign}${overflow}${unit} 100% 50% / .5)`),
            null,
            `${name}/${sign}/${unit}`,
          );
        }
      }
    }
  });

  it("rejects finite numbers whose angle conversion overflows", () => {
    const finite = "1" + "0".repeat(307);
    assert.equal(Number.isFinite(Number(finite)), true);
    for (const unit of ["rad", "turn"]) {
      assert.equal(parseColor(`hsl(${finite}${unit}, 100%, 50%)`), null, unit);
      assert.equal(parseColor(`hsv(-${finite}${unit}, 100%, 50%)`), null, unit);
    }
  });

  it("preserves finite angle wrapping, units and serialization", () => {
    for (const hue of [
      "-240",
      "480deg",
      `${-800 / 3}grad`,
      `${(8 * Math.PI) / 3}rad`,
      "-1.6666666666666667turn",
    ]) {
      const parsed = parseColor(`hsl(${hue}, 100%, 50%)`);
      expectColor(parsed, { r: 0, g: 255, b: 0, a: 1 });
      assert.ok(isCloseTo(parsed.hsv.h, 120, 5));
      assert.equal(serializeColor(parsed.color, "hsl"), "hsl(120, 100%, 50%)");
    }
  });

  it("parses every supported hexadecimal length", () => {
    expectColor(parseColor("#abc"), { r: 170, g: 187, b: 204, a: 1 });
    expectColor(parseColor("#abcd"), { r: 170, g: 187, b: 204, a: 221 / 255 });
    expectColor(parseColor("#102030"), { r: 16, g: 32, b: 48, a: 1 });
    expectColor(parseColor("#10203080"), { r: 16, g: 32, b: 48, a: 128 / 255 });
  });

  it("parses CSS named colors case-insensitively, including transparent", () => {
    expectColor(parseColor("RebeccaPurple"), { r: 102, g: 51, b: 153, a: 1 });
    const transparent = parseColor("transparent");
    expectColor(transparent, { r: 0, g: 0, b: 0, a: 0 });
    assert.equal(transparent.includeAlpha, true);
    assert.equal(transparent.notation, "named");
  });

  it("does not treat inherited Object properties as named colors", () => {
    assert.equal(parseColor("constructor"), null);
    assert.equal(parseColor("__proto__"), null);
    assert.equal(parseColor("toString"), null);
  });

  it("parses RGB channels, percentages, slash alpha, and legacy RGBA", () => {
    expectColor(parseColor("rgb(255, 32, 16)"), { r: 255, g: 32, b: 16, a: 1 });
    expectColor(parseColor("rgb(100% 50% 0% / 25%)"), {
      r: 255,
      g: 127.5,
      b: 0,
      a: 0.25,
    });
    expectColor(parseColor("rgba(1, 2, 3, .5)"), { r: 1, g: 2, b: 3, a: 0.5 });
  });

  it("parses HSL and HSV with alpha and hue units", () => {
    expectColor(parseColor("hsl(120, 100%, 50%)"), { r: 0, g: 255, b: 0, a: 1 });
    expectColor(parseColor("hsla(.5turn 100% 50% / 50%)"), {
      r: 0,
      g: 255,
      b: 255,
      a: 0.5,
    });
    expectColor(parseColor("hsv(240, 100%, 100%)"), { r: 0, g: 0, b: 255, a: 1 });
    expectColor(parseColor("hsva(60, 100%, 50%, .2)"), {
      r: 127.5,
      g: 127.5,
      b: 0,
      a: 0.2,
    });
  });

  it("retains an explicit hue when RGB cannot represent it", () => {
    const gray = parseColor("hsl(120, 0%, 50%)");
    assert.equal(gray.hsv.h, 120);
    assert.ok(gray.hsv.s === 0);
    assert.equal(serializeColor(gray.color, "hsl", { hsv: gray.hsv }), "hsl(120, 0%, 50%)");

    const black = parseColor("hsv(240, 100%, 0%)");
    assert.deepEqual(black.hsv, { h: 240, s: 1, v: 0 });
    assert.equal(serializeColor(black.color, "hsv", { hsv: black.hsv }), "hsv(240, 100%, 0%)");
  });

  it("parses normalized vec3 and vec4 values", () => {
    expectColor(parseColor("vec3(1, .5, 0)"), { r: 255, g: 127.5, b: 0, a: 1 });
    expectColor(parseColor("vec4(1 .5 0 .25)"), { r: 255, g: 127.5, b: 0, a: 0.25 });
  });

  it("rejects variables, compound expressions, malformed values, and out-of-range channels", () => {
    for (const text of [
      "var(--red)",
      "mix(#fff, #000)",
      "$brand",
      "#12",
      "#12345",
      "rgb(256, 0, 0)",
      "rgba(0, 0, 0, 2)",
      "hsl(0, 101%, 50%)",
      "vec3(1.1, 0, 0)",
    ]) {
      assert.equal(parseColor(text), null, text);
    }
  });

  it("serializes each output format with alpha when needed", () => {
    const color = { r: 255, g: 0, b: 127.5, a: 0.5 };
    assert.equal(serializeColor(color, "hex"), "#ff008080");
    assert.equal(serializeColor(color, "rgb"), "rgba(255, 0, 128, 0.5)");
    assert.equal(serializeColor(color, "hsl"), "hsla(330, 100%, 50%, 0.5)");
    assert.equal(serializeColor(color, "hsv"), "hsva(330, 100%, 100%, 0.5)");
    assert.equal(serializeColor(color, "vec"), "vec4(1, 0, 0.5, 0.5)");
  });

  it("honors hexadecimal case, abbreviation, and forced alpha settings", () => {
    const color = { r: 170, g: 187, b: 204, a: 1 };
    assert.equal(serializeColor(color, "hex", { uppercaseHex: true }), "#AABBCC");
    assert.equal(serializeColor(color, "hex", { abbreviateValues: true }), "#abc");
    assert.equal(
      serializeColor(color, "hex", { abbreviateValues: true, forceAlpha: true }),
      "#abcf",
    );
    assert.equal(
      serializeColor(color, "rgb", { alwaysIncludeAlpha: true }),
      "rgba(170, 187, 204, 1)",
    );
  });

  it("round-trips RGB through HSL and HSV", () => {
    const source = { r: 18, g: 140, b: 221, a: 0.7 };
    const hsl = rgbToHsl(source);
    const hsv = rgbToHsv(source);
    assert.equal(colorsEqual({ ...hslToRgb(hsl.h, hsl.s, hsl.l), a: source.a }, source), true);
    assert.equal(colorsEqual({ ...hsvToRgb(hsv.h, hsv.s, hsv.v), a: source.a }, source), true);
  });
});
