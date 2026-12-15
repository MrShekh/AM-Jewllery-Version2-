import { NextRequest, NextResponse } from "next/server";
import { requireServerActor } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { prisma } from "@/lib/prisma";

const ENTITY_TYPE = "ORG_PREFERENCE";
const ENTITY_ID = "AUTO_DECIMAL_WEIGHT";

export async function GET() {
  try {
    const actor = await requireServerActor();
    const latest = await prisma.auditEvent.findFirst({
      where: {
        organizationId: actor.organizationId,
        entityType: ENTITY_TYPE,
        entityId: ENTITY_ID,
      },
      orderBy: { createdAt: "desc" },
      select: { metadataJson: true },
    });

    let autoDecimalWeightEnabled = true;
    if (latest?.metadataJson) {
      try {
        const parsed = JSON.parse(latest.metadataJson) as {
          enabled?: boolean;
        };
        if (typeof parsed.enabled === "boolean") {
          autoDecimalWeightEnabled = parsed.enabled;
        }
      } catch {
        // default to true
      }
    }

    return NextResponse.json(
      { ok: true, autoDecimalWeightEnabled },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireServerActor(["OWNER_ADMIN", "OPERATOR"]);
    const body = await req.json();
    const enabled = Boolean(body.autoDecimalWeightEnabled);

    await prisma.auditEvent.create({
      data: {
        organizationId: actor.organizationId,
        actorId: actor.userId,
        entityType: ENTITY_TYPE,
        entityId: ENTITY_ID,
        action: enabled
          ? "AUTO_DECIMAL_WEIGHT_ENABLED"
          : "AUTO_DECIMAL_WEIGHT_DISABLED",
        summary: enabled
          ? "Enabled universal no-dot auto 3-decimal weight entry"
          : "Disabled universal no-dot auto 3-decimal weight entry",
        metadataJson: JSON.stringify({ enabled }),
      },
    });

    return NextResponse.json({
      ok: true,
      autoDecimalWeightEnabled: enabled,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
