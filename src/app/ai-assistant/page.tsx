"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell, AppShellUser } from "@/components/AppShell";
import { fetchActorCached, getCachedActor } from "@/lib/client-cache";
import {
  AI_LANGUAGES,
  AiCallPurpose,
  AiLanguageCode,
} from "@/lib/ai-assistant/voice-scripts";

interface AiAssistantData {
  ok: boolean;
  config: {
    enabled: boolean;
    sandboxMode: boolean;
    testAdminPhone: string;
    testCustomerPhone: string;
    ownerLanguage: AiLanguageCode;
    defaultCustomerLanguage: AiLanguageCode;
    bolnaConfigured?: boolean;
    bolnaAgentId?: string;
  };
  nightlyBriefing: {
    dateLabelIst: string;
    appOrdersToday: number;
    whatsappOrdersToday: number;
    newBagsCreatedToday: number;
    newBagsWeightGrams: string;
    completedBagsToday: number;
    deliveredBagsToday: number;
    billsCreatedToday: number;
    totalBilledFineGrams: string;
    goldReceivedFineGrams: string;
    pendingOverdueCustomers: number;
    bengaliMessage: string;
    englishMessage: string;
  };
  queues: {
    orderConfirmations: Array<{
      requestId: string;
      requestNumber: string;
      customerId: string;
      customerName: string;
      customerPhone: string | null;
      orderName: string;
      karatLabel: string;
      targetWeight: string;
      size: string;
      dueDate: string;
      status: string;
    }>;
    deliveryReady: Array<{
      orderId: string;
      bagNumber: string;
      customerId: string;
      customerName: string;
      customerPhone: string | null;
      orderName: string;
      karatLabel: string;
      finishedGrossWeight: string;
    }>;
    paymentReminders: Array<{
      customerId: string;
      customerName: string;
      phone: string | null;
      pendingFineGrams: string;
      pendingCashRupees: string;
      billCount: number;
    }>;
  };
  callLogs: Array<{
    id: string;
    createdAt: string;
    purpose: AiCallPurpose;
    recipientRole: "ADMIN" | "CUSTOMER";
    targetPhone: string;
    customerName: string;
    language: AiLanguageCode;
    status: string;
    reason: string;
    openingLine: string;
    ownerAlertBengali: string;
    bagNumber?: string | null;
    orderName?: string | null;
  }>;
  bolnaExecutions?: Array<{
    executionId: string;
    status: string;
    createdAt: string;
    durationSec: number;
    toNumber: string;
    transcript: string;
    summary: string | null;
    extractedData: Record<string, unknown> | null;
    recordingUrl: string | null;
  }>;
  purities?: Array<{
    id: string;
    displayLabel: string;
    karatLabel: string;
    touchPercent: number;
  }>;
  customers?: Array<{
    id: string;
    name: string;
    customerCode: string;
    phone: string | null;
  }>;
  error?: string;
}

export default function AiAssistantStagingPage() {
  const router = useRouter();
  const [actor, setActor] = useState<AppShellUser | null>(() => getCachedActor());
  const [data, setData] = useState<AiAssistantData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<
    "SANDBOX" | "QUEUES" | "NIGHTLY" | "LOGS"
  >("SANDBOX");

  // Sandbox config form
  const [testAdminPhone, setTestAdminPhone] = useState("");
  const [testCustomerPhone, setTestCustomerPhone] = useState("");
  const [ownerLanguage, setOwnerLanguage] = useState<AiLanguageCode>("BENGALI");
  const [defaultCustomerLanguage, setDefaultCustomerLanguage] =
    useState<AiLanguageCode>("AUTO");
  const [enabled, setEnabled] = useState(true);

  // Simulator form
  const [simPurpose, setSimPurpose] =
    useState<AiCallPurpose>("ORDER_CONFIRMATION");
  const [simLanguage, setSimLanguage] = useState<AiLanguageCode>("GUJARATI");
  const [simPhone, setSimPhone] = useState("");
  const [simCustomerName, setSimCustomerName] = useState("Test Jewellers");
  const [simOrderName, setSimOrderName] = useState("22K Handmade Chain");
  const [simBagNumber, setSimBagNumber] = useState("TEST-01");
  const [simKarat, setSimKarat] = useState("22K (92%)");
  const [simWeight, setSimWeight] = useState("25.000");
  const [simFineDue, setSimFineDue] = useState("15.500");

  const [lastSimResult, setLastSimResult] = useState<{
    ok: boolean;
    blocked?: boolean;
    error?: string;
    plan?: {
      language: AiLanguageCode;
      bcp47: string;
      openingLine: string;
      systemPrompt: string;
      ownerAlertBengali: string;
    };
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Draft Bag creation modal/inline state from a completed live Bolna call
  const [draftForExecId, setDraftForExecId] = useState<string | null>(null);
  const [draftBagNo, setDraftBagNo] = useState("AI-101");
  const [draftCustomerId, setDraftCustomerId] = useState("");
  const [draftPurityId, setDraftPurityId] = useState("");
  const [draftOrderName, setDraftOrderName] = useState("Handmade Chain");
  const [draftWeight, setDraftWeight] = useState("25.000");
  const [draftNotes, setDraftNotes] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resolved = await fetchActorCached();
      if (!resolved) {
        router.push("/login?redirect=/ai-assistant");
        return;
      }
      setActor(resolved);
      const res = await fetch("/api/ai-assistant", { cache: "no-store" });
      const json = (await res.json()) as AiAssistantData;
      if (!res.ok || !json.ok) {
        setError(json.error || "Failed to load AI Assistant staging workspace");
      } else {
        setData(json);
        setTestAdminPhone(json.config.testAdminPhone || "");
        setTestCustomerPhone(json.config.testCustomerPhone || "");
        setOwnerLanguage(json.config.ownerLanguage || "BENGALI");
        setDefaultCustomerLanguage(
          json.config.defaultCustomerLanguage || "AUTO"
        );
        setEnabled(json.config.enabled);
        setSimPhone((prev) => prev || json.config.testCustomerPhone || "");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load AI Assistant"
      );
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch("/api/ai-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SAVE_SANDBOX_CONFIG",
          testAdminPhone,
          testCustomerPhone,
          ownerLanguage,
          defaultCustomerLanguage,
          enabled,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || "Failed to save sandbox config");
      } else {
        setFeedback(
          "Saved 2-number staging whitelist & language preferences cleanly!"
        );
        if (json.config?.testCustomerPhone) {
          setSimPhone(json.config.testCustomerPhone);
        }
        await loadData();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const runSimulatedCall = async (payload: {
    action?: "SIMULATE_CALL" | "SEND_TEST_NIGHTLY_BRIEFING" | "CALL_LIVE_BOLNA";
    purpose: AiCallPurpose;
    language: AiLanguageCode;
    targetPhone: string;
    customerName: string;
    orderName?: string;
    bagNumber?: string;
    karatLabel?: string;
    targetWeight?: string;
    pendingFineGrams?: string;
  }) => {
    setSaving(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch("/api/ai-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: payload.action || "SIMULATE_CALL",
          ...payload,
        }),
      });
      const json = await res.json();
      setLastSimResult(json);
      if (!res.ok || !json.ok) {
        setError(json.error || "Blocked by Staging Sandbox Guard");
      } else if (payload.action === "CALL_LIVE_BOLNA") {
        setFeedback(
          `📞 Live Bolna AI call ringing ${json.decision?.resolvedPhone}! Pick up your phone to talk to the AM Jewellery Assistant.`
        );
      } else {
        setFeedback(
          `Simulated ${payload.purpose} in ${payload.language} -> ${json.decision?.resolvedPhone} (Logged in Call Audit)`
        );
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Call failed");
    } finally {
      setSaving(false);
    }
  };

  const openDraftBagForm = (
    exec: NonNullable<AiAssistantData["bolnaExecutions"]>[number]
  ) => {
    const ext = exec.extractedData || {};
    const combinedText = `${JSON.stringify(ext)} ${exec.transcript}`.toLowerCase();
    // Auto-match requested karat (e.g., "75", "18k", "76", "92", "22k")
    const puritiesList = data?.purities || [];
    let matchedPurity = puritiesList[0]?.id || "";
    const reqKaratStr = String(ext.requested_karat || "").toLowerCase();
    const matchText = reqKaratStr || combinedText;
    if (matchText.includes("76")) {
      matchedPurity =
        puritiesList.find((p) => p.touchPercent === 76)?.id || matchedPurity;
    } else if (matchText.includes("75") || matchText.includes("18k") || matchText.includes("seventy five")) {
      matchedPurity =
        puritiesList.find(
          (p) => p.touchPercent === 75 && p.displayLabel.toLowerCase().includes("18k")
        )?.id ||
        puritiesList.find((p) => p.touchPercent === 75)?.id ||
        matchedPurity;
    } else if (matchText.includes("92") || matchText.includes("22k")) {
      matchedPurity =
        puritiesList.find((p) => p.touchPercent === 92)?.id || matchedPurity;
    }

    setDraftForExecId(exec.executionId);
    setDraftBagNo(`AI-${String(Math.floor(100 + Math.random() * 899))}`);
    setDraftCustomerId(data?.customers?.[0]?.id || "");
    setDraftPurityId(matchedPurity);
    setDraftOrderName("AI Confirmed Order");
    setDraftWeight(String(ext.requested_weight_grams || "25.000"));
    setDraftNotes(
      String(
        ext.changes_requested ||
          exec.summary ||
          "Confirmed on live Bolna AI call"
      )
    );
  };

  const handleCreateDraftBag = async () => {
    if (!draftForExecId) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/ai-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_DRAFT_BAG_FROM_CALL",
          executionId: draftForExecId,
          bagNumber: draftBagNo,
          customerId: draftCustomerId,
          purityId: draftPurityId,
          orderName: draftOrderName,
          targetWeight: draftWeight,
          notes: draftNotes,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || "Failed to create Draft Bag");
      } else {
        setFeedback(
          `✅ Created Draft Bag #${json.bagNumber} in Staging ERP (0g gold deducted — ready in Orders)! Owner Alert: ${json.ownerAlertBengali}`
        );
        setDraftForExecId(null);
        await loadData();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create bag");
    } finally {
      setSaving(false);
    }
  };

  const speakPreview = (text: string, bcp47: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = bcp47;
    utter.rate = 0.96;
    window.speechSynthesis.speak(utter);
  };

  if (!actor) {
    return (
      <div className="p-6 text-xs text-slate-600">
        Loading AI Assistant Staging Console...
      </div>
    );
  }

  return (
    <AppShell actor={actor}>
      <div className="space-y-4">
        {/* Sandbox Safety Banner */}
        <div className="p-3 bg-amber-50 border border-amber-300 rounded-xs flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-amber-950 flex items-center gap-2">
              <span className="px-1.5 py-0.5 text-[10px] bg-amber-600 text-white rounded-xs uppercase">
                Staging Sandbox
              </span>
              AM Jewellery AI Voice &amp; WhatsApp Assistant (Branch: feat/ai-voice-assistant)
            </div>
            <div className="text-[11px] text-amber-900 mt-0.5">
              2-Number Whitelist Active • Owner Language: <strong>Bengali (বাংলা)</strong> • Customer Languages: <strong>Gujarati / Hindi / Hinglish / English (Auto-Switch)</strong> • Zero Auto-Stock Changes.
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            {(
              [
                ["SANDBOX", "1. 2-Number Sandbox & Voice Test"],
                ["QUEUES", "2. Live Call Queues"],
                ["NIGHTLY", "3. Nightly Owner Report (বাংলা)"],
                ["LOGS", `4. Live Calls & Create Bag (${(data?.bolnaExecutions?.length ?? 0) + (data?.callLogs.length ?? 0)})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`px-2.5 py-1.5 rounded-xs font-semibold border cursor-pointer ${
                  activeTab === key
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-300 text-red-900 text-xs font-medium rounded-xs">
            {error}
          </div>
        )}
        {feedback && (
          <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-medium rounded-xs">
            {feedback}
          </div>
        )}

        {loading && !data ? (
          <div className="p-6 bg-white border border-slate-200 rounded-xs text-xs text-slate-500">
            Loading AI Assistant staging workspace...
          </div>
        ) : data ? (
          <>
            {/* TAB 1: 2-NUMBER SANDBOX & VOICE SIMULATOR */}
            {activeTab === "SANDBOX" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <form
                  onSubmit={handleSaveConfig}
                  className="bg-white border border-slate-200 rounded-xs p-4 space-y-3 text-xs"
                >
                  <div className="border-b border-slate-200 pb-2">
                    <h2 className="text-sm font-bold text-slate-900">
                      Two-Number Test Whitelist &amp; Language Setup
                    </h2>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      In Staging Sandbox mode, the AI can ONLY dial or message these 2 numbers. Every real customer number is strictly blocked.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Phone #1 — Test Admin / Owner
                      </label>
                      <input
                        type="text"
                        value={testAdminPhone}
                        onChange={(e) => setTestAdminPhone(e.target.value)}
                        placeholder="+91 98XXXXXXXX"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Phone #2 — Test Customer
                      </label>
                      <input
                        type="text"
                        value={testCustomerPhone}
                        onChange={(e) => setTestCustomerPhone(e.target.value)}
                        placeholder="+91 98YYYYYYYY"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Owner Default Language
                      </label>
                      <select
                        value={ownerLanguage}
                        onChange={(e) =>
                          setOwnerLanguage(e.target.value as AiLanguageCode)
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs bg-white"
                      >
                        {AI_LANGUAGES.map((l) => (
                          <option key={l.code} value={l.code}>
                            {l.label} — {l.nativeLabel}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Customer Default Language
                      </label>
                      <select
                        value={defaultCustomerLanguage}
                        onChange={(e) =>
                          setDefaultCustomerLanguage(
                            e.target.value as AiLanguageCode
                          )
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs bg-white"
                      >
                        {AI_LANGUAGES.map((l) => (
                          <option key={l.code} value={l.code}>
                            {l.label} — {l.nativeLabel}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                    />
                    <span className="font-semibold text-slate-800">
                      Enable AI Assistant in Staging Sandbox
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-1.5 bg-blue-700 hover:bg-blue-800 text-white font-semibold rounded-xs cursor-pointer disabled:opacity-60"
                  >
                    {saving ? "Saving..." : "Save 2-Number Whitelist"}
                  </button>
                </form>

                <div className="bg-white border border-slate-200 rounded-xs p-4 space-y-3 text-xs">
                  <div className="border-b border-slate-200 pb-2">
                    <h2 className="text-sm font-bold text-slate-900">
                      Phase 1 Voice &amp; Whitelist Simulator (₹0 Cost)
                    </h2>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Test your whitelisted Phone #2 (or enter any other number to verify the Sandbox Guard blocks it!).
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Call Purpose
                      </label>
                      <select
                        value={simPurpose}
                        onChange={(e) =>
                          setSimPurpose(e.target.value as AiCallPurpose)
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs bg-white"
                      >
                        <option value="ORDER_CONFIRMATION">
                          1. Order Confirmation Call
                        </option>
                        <option value="DELIVERY_READY">
                          2. Order Ready &amp; Delivery Call
                        </option>
                        <option value="PAYMENT_REMINDER">
                          3. Polite Payment Follow-Up Call
                        </option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Customer Spoken Language
                      </label>
                      <select
                        value={simLanguage}
                        onChange={(e) =>
                          setSimLanguage(e.target.value as AiLanguageCode)
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs bg-white"
                      >
                        <option value="GUJARATI">Gujarati (ગુજરાતી)</option>
                        <option value="HINDI">Hindi (हिंदी)</option>
                        <option value="HINGLISH">Hinglish (Natural Mix)</option>
                        <option value="ENGLISH">English (Indian)</option>
                        <option value="BENGALI">Bengali (বাংলা)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Target Phone (Must match Phone #2)
                      </label>
                      <input
                        type="text"
                        value={simPhone}
                        onChange={(e) => setSimPhone(e.target.value)}
                        placeholder="+91 98YYYYYYYY"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Customer Name
                      </label>
                      <input
                        type="text"
                        value={simCustomerName}
                        onChange={(e) => setSimCustomerName(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Item / Order Name
                      </label>
                      <input
                        type="text"
                        value={simOrderName}
                        onChange={(e) => setSimOrderName(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          Bag #
                        </label>
                        <input
                          type="text"
                          value={simBagNumber}
                          onChange={(e) => setSimBagNumber(e.target.value)}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          {simPurpose === "PAYMENT_REMINDER"
                            ? "Due Fine (g)"
                            : "Target Wt (g)"}
                        </label>
                        <input
                          type="text"
                          value={
                            simPurpose === "PAYMENT_REMINDER"
                              ? simFineDue
                              : simWeight
                          }
                          onChange={(e) =>
                            simPurpose === "PAYMENT_REMINDER"
                              ? setSimFineDue(e.target.value)
                              : setSimWeight(e.target.value)
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded-xs font-mono"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {data.config.bolnaConfigured && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void runSimulatedCall({
                            action: "CALL_LIVE_BOLNA",
                            purpose: simPurpose,
                            language: simLanguage,
                            targetPhone: simPhone,
                            customerName: simCustomerName,
                            orderName: simOrderName,
                            bagNumber: simBagNumber,
                            karatLabel: simKarat,
                            targetWeight: simWeight,
                            pendingFineGrams: simFineDue,
                          })
                        }
                        className="px-4 py-1.5 bg-blue-700 hover:bg-blue-800 text-white font-semibold rounded-xs cursor-pointer disabled:opacity-60"
                      >
                        📞 Place Live Phone Call (Bolna AI)
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        void runSimulatedCall({
                          purpose: simPurpose,
                          language: simLanguage,
                          targetPhone: simPhone,
                          customerName: simCustomerName,
                          orderName: simOrderName,
                          bagNumber: simBagNumber,
                          karatLabel: simKarat,
                          targetWeight: simWeight,
                          pendingFineGrams: simFineDue,
                        })
                      }
                      className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xs cursor-pointer disabled:opacity-60"
                    >
                      Run Browser Simulation
                    </button>
                    {lastSimResult?.plan && (
                      <button
                        type="button"
                        onClick={() =>
                          speakPreview(
                            lastSimResult.plan!.openingLine,
                            lastSimResult.plan!.bcp47
                          )
                        }
                        className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-xs cursor-pointer"
                      >
                        🔊 Play Browser Voice Preview
                      </button>
                    )}
                  </div>

                  {lastSimResult?.plan && (
                    <div className="mt-2 p-3 bg-slate-50 border border-slate-200 rounded-xs space-y-2">
                      <div>
                        <div className="text-[10px] font-bold uppercase text-slate-500">
                          AI Customer Opening Line ({lastSimResult.plan.language})
                        </div>
                        <div className="text-xs font-medium text-slate-900 mt-0.5">
                          {lastSimResult.plan.openingLine}
                        </div>
                      </div>
                      <div className="border-t border-slate-200 pt-2">
                        <div className="text-[10px] font-bold uppercase text-emerald-700">
                          Instant Alert to Owner Phone #1 (বাংলা / Bengali)
                        </div>
                        <div className="text-xs font-medium text-emerald-950 mt-0.5">
                          {lastSimResult.plan.ownerAlertBengali}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: LIVE CALL QUEUES */}
            {activeTab === "QUEUES" && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
                <div className="bg-white border border-slate-200 rounded-xs p-3 space-y-2">
                  <h3 className="font-bold text-slate-900 border-b border-slate-200 pb-1.5">
                    1. App Order Confirmations ({data.queues.orderConfirmations.length})
                  </h3>
                  {data.queues.orderConfirmations.length === 0 ? (
                    <p className="text-slate-500">No pending app order requests.</p>
                  ) : (
                    data.queues.orderConfirmations.map((r) => (
                      <div
                        key={r.requestId}
                        className="p-2 border border-slate-200 rounded-xs space-y-1 bg-slate-50"
                      >
                        <div className="font-bold text-slate-900">
                          {r.requestNumber} • {r.customerName}
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {r.karatLabel} {r.orderName}
                          {r.targetWeight ? ` • ${r.targetWeight}g` : ""}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void runSimulatedCall({
                              purpose: "ORDER_CONFIRMATION",
                              language: simLanguage,
                              targetPhone: testCustomerPhone,
                              customerName: r.customerName,
                              orderName: r.orderName,
                              karatLabel: r.karatLabel,
                              targetWeight: r.targetWeight,
                            })
                          }
                          className="px-2 py-1 text-[11px] font-semibold bg-blue-700 text-white rounded-xs cursor-pointer"
                        >
                          Simulate Call → Phone #2
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-xs p-3 space-y-2">
                  <h3 className="font-bold text-slate-900 border-b border-slate-200 pb-1.5">
                    2. Ready for Delivery Calls ({data.queues.deliveryReady.length})
                  </h3>
                  {data.queues.deliveryReady.length === 0 ? (
                    <p className="text-slate-500">No completed bags waiting delivery.</p>
                  ) : (
                    data.queues.deliveryReady.map((o) => (
                      <div
                        key={o.orderId}
                        className="p-2 border border-slate-200 rounded-xs space-y-1 bg-slate-50"
                      >
                        <div className="font-bold text-slate-900">
                          Bag #{o.bagNumber} • {o.customerName}
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {o.karatLabel} {o.orderName}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void runSimulatedCall({
                              purpose: "DELIVERY_READY",
                              language: simLanguage,
                              targetPhone: testCustomerPhone,
                              customerName: o.customerName,
                              orderName: o.orderName,
                              bagNumber: o.bagNumber,
                              karatLabel: o.karatLabel,
                            })
                          }
                          className="px-2 py-1 text-[11px] font-semibold bg-emerald-700 text-white rounded-xs cursor-pointer"
                        >
                          Simulate Delivery Call → Phone #2
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-xs p-3 space-y-2">
                  <h3 className="font-bold text-slate-900 border-b border-slate-200 pb-1.5">
                    3. Payment Follow-Up Queue ({data.queues.paymentReminders.length})
                  </h3>
                  {data.queues.paymentReminders.length === 0 ? (
                    <p className="text-slate-500">No overdue balances.</p>
                  ) : (
                    data.queues.paymentReminders.map((p) => (
                      <div
                        key={p.customerId}
                        className="p-2 border border-slate-200 rounded-xs space-y-1 bg-slate-50"
                      >
                        <div className="font-bold text-slate-900">
                          {p.customerName} ({p.billCount} bills)
                        </div>
                        <div className="text-[11px] font-mono text-amber-800">
                          Due: {p.pendingFineGrams}g fine
                          {Number(p.pendingCashRupees) > 0
                            ? ` • ₹${p.pendingCashRupees}`
                            : ""}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void runSimulatedCall({
                              purpose: "PAYMENT_REMINDER",
                              language: simLanguage,
                              targetPhone: testCustomerPhone,
                              customerName: p.customerName,
                              pendingFineGrams: p.pendingFineGrams,
                            })
                          }
                          className="px-2 py-1 text-[11px] font-semibold bg-amber-600 text-white rounded-xs cursor-pointer"
                        >
                          Approve &amp; Simulate → Phone #2
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: NIGHTLY OWNER BRIEFING (BENGALI + ENGLISH) */}
            {activeTab === "NIGHTLY" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="bg-white border border-emerald-200 rounded-xs p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <h3 className="text-sm font-bold text-emerald-950">
                      Owner Nightly Report — বাংলা (Bengali)
                    </h3>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void navigator.clipboard.writeText(
                            data.nightlyBriefing.bengaliMessage
                          )
                        }
                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xs font-semibold cursor-pointer"
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void runSimulatedCall({
                            action: "SEND_TEST_NIGHTLY_BRIEFING",
                            purpose: "OWNER_NIGHTLY_BRIEFING",
                            language: "BENGALI",
                            targetPhone: testAdminPhone,
                            customerName: "Shekh Nayem (Owner)",
                          })
                        }
                        className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs font-semibold cursor-pointer"
                      >
                        Send Test → Admin Phone #1
                      </button>
                    </div>
                  </div>
                  <pre className="whitespace-pre-wrap font-sans bg-emerald-50/50 border border-emerald-200 p-3 rounded-xs text-xs leading-relaxed text-slate-900">
                    {data.nightlyBriefing.bengaliMessage}
                  </pre>
                </div>

                <div className="bg-white border border-slate-200 rounded-xs p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      Owner Nightly Report — English
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        void navigator.clipboard.writeText(
                          data.nightlyBriefing.englishMessage
                        )
                      }
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xs font-semibold cursor-pointer"
                    >
                      Copy
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap font-sans bg-slate-50 border border-slate-200 p-3 rounded-xs text-xs leading-relaxed text-slate-800">
                    {data.nightlyBriefing.englishMessage}
                  </pre>
                </div>
              </div>
            )}

            {/* TAB 4: LIVE BOLNA CALLS (TRANSCRIPTS + EXTRACTED CHANGES + 1-CLICK BAG) & AUDIT LOG */}
            {activeTab === "LOGS" && (
              <div className="space-y-4 text-xs">
                {/* Live Bolna Call Recordings & Transcripts */}
                <div className="bg-white border border-blue-200 rounded-xs p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Live Bolna AI Calls — Transcripts, Extracted Changes &amp; 1-Click Bag Creation ({data.bolnaExecutions?.length ?? 0})
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Shows every real phone call with full transcript, requested changes (e.g. 22K → 18K 75%), audio recording, and 1-click Draft Bag creation in Staging ERP.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadData()}
                      className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white font-semibold rounded-xs cursor-pointer"
                    >
                      🔄 Sync Live Calls
                    </button>
                  </div>

                  {!data.bolnaExecutions || data.bolnaExecutions.length === 0 ? (
                    <p className="text-slate-500">
                      No live Bolna calls yet. Place a live call in Tab 1, then click Sync Live Calls.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {data.bolnaExecutions.map((exec) => (
                        <div
                          key={exec.executionId}
                          className="p-3 border border-slate-200 rounded-xs bg-slate-50 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-bold text-slate-900">
                              📞 {exec.toNumber || "Verified Phone"} • {exec.durationSec}s
                              <span className="ml-2 text-[10px] font-mono text-slate-500">
                                {exec.executionId.slice(0, 8)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xs uppercase">
                                {exec.status}
                              </span>
                              <button
                                type="button"
                                onClick={() => openDraftBagForm(exec)}
                                className="px-2.5 py-1 text-[11px] font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs cursor-pointer"
                              >
                                🛍️ Create Draft Bag from Call
                              </button>
                            </div>
                          </div>

                          {exec.recordingUrl && (
                            <audio
                              controls
                              src={exec.recordingUrl}
                              className="w-full h-8"
                            />
                          )}

                          {exec.summary && (
                            <div className="p-2 bg-blue-50 border border-blue-200 rounded-xs text-[11px] text-blue-950">
                              <strong>AI Summary:</strong> {exec.summary}
                            </div>
                          )}

                          {exec.extractedData && (
                            <div className="p-2 bg-amber-50 border border-amber-200 rounded-xs text-[11px] text-amber-950 font-mono">
                              <strong>Extracted Changes:</strong>{" "}
                              {JSON.stringify(exec.extractedData)}
                            </div>
                          )}

                          {exec.transcript && (
                            <pre className="whitespace-pre-wrap font-sans bg-white border border-slate-200 p-2.5 rounded-xs text-[11px] leading-relaxed text-slate-800 max-h-48 overflow-y-auto">
                              {exec.transcript}
                            </pre>
                          )}

                          {draftForExecId === exec.executionId && (
                            <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xs space-y-2">
                              <div className="font-bold text-emerald-950">
                                Create Draft Bag in Staging ERP (0g Gold Deducted — Ready to Issue Gold in Orders)
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <div>
                                  <label className="block font-semibold text-slate-700 mb-0.5">
                                    Bag Number
                                  </label>
                                  <input
                                    type="text"
                                    value={draftBagNo}
                                    onChange={(e) => setDraftBagNo(e.target.value)}
                                    className="w-full px-2 py-1 bg-white border border-slate-300 rounded-xs font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="block font-semibold text-slate-700 mb-0.5">
                                    Customer
                                  </label>
                                  <select
                                    value={draftCustomerId}
                                    onChange={(e) => setDraftCustomerId(e.target.value)}
                                    className="w-full px-2 py-1 bg-white border border-slate-300 rounded-xs"
                                  >
                                    {(data.customers || []).map((c) => (
                                      <option key={c.id} value={c.id}>
                                        {c.name} ({c.customerCode})
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div>
                                  <label className="block font-semibold text-slate-700 mb-0.5">
                                    Updated Karat / Purity
                                  </label>
                                  <select
                                    value={draftPurityId}
                                    onChange={(e) => setDraftPurityId(e.target.value)}
                                    className="w-full px-2 py-1 bg-white border border-slate-300 rounded-xs font-semibold"
                                  >
                                    {(data.purities || []).map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.displayLabel} ({p.touchPercent}%)
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div>
                                  <label className="block font-semibold text-slate-700 mb-0.5">
                                    Item Name
                                  </label>
                                  <input
                                    type="text"
                                    value={draftOrderName}
                                    onChange={(e) => setDraftOrderName(e.target.value)}
                                    className="w-full px-2 py-1 bg-white border border-slate-300 rounded-xs"
                                  />
                                </div>
                                <div>
                                  <label className="block font-semibold text-slate-700 mb-0.5">
                                    Target Weight (g)
                                  </label>
                                  <input
                                    type="text"
                                    value={draftWeight}
                                    onChange={(e) => setDraftWeight(e.target.value)}
                                    className="w-full px-2 py-1 bg-white border border-slate-300 rounded-xs font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="block font-semibold text-slate-700 mb-0.5">
                                    Call Notes / Changes
                                  </label>
                                  <input
                                    type="text"
                                    value={draftNotes}
                                    onChange={(e) => setDraftNotes(e.target.value)}
                                    className="w-full px-2 py-1 bg-white border border-slate-300 rounded-xs"
                                  />
                                </div>
                              </div>
                              <div className="flex items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => void handleCreateDraftBag()}
                                  className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-xs cursor-pointer disabled:opacity-60"
                                >
                                  {saving ? "Creating Bag..." : "✅ Confirm & Create Bag in Staging"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDraftForExecId(null)}
                                  className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 font-semibold rounded-xs cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* System Audit Log */}
                <div className="bg-white border border-slate-200 rounded-xs p-4 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-2">
                    System Call &amp; Alert Audit Log ({data.callLogs.length})
                  </h3>
                  {data.callLogs.length === 0 ? (
                    <p className="text-slate-500">
                      No test calls logged yet. Run a call in Tab 1.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {data.callLogs.map((log) => (
                        <div
                          key={log.id}
                          className="p-2.5 border border-slate-200 rounded-xs bg-slate-50 space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-bold text-slate-900">
                              {log.purpose} • {log.customerName} ({log.targetPhone})
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-blue-50 text-blue-800 border border-blue-200 rounded-xs">
                                {log.language}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 text-[10px] font-semibold rounded-xs border ${
                                  log.status === "SIMULATED_SENT" ||
                                  log.status === "BOLNA_LIVE_TRIGGERED" ||
                                  log.status === "DRAFT_BAG_CREATED"
                                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                    : "bg-red-50 text-red-800 border-red-200"
                                }`}
                              >
                                {log.status}
                              </span>
                            </div>
                          </div>
                          {log.reason && (
                            <div className="text-[11px] text-slate-600">
                              <strong>Status Detail:</strong> {log.reason}
                            </div>
                          )}
                          <div className="text-[11px] text-slate-700">
                            <strong>Script:</strong> {log.openingLine}
                          </div>
                          <div className="text-[11px] text-emerald-800">
                            <strong>Owner Alert (বাংলা):</strong> {log.ownerAlertBengali}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
