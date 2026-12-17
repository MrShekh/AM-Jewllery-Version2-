export const AUTO_DECIMAL_STORAGE_KEY = "am_auto_decimal_weight_v1";

export function isAutoDecimalWeightInput(
  target: EventTarget | null
): target is HTMLInputElement {
  if (!target || typeof HTMLInputElement === "undefined") return false;
  if (!(target instanceof HTMLInputElement)) return false;
  if (target.disabled || target.readOnly) return false;
  if (target.type !== "number") return false;
  if (target.step !== "0.001" && target.step !== "0.0001") return false;
  if (target.dataset.noAutoDecimal === "true") return false;
  return true;
}

export function allowsNegativeWeight(el: HTMLInputElement): boolean {
  if (el.min === "") return true;
  const minVal = Number(el.min);
  if (Number.isFinite(minVal) && minVal >= 0) return false;
  return true;
}

export function parseWeightToDigits(value: string): {
  negative: boolean;
  digits: string;
} {
  const trimmed = value.trim();
  if (!trimmed) {
    return { negative: false, digits: "" };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return { negative: false, digits: "" };
  }
  const negative = trimmed.startsWith("-") || num < 0;
  const mg = Math.round(Math.abs(num) * 1000);
  if (mg === 0) {
    return { negative: false, digits: "" };
  }
  return { negative, digits: String(mg) };
}

export function formatDigitsToWeight(
  digits: string,
  negative = false
): string {
  const clean = digits.replace(/\D/g, "").replace(/^0+/, "").slice(0, 12);
  if (!clean) return "";
  const padded = clean.padStart(4, "0");
  const intPart = padded.slice(0, -3);
  const fracPart = padded.slice(-3);
  return `${negative ? "-" : ""}${intPart}.${fracPart}`;
}

export function applyAutoDecimalKey(
  params: {
    value: string;
    replaceOnFirstDigit: boolean;
    allowNegative: boolean;
    pendingNegative?: boolean;
  },
  key: string
): {
  handled: boolean;
  nextValue: string;
  nextReplaceOnFirstDigit: boolean;
  nextPendingNegative: boolean;
} {
  const { value, replaceOnFirstDigit, allowNegative } = params;
  const pendingNegative = Boolean(params.pendingNegative) && allowNegative;

  const normalizedKey =
    key === "Subtract" || key === "−" || key === "–"
      ? "-"
      : key === "Add"
      ? "+"
      : key === "Decimal"
      ? "."
      : key;

  if (/^[0-9]$/.test(normalizedKey)) {
    if (replaceOnFirstDigit) {
      const isZero = normalizedKey === "0";
      return {
        handled: true,
        nextValue: isZero
          ? pendingNegative
            ? "-0.000"
            : "0.000"
          : formatDigitsToWeight(normalizedKey, pendingNegative),
        nextReplaceOnFirstDigit: false,
        nextPendingNegative: isZero ? pendingNegative : false,
      };
    }
    const { negative, digits } = parseWeightToDigits(value);
    const combined = digits + normalizedKey;
    const allZero = combined.replace(/^0+/, "") === "";
    const useNegative = negative || (!digits && pendingNegative);
    const nextValue = allZero
      ? useNegative
        ? "-0.000"
        : "0.000"
      : formatDigitsToWeight(combined, useNegative);
    return {
      handled: true,
      nextValue,
      nextReplaceOnFirstDigit: false,
      nextPendingNegative: allZero ? useNegative : false,
    };
  }

  if (normalizedKey === "Backspace") {
    const { negative, digits } = parseWeightToDigits(value);
    const nextValue =
      digits.length <= 1 ? "" : formatDigitsToWeight(digits.slice(0, -1), negative);
    return {
      handled: true,
      nextValue,
      nextReplaceOnFirstDigit: false,
      nextPendingNegative: false,
    };
  }

  if (normalizedKey === "Delete") {
    return {
      handled: true,
      nextValue: "",
      nextReplaceOnFirstDigit: false,
      nextPendingNegative: false,
    };
  }

  if (normalizedKey === "-") {
    if (!allowNegative) {
      return {
        handled: true,
        nextValue: value,
        nextReplaceOnFirstDigit: replaceOnFirstDigit,
        nextPendingNegative: false,
      };
    }
    const { negative, digits } = parseWeightToDigits(value);
    if (!digits || replaceOnFirstDigit) {
      // Nothing typed yet (or box about to be overwritten): show "-0.000" right
      // inside the input so the minus sign is immediately visible, and apply "-"
      // to the next digits typed (e.g. - 5 0 0 => -0.500).
      const nextPending = !pendingNegative;
      return {
        handled: true,
        nextValue: nextPending ? "-0.000" : "0.000",
        nextReplaceOnFirstDigit: true,
        nextPendingNegative: nextPending,
      };
    }
    return {
      handled: true,
      nextValue: formatDigitsToWeight(digits, !negative),
      nextReplaceOnFirstDigit: false,
      nextPendingNegative: false,
    };
  }

  if (normalizedKey === "+") {
    const { negative, digits } = parseWeightToDigits(value);
    return {
      handled: true,
      nextValue:
        negative && digits
          ? formatDigitsToWeight(digits, false)
          : pendingNegative
          ? "0.000"
          : value,
      nextReplaceOnFirstDigit: replaceOnFirstDigit,
      nextPendingNegative: false,
    };
  }

  if (normalizedKey === "." || normalizedKey === ",") {
    return {
      handled: true,
      nextValue: value,
      nextReplaceOnFirstDigit: replaceOnFirstDigit,
      nextPendingNegative: pendingNegative,
    };
  }

  return {
    handled: false,
    nextValue: value,
    nextReplaceOnFirstDigit: replaceOnFirstDigit,
    nextPendingNegative: pendingNegative,
  };
}

export function parsePastedWeight(
  text: string,
  allowNegative: boolean
): string | null {
  const cleaned = text.trim().replace(/,/g, "").replace(/\s*g$/i, "").trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  if (!allowNegative && num < 0) return null;
  return num.toFixed(3);
}

export function setReactControlledInputValue(
  el: HTMLInputElement,
  nextValue: string
): void {
  const prevValue = el.value;
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  if (setter) {
    setter.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  const tracker = (
    el as HTMLInputElement & { _valueTracker?: { setValue: (v: string) => void } }
  )._valueTracker;
  if (tracker) {
    tracker.setValue(prevValue);
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

export function formatWeightUnitHint(
  value: string,
  pendingNegative = false
): string {
  const { negative, digits } = parseWeightToDigits(value);
  if (pendingNegative && !digits) {
    return "Minus (-) active — type digits (e.g. 500 → -500 mg)";
  }
  if (!value.trim()) {
    return "No-dot mode: 5 → 5 mg • 500 → 500 mg • 5000 → 5 g";
  }
  if (!digits) {
    return "= 0 g";
  }
  const totalMg = Number(digits);
  if (!Number.isFinite(totalMg) || totalMg === 0) {
    return "= 0 g";
  }
  const grams = Math.floor(totalMg / 1000);
  const mg = totalMg % 1000;
  const sign = negative ? "-" : "";
  if (grams === 0) {
    const padded = String(mg).padStart(3, "0");
    return `= ${sign}${mg} mg (${sign}0.${padded} g)`;
  }
  if (mg === 0) {
    return `= ${sign}${grams} g`;
  }
  return `= ${sign}${grams} g ${mg} mg`;
}
