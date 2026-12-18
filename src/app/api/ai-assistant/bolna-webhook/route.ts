import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/**
 * Receives real-time post-call webhooks from Bolna.ai for staging calls:
 * - Saves transcript, call duration, status, and recording URL into AuditEvent (AI_CALL_LOG)
 * - Strictly read-only on stock/bills (never mutates production or gold ledger)
 */
export async function POST(req: NextRequest) {
  try {
    const payload = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const org = await prisma.organization.findFirst({ select: { id: true } });
    if (!org) {
      return NextResponse.json({ ok: false, error: "Organization not found" }, { status: 404 });
    }
    const adminUser = await prisma.user.findFirst({
      where: { organizationId: org.id, role: "OWNER_ADMIN" },
      select: { id: true },
    });
    if (!adminUser) {
      return NextResponse.json({ ok: false, error: "No admin user found" }, { status: 404 });
    }

    const executionId = String(payload.id || payload.execution_id || "unknown");
    const status = String(payload.status || "completed");
    const transcript =
      typeof payload.transcript === "string"
        ? payload.transcript
        : JSON.stringify(payload.transcript || "");
    const telephony = (payload.telephony_data || {}) as Record<string, unknown>;
    const recordingUrl =
      typeof telephony.recording_url === "string" ? telephony.recording_url : null;
    const toNumber =
      typeof telephony.to_number === "string"
        ? telephony.to_number
        : String(payload.user_number || "");
    const duration =
      typeof payload.conversation_duration === "number"
        ? payload.conversation_duration
        : Number(telephony.duration || 0);

    const logPayload = {
      purpose: "ORDER_CONFIRMATION",
      recipientRole: "CUSTOMER",
      targetPhone: toNumber || "Bolna Call",
      customerName: "Bolna Live Call",
      language: "AUTO",
      status: "BOLNA_WEBHOOK",
      reason: `Bolna call ${executionId} (${status}, ${Math.round(duration)}s)`,
      openingLine: transcript.slice(0, 1000) || `Status: ${status}`,
      ownerAlertBengali: recordingUrl
        ? `কল রেকর্ড সংরক্ষিত হয়েছে (${Math.round(duration)} সেকেন্ড) — ${recordingUrl}`
        : `কল আপডেট: ${status} (${Math.round(duration)} সেকেন্ড)`,
      recordingUrl,
      executionId,
    };

    await prisma.auditEvent.create({
      data: {
        organizationId: org.id,
        actorId: adminUser.id,
        entityType: "AiAssistant",
        entityId: executionId,
        action: "AI_CALL_LOG",
        summary: `BOLNA_WEBHOOK (${status}): ${toNumber} (${Math.round(duration)}s)`,
        metadataJson: JSON.stringify(logPayload),
      },
    });

    return NextResponse.json({ ok: true, received: executionId });
  } catch (err) {
    console.error("[bolna-webhook] error:", err);
    return NextResponse.json({ ok: false, error: "Webhook error" }, { status: 500 });
  }
}
