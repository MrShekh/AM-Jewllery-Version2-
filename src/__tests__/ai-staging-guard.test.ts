import { describe, expect, it } from "vitest";
import {
  evaluateOutboundTarget,
  loadAiGuardConfig,
  normalizeIndianPhone,
} from "../lib/ai-assistant/staging-guard";

describe("AI Assistant Staging Guard (Two-Number Whitelist)", () => {
  it("normalizes Indian phone formats consistently to +91XXXXXXXXXX", () => {
    expect(normalizeIndianPhone("9876543210")).toBe("+919876543210");
    expect(normalizeIndianPhone("09876543210")).toBe("+919876543210");
    expect(normalizeIndianPhone("+91 98765-43210")).toBe("+919876543210");
    expect(normalizeIndianPhone("919876543210")).toBe("+919876543210");
    expect(normalizeIndianPhone("12345")).toBeNull();
    expect(normalizeIndianPhone("")).toBeNull();
  });

  it("blocks everything when AI_ASSISTANT_ENABLED is not true", () => {
    const cfg = loadAiGuardConfig({
      AI_ASSISTANT_ENABLED: "false",
      AI_SANDBOX_MODE: "true",
      AI_TEST_ADMIN_PHONE: "9876543210",
      AI_TEST_CUSTOMER_PHONE: "9123456789",
    });
    const res = evaluateOutboundTarget("9123456789", "CUSTOMER", cfg);
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain("disabled");
  });

  it("allows ONLY the whitelisted Customer and Admin test numbers in sandbox mode", () => {
    const cfg = loadAiGuardConfig({
      AI_ASSISTANT_ENABLED: "true",
      AI_SANDBOX_MODE: "true",
      AI_TEST_ADMIN_PHONE: "9876543210",
      AI_TEST_CUSTOMER_PHONE: "9123456789",
    });

    // Whitelisted customer test number -> ALLOWED for CUSTOMER role
    const custOk = evaluateOutboundTarget("+91 91234 56789", "CUSTOMER", cfg);
    expect(custOk.allowed).toBe(true);
    expect(custOk.resolvedPhone).toBe("+919123456789");
    expect(custOk.matchedRole).toBe("CUSTOMER");

    // Whitelisted admin test number -> ALLOWED for ADMIN role
    const adminOk = evaluateOutboundTarget("9876543210", "ADMIN", cfg);
    expect(adminOk.allowed).toBe(true);
    expect(adminOk.resolvedPhone).toBe("+919876543210");
    expect(adminOk.matchedRole).toBe("ADMIN");

    // Real customer number -> STRICTLY BLOCKED
    const realCustBlocked = evaluateOutboundTarget("9988776655", "CUSTOMER", cfg);
    expect(realCustBlocked.allowed).toBe(false);
    expect(realCustBlocked.reason).toContain("Sandbox blocked");

    // Role mismatch (calling admin phone as customer) -> STRICTLY BLOCKED
    const roleMismatch = evaluateOutboundTarget("9876543210", "CUSTOMER", cfg);
    expect(roleMismatch.allowed).toBe(false);
  });
});
