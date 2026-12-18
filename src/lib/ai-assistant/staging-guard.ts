/**
 * Staging Safety Guard for AM Jewellery AI Voice & WhatsApp Assistant.
 *
 * When AI_SANDBOX_MODE is enabled (default: true unless explicitly set to "false"),
 * outbound calls and WhatsApp messages are STRICTLY restricted to the two
 * whitelisted test numbers:
 *   - AI_TEST_ADMIN_PHONE    (your Admin / Owner test phone)
 *   - AI_TEST_CUSTOMER_PHONE (your Customer test phone)
 *
 * This guarantees staging tests can NEVER accidentally dial or message a real
 * AM Jewellery customer, karigar, or owner.
 */

export type AiRecipientRole = "ADMIN" | "CUSTOMER";

export interface AiGuardConfig {
  enabled: boolean;
  sandboxMode: boolean;
  testAdminPhone: string | null;
  testCustomerPhone: string | null;
}

export interface AiOutboundDecision {
  allowed: boolean;
  resolvedPhone: string | null;
  matchedRole: AiRecipientRole | "PRODUCTION" | null;
  reason: string;
}

/**
 * Normalizes an Indian phone number to E.164 format (+91XXXXXXXXXX).
 * Returns null if the number does not contain a valid 10-digit Indian mobile
 * or valid international E.164 sequence.
 */
export function normalizeIndianPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `+91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith("0") && /^0[6-9]\d{9}$/.test(digits)) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith("91") && /^91[6-9]\d{9}$/.test(digits)) {
    return `+${digits}`;
  }
  if (trimmed.startsWith("+") && digits.length >= 10 && digits.length <= 15) {
    return `+${digits}`;
  }
  return null;
}

export function loadAiGuardConfig(
  env: Record<string, string | undefined> = process.env
): AiGuardConfig {
  const enabled = env.AI_ASSISTANT_ENABLED === "true";
  // Safe-by-default: sandbox mode stays ON unless explicitly disabled for production
  const sandboxMode = env.AI_SANDBOX_MODE !== "false";
  return {
    enabled,
    sandboxMode,
    testAdminPhone: normalizeIndianPhone(env.AI_TEST_ADMIN_PHONE),
    testCustomerPhone: normalizeIndianPhone(env.AI_TEST_CUSTOMER_PHONE),
  };
}

/**
 * Evaluates whether an outbound AI voice call or WhatsApp message is permitted.
 * In sandbox mode, ONLY the two configured test numbers are allowed.
 */
export function evaluateOutboundTarget(
  targetPhoneRaw: string | null | undefined,
  expectedRole: AiRecipientRole,
  config: AiGuardConfig = loadAiGuardConfig()
): AiOutboundDecision {
  if (!config.enabled) {
    return {
      allowed: false,
      resolvedPhone: null,
      matchedRole: null,
      reason: "AI Assistant is disabled (set AI_ASSISTANT_ENABLED=true in staging env).",
    };
  }

  const normalized = normalizeIndianPhone(targetPhoneRaw);
  if (!normalized) {
    return {
      allowed: false,
      resolvedPhone: null,
      matchedRole: null,
      reason: "Invalid or missing phone number.",
    };
  }

  if (!config.sandboxMode) {
    return {
      allowed: true,
      resolvedPhone: normalized,
      matchedRole: "PRODUCTION",
      reason: "Production mode active.",
    };
  }

  // Sandbox mode: STRICT 2-number whitelist
  if (expectedRole === "ADMIN") {
    if (!config.testAdminPhone) {
      return {
        allowed: false,
        resolvedPhone: null,
        matchedRole: null,
        reason: "Sandbox blocked: AI_TEST_ADMIN_PHONE is not configured.",
      };
    }
    if (normalized !== config.testAdminPhone) {
      return {
        allowed: false,
        resolvedPhone: null,
        matchedRole: null,
        reason: `Sandbox blocked: ${normalized} is not the whitelisted Admin test number.`,
      };
    }
    return {
      allowed: true,
      resolvedPhone: normalized,
      matchedRole: "ADMIN",
      reason: "Allowed (whitelisted Staging Admin test number).",
    };
  }

  // expectedRole === "CUSTOMER"
  if (!config.testCustomerPhone) {
    return {
      allowed: false,
      resolvedPhone: null,
      matchedRole: null,
      reason: "Sandbox blocked: AI_TEST_CUSTOMER_PHONE is not configured.",
    };
  }
  if (normalized !== config.testCustomerPhone) {
    return {
      allowed: false,
      resolvedPhone: null,
      matchedRole: null,
      reason: `Sandbox blocked: ${normalized} is not the whitelisted Customer test number.`,
    };
  }
  return {
    allowed: true,
    resolvedPhone: normalized,
    matchedRole: "CUSTOMER",
    reason: "Allowed (whitelisted Staging Customer test number).",
  };
}
