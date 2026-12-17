import { describe, expect, it } from "vitest";
import {
  applyAutoDecimalKey,
  formatDigitsToWeight,
  formatWeightUnitHint,
  parsePastedWeight,
  parseWeightToDigits,
} from "../lib/auto-decimal-weight";

function typeSequence(
  keys: string[],
  opts?: { initial?: string; replaceOnFirstDigit?: boolean; allowNegative?: boolean }
): string {
  let value = opts?.initial ?? "";
  let replaceOnFirstDigit = opts?.replaceOnFirstDigit ?? false;
  let pendingNegative = false;
  const allowNegative = opts?.allowNegative ?? false;

  for (const key of keys) {
    const res = applyAutoDecimalKey(
      { value, replaceOnFirstDigit, allowNegative, pendingNegative },
      key
    );
    if (res.handled) {
      value = res.nextValue;
      replaceOnFirstDigit = res.nextReplaceOnFirstDigit;
      pendingNegative = res.nextPendingNegative;
    }
  }
  return value;
}

describe("Auto 3-Decimal (ATM-style) No-Dot Weight Entry", () => {
  it("formats digits cleanly from right to left across mg and g", () => {
    expect(typeSequence(["5"])).toBe("0.005");
    expect(typeSequence(["5", "0"])).toBe("0.050");
    expect(typeSequence(["5", "0", "0"])).toBe("0.500");
    expect(typeSequence(["5", "0", "0", "0"])).toBe("5.000");
    expect(typeSequence(["5", "4", "2", "5"])).toBe("5.425");
    expect(typeSequence(["1", "0", "0", "0", "0", "0"])).toBe("100.000");
  });

  it("handles leading zeros smoothly", () => {
    expect(typeSequence(["0"])).toBe("0.000");
    expect(typeSequence(["0", "5"])).toBe("0.005");
    expect(typeSequence(["0", "5", "0"])).toBe("0.050");
    expect(typeSequence(["0", "5", "0", "0"])).toBe("0.500");
    expect(typeSequence(["0", "0", "0"])).toBe("0.000");
  });

  it("shifts digits right cleanly on Backspace and clears on Delete", () => {
    expect(typeSequence(["Backspace"], { initial: "5.425" })).toBe("0.542");
    expect(typeSequence(["Backspace", "Backspace"], { initial: "5.425" })).toBe("0.054");
    expect(typeSequence(["Backspace", "Backspace", "Backspace"], { initial: "5.425" })).toBe("0.005");
    expect(
      typeSequence(["Backspace", "Backspace", "Backspace", "Backspace"], { initial: "5.425" })
    ).toBe("");
    expect(typeSequence(["Delete"], { initial: "100.000" })).toBe("");
  });

  it("replaces pre-filled value when user starts typing after focus without Backspace", () => {
    expect(
      typeSequence(["5", "5", "0", "0"], {
        initial: "14.005",
        replaceOnFirstDigit: true,
      })
    ).toBe("5.500");

    // First key zero also resets cleanly before entering mg
    expect(
      typeSequence(["0", "5", "0"], {
        initial: "14.005",
        replaceOnFirstDigit: true,
      })
    ).toBe("0.050");

    // Clicking into pre-filled value then pressing Backspace edits existing digits rather than wiping
    expect(
      typeSequence(["Backspace"], {
        initial: "5.425",
        replaceOnFirstDigit: true,
      })
    ).toBe("0.542");
  });

  it("supports negative sign before or after digits only when input allows negative weights", () => {
    expect(
      typeSequence(["1", "5", "0", "-"], { allowNegative: true })
    ).toBe("-0.150");
    expect(
      typeSequence(["1", "5", "0", "-", "+"], { allowNegative: true })
    ).toBe("0.150");
    expect(
      typeSequence(["1", "5", "0", "-"], { allowNegative: false })
    ).toBe("0.150");
    // Leading minus shows "-0.000" immediately before any digit is typed
    expect(typeSequence(["-"], { initial: "0", replaceOnFirstDigit: true, allowNegative: true })).toBe("-0.000");
    // Numpad Subtract key also works
    expect(typeSequence(["Subtract", "5", "0", "0"], { initial: "0", replaceOnFirstDigit: true, allowNegative: true })).toBe("-0.500");
    // Leading minus on empty input (e.g. Stone / AD / Meena deduction in Billing)
    expect(
      typeSequence(["-", "5", "0", "0"], { allowNegative: true })
    ).toBe("-0.500");
    // Leading minus on pre-filled "0" input (exact Billing default)
    expect(
      typeSequence(["-", "1", "5", "0"], {
        initial: "0",
        replaceOnFirstDigit: true,
        allowNegative: true,
      })
    ).toBe("-0.150");
    // Leading minus followed by leading zero
    expect(
      typeSequence(["-", "0", "5", "0"], {
        initial: "0",
        replaceOnFirstDigit: true,
        allowNegative: true,
      })
    ).toBe("-0.050");
    // Pressing minus twice cancels negative mode
    expect(
      typeSequence(["-", "-", "5", "0", "0"], { allowNegative: true })
    ).toBe("0.500");
    // Leading minus ignored when negative weights are disallowed
    expect(
      typeSequence(["-", "5", "0", "0"], { allowNegative: false })
    ).toBe("0.500");
  });

  it("ignores stray dot/comma and lets navigation keys pass through", () => {
    expect(typeSequence(["5", ".", "0", ",", "0", "0"])).toBe("5.000");
    const enterRes = applyAutoDecimalKey(
      { value: "5.000", replaceOnFirstDigit: false, allowNegative: false },
      "Enter"
    );
    expect(enterRes.handled).toBe(false);
    const tabRes = applyAutoDecimalKey(
      { value: "5.000", replaceOnFirstDigit: false, allowNegative: false },
      "Tab"
    );
    expect(tabRes.handled).toBe(false);
  });

  it("parses pasted weights cleanly and round-trips formatted values", () => {
    expect(parsePastedWeight("5.425", false)).toBe("5.425");
    expect(parsePastedWeight("12.5g", false)).toBe("12.500");
    expect(parsePastedWeight("-0.150", false)).toBeNull();
    expect(parsePastedWeight("-0.150", true)).toBe("-0.150");
    expect(parseWeightToDigits("14.005")).toEqual({
      negative: false,
      digits: "14005",
    });
    expect(formatDigitsToWeight("14005", false)).toBe("14.005");
  });

  it("formats clear live mg/g unit hint strings for focused weight inputs", () => {
    expect(formatWeightUnitHint("")).toContain("5 mg");
    expect(formatWeightUnitHint("0.005")).toBe("= 5 mg (0.005 g)");
    expect(formatWeightUnitHint("0.050")).toBe("= 50 mg (0.050 g)");
    expect(formatWeightUnitHint("0.500")).toBe("= 500 mg (0.500 g)");
    expect(formatWeightUnitHint("5.000")).toBe("= 5 g");
    expect(formatWeightUnitHint("5.425")).toBe("= 5 g 425 mg");
    expect(formatWeightUnitHint("500.000")).toBe("= 500 g");
    expect(formatWeightUnitHint("-0.150")).toBe("= -150 mg (-0.150 g)");
    expect(formatWeightUnitHint("0.000")).toBe("= 0 g");
    expect(formatWeightUnitHint("0", true)).toContain("Minus (-)");
  });
});
