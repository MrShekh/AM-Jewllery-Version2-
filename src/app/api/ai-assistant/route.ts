import { NextRequest, NextResponse } from "next/server";
import { requireServerActor } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { prisma } from "@/lib/prisma";
import { erpService } from "@/lib/domain";
import {
  AiGuardConfig,
  AiRecipientRole,
  evaluateOutboundTarget,
  loadAiGuardConfig,
  normalizeIndianPhone,
} from "@/lib/ai-assistant/staging-guard";
import {
  AiCallPurpose,
  AiLanguageCode,
  buildCallPlan,
  formatNightlyOwnerBriefing,
} from "@/lib/ai-assistant/voice-scripts";

interface StoredAiSettings {
  testAdminPhone?: string | null;
  testCustomerPhone?: string | null;
  ownerLanguage?: AiLanguageCode;
  defaultCustomerLanguage?: AiLanguageCode;
  sandboxMode?: boolean;
  enabledInStaging?: boolean;
}

interface AiCallLogEntry {
  id: string;
  createdAt: string;
  purpose: AiCallPurpose;
  recipientRole: AiRecipientRole;
  targetPhone: string;
  customerName: string;
  language: AiLanguageCode;
  status: "SIMULATED_SENT" | "BLOCKED_BY_SANDBOX";
  reason: string;
  openingLine: string;
  ownerAlertBengali: string;
  bagNumber?: string | null;
  orderName?: string | null;
}

async function getStoredAiSettings(organizationId: string): Promise<StoredAiSettings> {
  const latest = await prisma.auditEvent.findFirst({
    where: {
      organizationId,
      entityType: "AiAssistant",
      action: "AI_ASSISTANT_SETTINGS",
    },
    orderBy: { createdAt: "desc" },
  });
  if (!latest?.metadataJson) return {};
  try {
    return JSON.parse(latest.metadataJson) as StoredAiSettings;
  } catch {
    return {};
  }
}

function buildEffectiveGuardConfig(stored: StoredAiSettings): AiGuardConfig {
  const envCfg = loadAiGuardConfig();
  return {
    // Allow enabling in staging UI even before Vercel env var is flipped,
    // while ALWAYS keeping sandboxMode=true unless env explicitly sets false.
    enabled: envCfg.enabled || Boolean(stored.enabledInStaging),
    sandboxMode: envCfg.sandboxMode,
    testAdminPhone:
      normalizeIndianPhone(stored.testAdminPhone) ?? envCfg.testAdminPhone,
    testCustomerPhone:
      normalizeIndianPhone(stored.testCustomerPhone) ?? envCfg.testCustomerPhone,
  };
}

function getIstStartOfTodayUtc(): { startUtc: Date; dateLabelIst: string } {
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  const y = istNow.getUTCFullYear();
  const m = istNow.getUTCMonth();
  const d = istNow.getUTCDate();
  const startUtc = new Date(Date.UTC(y, m, d, 0, 0, 0) - istOffsetMs);
  const dateLabelIst = now.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  return { startUtc, dateLabelIst };
}

export async function GET() {
  try {
    const actor = await requireServerActor(["OWNER_ADMIN"]);
    const orgId = actor.organizationId;

    const stored = await getStoredAiSettings(orgId);
    const guardConfig = buildEffectiveGuardConfig(stored);
    const { startUtc, dateLabelIst } = getIstStartOfTodayUtc();

    const [
      pendingRequests,
      readyOrders,
      unpaidBills,
      todayRequestsCount,
      todayNewOrders,
      todayCompletedCount,
      todayDeliveredCount,
      todayBills,
      todayGoldReceipts,
      recentCallLogsRaw,
      purities,
      customers,
    ] = await Promise.all([
      prisma.customerOrderRequest.findMany({
        where: {
          organizationId: orgId,
          status: { in: ["AWAITING_APPROVAL", "MORE_DETAILS_NEEDED"] },
        },
        include: {
          customer: { select: { id: true, name: true, phone: true } },
          items: { take: 1 },
        },
        orderBy: { submittedAt: "desc" },
        take: 25,
      }),
      prisma.order.findMany({
        where: {
          organizationId: orgId,
          status: "COMPLETED",
          deliveryStatus: "NOT_DELIVERED",
        },
        include: {
          customer: { select: { id: true, name: true, phone: true } },
          purity: { select: { displayLabel: true } },
        },
        orderBy: { completedAt: "desc" },
        take: 25,
      }),
      prisma.customerBill.findMany({
        where: {
          organizationId: orgId,
          status: "POSTED",
          settlementStatus: { in: ["UNPAID", "PARTIALLY_SETTLED"] },
        },
        include: {
          customer: { select: { id: true, name: true, phone: true } },
        },
        orderBy: { billDate: "asc" },
        take: 40,
      }),
      prisma.customerOrderRequest.count({
        where: { organizationId: orgId, submittedAt: { gte: startUtc } },
      }),
      prisma.order.findMany({
        where: {
          organizationId: orgId,
          createdAt: { gte: startUtc },
          status: { not: "CANCELLED" },
        },
        select: { initialIssuedMetalWeight: true },
      }),
      prisma.order.count({
        where: {
          organizationId: orgId,
          status: "COMPLETED",
          completedAt: { gte: startUtc },
        },
      }),
      prisma.order.count({
        where: {
          organizationId: orgId,
          deliveryStatus: "DELIVERED",
          deliveredAt: { gte: startUtc },
        },
      }),
      prisma.customerBill.findMany({
        where: {
          organizationId: orgId,
          status: "POSTED",
          createdAt: { gte: startUtc },
        },
        select: { totalFineGold: true },
      }),
      prisma.customerGoldReceipt.findMany({
        where: {
          organizationId: orgId,
          status: "POSTED",
          createdAt: { gte: startUtc },
        },
        select: { totalFineWeight: true },
      }),
      prisma.auditEvent.findMany({
        where: {
          organizationId: orgId,
          entityType: "AiAssistant",
          action: "AI_CALL_LOG",
        },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
      prisma.purityDefinition.findMany({
        where: { organizationId: orgId, isActive: true },
        orderBy: { touchPercent: "desc" },
        select: { id: true, displayLabel: true, karatLabel: true, touchPercent: true },
      }),
      prisma.customer.findMany({
        where: { organizationId: orgId, isActive: true },
        orderBy: { name: "asc" },
        take: 150,
        select: { id: true, name: true, customerCode: true, phone: true },
      }),
    ]);

    // Fetch live Bolna call executions directly so transcripts, extracted changes,
    // and audio recordings show up even when Vercel Preview auth blocks webhooks.
    let bolnaExecutions: Array<{
      executionId: string;
      status: string;
      createdAt: string;
      durationSec: number;
      toNumber: string;
      transcript: string;
      summary: string | null;
      extractedData: Record<string, unknown> | null;
      recordingUrl: string | null;
    }> = [];
    const bolnaKey = process.env.BOLNA_API_KEY;
    const bolnaAgentId = process.env.BOLNA_AGENT_ID;
    if (bolnaKey && bolnaAgentId) {
      try {
        const execRes = await fetch(
          `https://api.bolna.ai/v2/agent/${encodeURIComponent(bolnaAgentId)}/executions?page_size=15`,
          {
            headers: { Authorization: `Bearer ${bolnaKey}` },
            cache: "no-store",
          }
        );
        if (execRes.ok) {
          const execJson = (await execRes.json()) as {
            data?: Array<Record<string, unknown>>;
          };
          const rows = Array.isArray(execJson.data) ? execJson.data : [];
          bolnaExecutions = rows.map((r) => {
            const tel = (r.telephony_data || {}) as Record<string, unknown>;
            const rawExt = r.extracted_data;
            let extractedData: Record<string, unknown> | null = null;
            if (rawExt && typeof rawExt === "object") {
              extractedData = rawExt as Record<string, unknown>;
            } else if (typeof rawExt === "string" && rawExt.trim()) {
              try {
                extractedData = JSON.parse(rawExt) as Record<string, unknown>;
              } catch {
                extractedData = { raw: rawExt };
              }
            }
            return {
              executionId: String(r.id || ""),
              status: String(r.status || "unknown"),
              createdAt: String(r.created_at || new Date().toISOString()),
              durationSec: Math.round(
                Number(r.conversation_duration || tel.duration || 0)
              ),
              toNumber: String(tel.to_number || r.user_number || ""),
              transcript: typeof r.transcript === "string" ? r.transcript : "",
              summary: typeof r.summary === "string" ? r.summary : null,
              extractedData,
              recordingUrl:
                typeof tel.recording_url === "string" ? tel.recording_url : null,
            };
          });
        }
      } catch {
        // Non-blocking: UI still loads cleanly if Bolna API is momentarily slow
      }
    }

    // Group unpaid bills by customer for polite payment follow-up queue
    const dueByCustomer = new Map<
      string,
      {
        customerId: string;
        customerName: string;
        phone: string | null;
        pendingFine: number;
        pendingCash: number;
        billCount: number;
      }
    >();
    for (const b of unpaidBills) {
      const existing = dueByCustomer.get(b.customerId) ?? {
        customerId: b.customerId,
        customerName: b.customer.name,
        phone: b.customer.phone,
        pendingFine: 0,
        pendingCash: 0,
        billCount: 0,
      };
      existing.pendingFine += Number(b.closingFineDueSnapshot || b.totalFineGold || 0);
      existing.pendingCash += Number(b.totalCashRupees || 0);
      existing.billCount += 1;
      dueByCustomer.set(b.customerId, existing);
    }

    const newBagsWeight = todayNewOrders.reduce(
      (s, o) => s + Number(o.initialIssuedMetalWeight || 0),
      0
    );
    const billedFineToday = todayBills.reduce(
      (s, b) => s + Number(b.totalFineGold || 0),
      0
    );
    const goldReceivedToday = todayGoldReceipts.reduce(
      (s, r) => s + Number(r.totalFineWeight || 0),
      0
    );

    const briefingData = {
      dateLabelIst,
      appOrdersToday: todayRequestsCount,
      whatsappOrdersToday: 0, // Populated in Phase 3 when WhatsApp Cloud API connects
      newBagsCreatedToday: todayNewOrders.length,
      newBagsWeightGrams: newBagsWeight.toFixed(3),
      completedBagsToday: todayCompletedCount,
      deliveredBagsToday: todayDeliveredCount,
      billsCreatedToday: todayBills.length,
      totalBilledFineGrams: billedFineToday.toFixed(3),
      goldReceivedFineGrams: goldReceivedToday.toFixed(3),
      pendingOverdueCustomers: dueByCustomer.size,
    };

    const nightlyBriefing = {
      ...briefingData,
      ...formatNightlyOwnerBriefing(briefingData),
    };

    const callLogs: AiCallLogEntry[] = recentCallLogsRaw
      .map((ev) => {
        try {
          const parsed = ev.metadataJson ? JSON.parse(ev.metadataJson) : null;
          if (!parsed) return null;
          return {
            id: ev.id,
            createdAt: ev.createdAt.toISOString(),
            ...parsed,
          } as AiCallLogEntry;
        } catch {
          return null;
        }
      })
      .filter((x): x is AiCallLogEntry => x !== null);

    return NextResponse.json({
      ok: true,
      config: {
        enabled: guardConfig.enabled,
        sandboxMode: guardConfig.sandboxMode,
        testAdminPhone: guardConfig.testAdminPhone || "",
        testCustomerPhone: guardConfig.testCustomerPhone || "",
        ownerLanguage: stored.ownerLanguage || "BENGALI",
        defaultCustomerLanguage: stored.defaultCustomerLanguage || "AUTO",
        bolnaConfigured: Boolean(
          process.env.BOLNA_API_KEY && process.env.BOLNA_AGENT_ID
        ),
        bolnaAgentId: process.env.BOLNA_AGENT_ID || "",
      },
      nightlyBriefing,
      queues: {
        orderConfirmations: pendingRequests.map((r) => {
          const firstItem = r.items[0];
          let itemName = "New App Order";
          if (firstItem?.designSnapshotJson) {
            try {
              const snap = JSON.parse(firstItem.designSnapshotJson) as {
                title?: string;
                name?: string;
              };
              itemName = snap.title || snap.name || itemName;
            } catch {
              // keep fallback
            }
          }
          return {
            requestId: r.id,
            requestNumber: r.requestNumber,
            customerId: r.customerId,
            customerName: r.customer.name,
            customerPhone: r.customer.phone,
            orderName: itemName,
            karatLabel: firstItem?.purityLabelSnapshot || "22K",
            targetWeight: firstItem?.targetWeight
              ? Number(firstItem.targetWeight).toFixed(3)
              : "",
            size: firstItem?.size || "",
            dueDate: r.requestedDeliveryDate
              ? r.requestedDeliveryDate.toISOString().slice(0, 10)
              : "",
            status: r.status,
          };
        }),
        deliveryReady: readyOrders.map((o) => ({
          orderId: o.id,
          bagNumber: o.bagNumber,
          customerId: o.customerId,
          customerName: o.customer.name,
          customerPhone: o.customer.phone,
          orderName: o.orderName,
          karatLabel: o.purity.displayLabel,
          finishedGrossWeight: o.finishedGrossWeight
            ? Number(o.finishedGrossWeight).toFixed(3)
            : "",
        })),
        paymentReminders: Array.from(dueByCustomer.values()).map((d) => ({
          ...d,
          pendingFineGrams: d.pendingFine.toFixed(3),
          pendingCashRupees: d.pendingCash.toFixed(0),
        })),
      },
      callLogs,
      bolnaExecutions,
      purities: purities.map((p) => ({
        id: p.id,
        displayLabel: p.displayLabel,
        karatLabel: p.karatLabel,
        touchPercent: Number(p.touchPercent),
      })),
      customers,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireServerActor(["OWNER_ADMIN"]);
    const orgId = actor.organizationId;
    const body = await req.json();
    const action = String(body.action || "");

    if (action === "SAVE_SANDBOX_CONFIG") {
      const testAdminPhone = normalizeIndianPhone(body.testAdminPhone);
      const testCustomerPhone = normalizeIndianPhone(body.testCustomerPhone);
      if (body.testAdminPhone && !testAdminPhone) {
        return NextResponse.json(
          { ok: false, error: "Invalid Admin test phone number (use 10-digit Indian mobile)." },
          { status: 400 }
        );
      }
      if (body.testCustomerPhone && !testCustomerPhone) {
        return NextResponse.json(
          { ok: false, error: "Invalid Customer test phone number (use 10-digit Indian mobile)." },
          { status: 400 }
        );
      }
      const nextSettings: StoredAiSettings = {
        testAdminPhone: testAdminPhone ?? null,
        testCustomerPhone: testCustomerPhone ?? null,
        ownerLanguage: (body.ownerLanguage as AiLanguageCode) || "BENGALI",
        defaultCustomerLanguage:
          (body.defaultCustomerLanguage as AiLanguageCode) || "AUTO",
        enabledInStaging: body.enabled !== undefined ? Boolean(body.enabled) : true,
      };
      await prisma.auditEvent.create({
        data: {
          organizationId: orgId,
          actorId: actor.userId,
          entityType: "AiAssistant",
          entityId: orgId,
          action: "AI_ASSISTANT_SETTINGS",
          summary: `Updated AI Assistant Staging Sandbox config (Admin: ${testAdminPhone || "unset"}, Customer: ${testCustomerPhone || "unset"})`,
          metadataJson: JSON.stringify(nextSettings),
        },
      });
      return NextResponse.json({ ok: true, config: nextSettings });
    }

    if (
      action === "SIMULATE_CALL" ||
      action === "SEND_TEST_NIGHTLY_BRIEFING" ||
      action === "CALL_LIVE_BOLNA"
    ) {
      const stored = await getStoredAiSettings(orgId);
      const guardConfig = buildEffectiveGuardConfig(stored);

      const recipientRole: AiRecipientRole =
        action === "SEND_TEST_NIGHTLY_BRIEFING" || body.recipientRole === "ADMIN"
          ? "ADMIN"
          : "CUSTOMER";
      const targetPhone = String(
        body.targetPhone ||
          (recipientRole === "ADMIN"
            ? guardConfig.testAdminPhone || ""
            : guardConfig.testCustomerPhone || "")
      );

      const decision = evaluateOutboundTarget(targetPhone, recipientRole, guardConfig);

      const purpose: AiCallPurpose =
        action === "SEND_TEST_NIGHTLY_BRIEFING"
          ? "OWNER_NIGHTLY_BRIEFING"
          : (body.purpose as AiCallPurpose) || "ORDER_CONFIRMATION";
      const language: AiLanguageCode =
        (body.language as AiLanguageCode) ||
        (recipientRole === "ADMIN"
          ? stored.ownerLanguage || "BENGALI"
          : stored.defaultCustomerLanguage || "GUJARATI");

      const plan = buildCallPlan({
        purpose,
        language,
        customerName: String(body.customerName || "Test Customer"),
        orderName: body.orderName ? String(body.orderName) : undefined,
        bagNumber: body.bagNumber ? String(body.bagNumber) : undefined,
        karatLabel: body.karatLabel ? String(body.karatLabel) : undefined,
        targetWeight: body.targetWeight ? String(body.targetWeight) : undefined,
        size: body.size ? String(body.size) : undefined,
        dueDate: body.dueDate ? String(body.dueDate) : undefined,
        pendingFineGrams: body.pendingFineGrams
          ? String(body.pendingFineGrams)
          : undefined,
        pendingCashRupees: body.pendingCashRupees
          ? String(body.pendingCashRupees)
          : undefined,
      });

      if (!decision.allowed) {
        const blockedPayload = {
          purpose,
          recipientRole,
          targetPhone: decision.resolvedPhone || targetPhone || "N/A",
          customerName: String(body.customerName || "Unknown"),
          language: plan.language,
          status: "BLOCKED_BY_SANDBOX",
          reason: decision.reason,
          openingLine: plan.openingLine,
          ownerAlertBengali: plan.ownerAlertBengali,
          bagNumber: body.bagNumber ? String(body.bagNumber) : null,
          orderName: body.orderName ? String(body.orderName) : null,
        };
        await prisma.auditEvent.create({
          data: {
            organizationId: orgId,
            actorId: actor.userId,
            entityType: "AiAssistant",
            entityId: String(body.orderId || body.requestId || orgId),
            action: "AI_CALL_LOG",
            summary: `BLOCKED_BY_SANDBOX: ${purpose} -> ${blockedPayload.targetPhone}`,
            metadataJson: JSON.stringify(blockedPayload),
          },
        });
        return NextResponse.json(
          { ok: false, blocked: true, error: decision.reason, plan },
          { status: 403 }
        );
      }

      if (action === "CALL_LIVE_BOLNA") {
        const bolnaKey = process.env.BOLNA_API_KEY;
        const bolnaAgentId = process.env.BOLNA_AGENT_ID;
        const bolnaFromPhone = process.env.BOLNA_FROM_PHONE;
        if (!bolnaKey || !bolnaAgentId) {
          return NextResponse.json(
            {
              ok: false,
              error:
                "BOLNA_API_KEY or BOLNA_AGENT_ID is not configured in Vercel Preview environment variables.",
            },
            { status: 400 }
          );
        }

        const bolnaBody: Record<string, unknown> = {
          agent_id: bolnaAgentId,
          recipient_phone_number: decision.resolvedPhone,
          user_data: {
            opening_line: plan.openingLine,
            language: plan.language,
            purpose,
            customer_name: String(body.customerName || "Test Customer"),
            bag_number: String(body.bagNumber || "TEST-01"),
            order_name: String(body.orderName || "Jewellery Order"),
            karat_label: String(body.karatLabel || "22K"),
            target_weight: String(body.targetWeight || ""),
            pending_fine: String(body.pendingFineGrams || ""),
          },
        };
        if (bolnaFromPhone) {
          bolnaBody.from_phone_number = bolnaFromPhone;
        }

        const bolnaRes = await fetch("https://api.bolna.ai/call", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${bolnaKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(bolnaBody),
        });
        const bolnaJson = (await bolnaRes.json().catch(() => ({}))) as Record<
          string,
          unknown
        >;

        const liveLog = {
          purpose,
          recipientRole,
          targetPhone: decision.resolvedPhone || targetPhone,
          customerName: String(body.customerName || "Test Customer"),
          language: plan.language,
          status: bolnaRes.ok ? "BOLNA_LIVE_TRIGGERED" : "BOLNA_CALL_FAILED",
          reason: bolnaRes.ok
            ? `Bolna execution: ${String(bolnaJson.execution_id || bolnaJson.message || "queued")}`
            : `Bolna error (${bolnaRes.status}): ${String(bolnaJson.message || bolnaJson.error || JSON.stringify(bolnaJson))}`,
          openingLine: plan.openingLine,
          ownerAlertBengali: plan.ownerAlertBengali,
          bagNumber: body.bagNumber ? String(body.bagNumber) : null,
          orderName: body.orderName ? String(body.orderName) : null,
        };

        await prisma.auditEvent.create({
          data: {
            organizationId: orgId,
            actorId: actor.userId,
            entityType: "AiAssistant",
            entityId: String(bolnaJson.execution_id || orgId),
            action: "AI_CALL_LOG",
            summary: `${liveLog.status}: ${purpose} (${plan.language}) -> ${liveLog.targetPhone}`,
            metadataJson: JSON.stringify(liveLog),
          },
        });

        if (!bolnaRes.ok) {
          return NextResponse.json(
            {
              ok: false,
              error: liveLog.reason,
              bolnaResponse: bolnaJson,
              plan,
            },
            { status: 502 }
          );
        }

        return NextResponse.json({
          ok: true,
          live: true,
          decision,
          bolnaResponse: bolnaJson,
          plan,
        });
      }

      const logPayload = {
        purpose,
        recipientRole,
        targetPhone: decision.resolvedPhone || targetPhone || "N/A",
        customerName: String(
          body.customerName ||
            (recipientRole === "ADMIN" ? "Owner (Test Admin)" : "Test Customer")
        ),
        language: plan.language,
        status: "SIMULATED_SENT",
        reason: decision.reason,
        openingLine: plan.openingLine,
        ownerAlertBengali: plan.ownerAlertBengali,
        bagNumber: body.bagNumber ? String(body.bagNumber) : null,
        orderName: body.orderName ? String(body.orderName) : null,
      };

      await prisma.auditEvent.create({
        data: {
          organizationId: orgId,
          actorId: actor.userId,
          entityType: "AiAssistant",
          entityId: String(body.orderId || body.requestId || orgId),
          action: "AI_CALL_LOG",
          summary: `${logPayload.status}: ${purpose} (${plan.language}) -> ${logPayload.targetPhone}`,
          metadataJson: JSON.stringify(logPayload),
        },
      });

      return NextResponse.json({
        ok: true,
        decision,
        plan,
      });
    }

    if (action === "CREATE_DRAFT_BAG_FROM_CALL") {
      const bagNumber = String(body.bagNumber || "").trim();
      const customerId = String(body.customerId || "").trim();
      const purityId = String(body.purityId || "").trim();
      const orderName = String(body.orderName || "").trim() || "AI Confirmed Order";
      const targetWeight = body.targetWeight ? String(body.targetWeight).trim() : null;
      const executionId = String(body.executionId || Date.now());
      const callNotes = String(body.notes || "").trim();

      if (!bagNumber || !customerId || !purityId) {
        return NextResponse.json(
          {
            ok: false,
            error: "Bag Number, Customer, and Karat / Purity are required to create a Draft Bag.",
          },
          { status: 400 }
        );
      }

      const created = await erpService.createOrder(actor, {
        bagNumber,
        customerId,
        orderName,
        purityId,
        targetWeight: targetWeight || undefined,
        orderDate: new Date(),
        notes: `[AI Confirmed Call ${executionId}] ${callNotes}`.trim(),
        selectedProcesses: ["FILING", "FREE_POLISH", "SETTING", "FINAL_POLISH"],
      });

      const purity = await prisma.purityDefinition.findUnique({
        where: { id: purityId },
        select: { displayLabel: true },
      });
      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { name: true },
      });

      const ownerAlertBengali = `নতুন ড্রাফ্ট ব্যাগ #${bagNumber} তৈরি হয়েছে — ${customer?.name || "Customer"}: ${purity?.displayLabel || ""} ${orderName}${targetWeight ? ` (${targetWeight}g)` : ""}। গোল্ড ইস্যু করার জন্য Production Register-এ প্রস্তুত।`;

      await prisma.auditEvent.create({
        data: {
          organizationId: orgId,
          actorId: actor.userId,
          entityType: "AiAssistant",
          entityId: created.order.id,
          action: "AI_CALL_LOG",
          summary: `DRAFT_BAG_CREATED: Bag #${bagNumber} (${purity?.displayLabel || ""}) from Call ${executionId}`,
          metadataJson: JSON.stringify({
            purpose: "ORDER_CONFIRMATION",
            recipientRole: "ADMIN",
            targetPhone: process.env.AI_TEST_ADMIN_PHONE || "Owner",
            customerName: customer?.name || "Customer",
            language: "BENGALI",
            status: "DRAFT_BAG_CREATED",
            reason: `Created unissued Bag #${bagNumber} in Staging ERP (0g gold deducted).`,
            openingLine: callNotes || `Confirmed via Bolna Call ${executionId}`,
            ownerAlertBengali,
            bagNumber,
            orderName,
          }),
        },
      });

      return NextResponse.json({
        ok: true,
        orderId: created.order.id,
        bagNumber: created.order.bagNumber,
        ownerAlertBengali,
      });
    }

    return NextResponse.json(
      { ok: false, error: `Unknown action: ${action}` },
      { status: 400 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
