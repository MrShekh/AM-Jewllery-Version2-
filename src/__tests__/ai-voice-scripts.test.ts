import { describe, expect, it } from "vitest";
import {
  buildCallPlan,
  formatNightlyOwnerBriefing,
} from "../lib/ai-assistant/voice-scripts";

describe("AM Jewellery Multilingual AI Voice & Briefing Engine", () => {
  it("generates Gujarati, Hindi, Hinglish, English, and Bengali call scripts cleanly", () => {
    const gu = buildCallPlan({
      purpose: "ORDER_CONFIRMATION",
      language: "GUJARATI",
      customerName: "Patel Jewellers",
      orderName: "22K Chain",
      karatLabel: "22K (92%)",
      targetWeight: "25.000",
    });
    expect(gu.bcp47).toBe("gu-IN");
    expect(gu.openingLine).toContain("નમસ્તે");
    expect(gu.ownerAlertBengali).toContain("নতুন অর্ডার কনফার্ম");

    const hi = buildCallPlan({
      purpose: "DELIVERY_READY",
      language: "HINDI",
      customerName: "CN Jewellars",
      bagNumber: "522",
      orderName: "Chain",
    });
    expect(hi.bcp47).toBe("hi-IN");
    expect(hi.openingLine).toContain("Bag #522");

    const bn = buildCallPlan({
      purpose: "PAYMENT_REMINDER",
      language: "BENGALI",
      customerName: "Shekh Jewellers",
      pendingFineGrams: "26.205",
    });
    expect(bn.bcp47).toBe("bn-IN");
    expect(bn.openingLine).toContain("নমস্কার");
    expect(bn.openingLine).toContain("26.205g");

    const hinglish = buildCallPlan({
      purpose: "ORDER_CONFIRMATION",
      language: "HINGLISH",
      customerName: "Maruti Jewellers",
      orderName: "Bangle",
    });
    expect(hinglish.openingLine).toContain("AM Jewellery");
    expect(hinglish.systemPrompt).toContain("Gujarati, Hindi, Hinglish, Bengali, or English");
  });

  it("formats Nightly Owner Briefing in both Bengali (Owner default) and English", () => {
    const res = formatNightlyOwnerBriefing({
      dateLabelIst: "18 Dec 2026",
      appOrdersToday: 7,
      whatsappOrdersToday: 4,
      newBagsCreatedToday: 11,
      newBagsWeightGrams: "142.500",
      completedBagsToday: 8,
      deliveredBagsToday: 6,
      billsCreatedToday: 3,
      totalBilledFineGrams: "95.250",
      goldReceivedFineGrams: "80.000",
      pendingOverdueCustomers: 5,
    });

    expect(res.bengaliMessage).toContain("রাতের ডেইলি রিপোর্ট");
    expect(res.bengaliMessage).toContain("142.500 g");
    expect(res.bengaliMessage).toContain("80.000 g");
    expect(res.englishMessage).toContain("App Orders: 7");
    expect(res.englishMessage).toContain("WhatsApp Orders: 4");
  });
});
