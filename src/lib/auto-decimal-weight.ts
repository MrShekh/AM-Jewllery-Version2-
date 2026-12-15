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
  },
  key: string
): {
  handled: boolean;
  nextValue: string;
  nextReplaceOnFirstDigit: boolean;
} {
  const { value, replaceOnFirstDigit, allowNegative } = params;

  if (/^[0-9]$/.test(key)) {
    if (replaceOnFirstDigit) {
      return {
        handled: true,
        nextValue: key === "0" ? "0.000" : formatDigitsToWeight(key, false),
        nextReplaceOnFirstDigit: false,
      };
    }
    const { negative, digits } = parseWeightToDigits(value);
    const combined = digits + key;
    const nextValue =
      combined.replace(/^0+/, "") === ""
        ? "0.000"
        : formatDigitsToWeight(combined, negative);
    return {
      handled: true,
      nextValue,
      nextReplaceOnFirstDigit: false,
    };
  }

  if (key === "Backspace") {
    const { negative, digits } = parseWeightToDigits(value);
    const nextValue =
      digits.length <= 1 ? "" : formatDigitsToWeight(digits.slice(0, -1), negative);
    return {
      handled: true,
      nextValue,
      nextReplaceOnFirstDigit: false,
    };
  }

  if (key === "Delete") {
    return {
      handled: true,
      nextValue: "",
      nextReplaceOnFirstDigit: false,
    };
  }

  if (key === "-") {
    if (!allowNegative) {
      return {
        handled: true,
        nextValue: value,
        nextReplaceOnFirstDigit: replaceOnFirstDigit,
      };
    }
    const { negative, digits } = parseWeightToDigits(value);
    if (!digits) {
      return {
        handled: true,
        nextValue: value,
        nextReplaceOnFirstDigit: replaceOnFirstDigit,
      };
    }
    return {
      handled: true,
      nextValue: formatDigitsToWeight(digits, !negative),
      nextReplaceOnFirstDigit: false,
    };
  }

  if (key === "+") {
    const { negative, digits } = parseWeightToDigits(value);
    return {
      handled: true,
      nextValue: negative && digits ? formatDigitsToWeight(digits, false) : value,
      nextReplaceOnFirstDigit: false,
    };
  }

  if (key === "." || key === ",") {
    return {
      handled: true,
      nextValue: value,
      nextReplaceOnFirstDigit: replaceOnFirstDigit,
    };
  }

  return {
    handled: false,
    nextValue: value,
    nextReplaceOnFirstDigit: replaceOnFirstDigit,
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

export function formatWeightUnitHint(value: string): string {
  if (!value.trim()) {
    return "No-dot mode: 5 → 5 mg • 500 → 500 mg • 5000 → 5 g";
  }
  const { negative, digits } = parseWeightToDigits(value);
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
