import fs from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { requireServerActor } from "@/lib/auth";
import {
  canActorAccessAttachment,
  resolveAppAttachmentDir,
} from "@/lib/app-attachments";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireServerActor([
      "OWNER_ADMIN",
      "OPERATOR",
      "CUSTOMER",
      "CAD_DESIGNER",
    ]);
    const { id } = await context.params;
    const access = await canActorAccessAttachment(actor, id);
    if (!access.allowed || !access.attachment) {
      return new NextResponse("Forbidden", { status: 403 });
    }

    // Fast-path: for Vercel Blob CDN URLs, redirect directly to Mumbai edge CDN
    // after authorization passes (eliminates serverless proxy latency & double bandwidth)
    if (
      access.attachment.storageKey.startsWith("https://") &&
      access.attachment.storageKey.includes(".blob.vercel-storage.com/")
    ) {
      return NextResponse.redirect(access.attachment.storageKey, {
        status: 302,
        headers: {
          "Cache-Control": "private, max-age=3600",
        },
      });
    }

    let data: Uint8Array;
    if (
      access.attachment.storageKey.startsWith("https://") ||
      access.attachment.storageKey.startsWith("http://")
    ) {
      const remoteRes = await fetch(access.attachment.storageKey);
      if (!remoteRes.ok) {
        return new NextResponse("Not Found", { status: 404 });
      }
      data = new Uint8Array(await remoteRes.arrayBuffer());
    } else {
      const cleanKey = path.basename(access.attachment.storageKey);
      const fullPath = path.join(resolveAppAttachmentDir(), cleanKey);
      data = new Uint8Array(await fs.readFile(fullPath));
    }

    return new NextResponse(Buffer.from(data), {
      status: 200,
      headers: {
        "Content-Type": access.attachment.mimeType,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
        "Cache-Control": "private, max-age=86400, immutable",
      },
    });
  } catch {
    return new NextResponse("Not Found", { status: 404 });
  }
}
