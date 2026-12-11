import crypto from "crypto";
import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { requireServerActor } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  try {
    const token = req.nextUrl.searchParams.get("token");
    if (token) {
      const invite = await prisma.accountInvitation.findUnique({
        where: { token },
        include: {
          customer: { select: { name: true, customerCode: true } },
          organization: { select: { name: true } },
        },
      });
      if (!invite) {
        return NextResponse.json(
          { ok: false, error: "Invitation link is invalid or expired" },
          { status: 404 }
        );
      }
      if (invite.acceptedAt) {
        return NextResponse.json({
          ok: true,
          alreadyAccepted: true,
          invite: {
            email: invite.email,
            displayName: invite.displayName,
            role: invite.role,
            organizationName: invite.organization.name,
            customerName: invite.customer?.name ?? null,
            customerCode: invite.customer?.customerCode ?? null,
            canViewBills: invite.canViewBills,
          },
        });
      }
      if (invite.expiresAt.getTime() < Date.now()) {
        return NextResponse.json(
          { ok: false, error: "Invitation link is invalid or expired" },
          { status: 404 }
        );
      }
      return NextResponse.json({
        ok: true,
        invite: {
          email: invite.email,
          displayName: invite.displayName,
          role: invite.role,
          organizationName: invite.organization.name,
          customerName: invite.customer?.name ?? null,
          customerCode: invite.customer?.customerCode ?? null,
          canViewBills: invite.canViewBills,
        },
      });
    }

    const actor = await requireServerActor(["OWNER_ADMIN", "OPERATOR"]);
    const [invitations, designers, customers, linkedCustomerUsers, teamUsers] =
      await Promise.all([
        prisma.accountInvitation.findMany({
          where: { organizationId: actor.organizationId },
          orderBy: { createdAt: "desc" },
          take: 250,
          include: {
            customer: { select: { name: true, customerCode: true, phone: true } },
          },
        }),
        prisma.user.findMany({
          where: {
            organizationId: actor.organizationId,
            role: "CAD_DESIGNER",
          },
          select: { id: true, name: true, email: true, isActive: true, linkedKarigarId: true },
          orderBy: { name: "asc" },
        }),
        prisma.customer.findMany({
          where: { organizationId: actor.organizationId, isActive: true },
          select: { id: true, customerCode: true, name: true, phone: true, email: true },
          orderBy: { name: "asc" },
        }),
        prisma.user.findMany({
          where: {
            organizationId: actor.organizationId,
            role: "CUSTOMER",
          },
          select: { id: true, name: true, email: true, customerId: true, isActive: true, canViewBills: true },
        }),
        prisma.user.findMany({
          where: {
            organizationId: actor.organizationId,
            role: { in: ["OWNER_ADMIN", "OPERATOR"] },
          },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
            createdAt: true,
          },
          orderBy: { createdAt: "asc" },
        }),
      ]);

    return NextResponse.json({
      ok: true,
      invitations,
      designers,
      customers,
      linkedCustomerUsers,
      teamUsers,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body?.action || "CREATE_INVITE");

    if (action === "ACCEPT_INVITE") {
      const token = String(body?.token || "").trim();
      const password = String(body?.password || "");
      const displayName = String(body?.displayName || "").trim();
      if (!token || password.length < 6) {
        return NextResponse.json(
          { ok: false, error: "Valid token and password (min 6 chars) required" },
          { status: 400 }
        );
      }
      const invite = await prisma.accountInvitation.findUnique({
        where: { token },
      });
      if (!invite || invite.acceptedAt || invite.expiresAt.getTime() < Date.now()) {
        return NextResponse.json(
          { ok: false, error: "Invitation link is invalid or expired" },
          { status: 400 }
        );
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const normalizedEmail = invite.email.toLowerCase();
      const user = await prisma.$transaction(async (tx) => {
        const existingUser = await tx.user.findFirst({
          where: {
            organizationId: invite.organizationId,
            email: { equals: normalizedEmail, mode: "insensitive" },
          },
        });
        const saved = existingUser
          ? await tx.user.update({
              where: { id: existingUser.id },
              data: {
                email: normalizedEmail,
                passwordHash,
                role: invite.role,
                isActive: true,
                ...(displayName ? { name: displayName } : {}),
              },
            })
          : await tx.user.create({
              data: {
                organizationId: invite.organizationId,
                email: normalizedEmail,
                name: displayName || invite.displayName,
                passwordHash,
                role: invite.role,
                customerId: invite.role === "CUSTOMER" ? invite.customerId : null,
                linkedKarigarId:
                  invite.role === "CAD_DESIGNER" ? invite.linkedKarigarId : null,
                canViewBills: invite.role === "CUSTOMER" ? invite.canViewBills : true,
              },
            });
        await tx.accountInvitation.update({
          where: { id: invite.id },
          data: { acceptedAt: new Date(), acceptedUserId: saved.id },
        });
        return saved;
      });

      return NextResponse.json({
        ok: true,
        email: user.email,
        role: user.role,
      });
    }

    const actor = await requireServerActor(["OWNER_ADMIN", "OPERATOR"]);

    if (body?.action === "CREATE_TEAM_USER") {
      if (actor.role !== "OWNER_ADMIN") {
        return NextResponse.json(
          { ok: false, error: "Only Owner/Admin can create manager logins" },
          { status: 403 }
        );
      }
      const name = String(body?.name || "").trim();
      const email = String(body?.email || "").trim().toLowerCase();
      const password = String(body?.password || "");
      const requestedRole = String(body?.role || "OWNER_ADMIN").trim();
      const role = requestedRole === "OPERATOR" ? "OPERATOR" : "OWNER_ADMIN";

      if (!name || !email || password.length < 6) {
        return NextResponse.json(
          {
            ok: false,
            error: "Name, email, and password (min 6 characters) are required",
          },
          { status: 400 }
        );
      }

      const existing = await prisma.user.findFirst({
        where: {
          organizationId: actor.organizationId,
          email: { equals: email, mode: "insensitive" },
        },
        select: { id: true },
      });
      if (existing) {
        return NextResponse.json(
          { ok: false, error: `A user with email "${email}" already exists` },
          { status: 409 }
        );
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const created = await prisma.user.create({
        data: {
          organizationId: actor.organizationId,
          name,
          email,
          passwordHash,
          role,
          isActive: true,
          canViewBills: true,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
          createdAt: true,
        },
      });

      return NextResponse.json({ ok: true, user: created });
    }

    if (body?.action === "SET_TEAM_PASSWORD") {
      if (actor.role !== "OWNER_ADMIN") {
        return NextResponse.json(
          { ok: false, error: "Only Owner/Admin can update manager passwords" },
          { status: 403 }
        );
      }
      const userId = String(body?.userId || "").trim();
      const password = String(body?.password || "");
      if (!userId || password.length < 6) {
        return NextResponse.json(
          { ok: false, error: "Valid userId and password (min 6 chars) required" },
          { status: 400 }
        );
      }
      const targetUser = await prisma.user.findFirst({
        where: {
          id: userId,
          organizationId: actor.organizationId,
          role: { in: ["OWNER_ADMIN", "OPERATOR"] },
        },
      });
      if (!targetUser) {
        return NextResponse.json(
          { ok: false, error: "Admin/Manager login not found in this business" },
          { status: 404 }
        );
      }
      const passwordHash = await bcrypt.hash(password, 10);
      await prisma.user.update({
        where: { id: targetUser.id },
        data: { passwordHash, isActive: true },
      });
      return NextResponse.json({
        ok: true,
        email: targetUser.email,
        name: targetUser.name,
      });
    }

    if (body?.action === "TOGGLE_TEAM_ACTIVE") {
      if (actor.role !== "OWNER_ADMIN") {
        return NextResponse.json(
          { ok: false, error: "Only Owner/Admin can enable or disable logins" },
          { status: 403 }
        );
      }
      const userId = String(body?.userId || "").trim();
      const isActive = Boolean(body?.isActive);
      if (!userId) {
        return NextResponse.json(
          { ok: false, error: "userId is required" },
          { status: 400 }
        );
      }
      if (userId === actor.userId && !isActive) {
        return NextResponse.json(
          {
            ok: false,
            error: "You cannot deactivate your own active admin account",
          },
          { status: 400 }
        );
      }
      const targetUser = await prisma.user.findFirst({
        where: {
          id: userId,
          organizationId: actor.organizationId,
          role: { in: ["OWNER_ADMIN", "OPERATOR"] },
        },
      });
      if (!targetUser) {
        return NextResponse.json(
          { ok: false, error: "Admin/Manager login not found in this business" },
          { status: 404 }
        );
      }
      await prisma.user.update({
        where: { id: targetUser.id },
        data: { isActive },
      });
      return NextResponse.json({ ok: true, userId, isActive });
    }

    if (body?.action === "CREATE_DESIGNER_RESET_INVITE") {
      const userId = String(body?.userId || "").trim();
      if (!userId) {
        return NextResponse.json(
          { ok: false, error: "userId is required" },
          { status: 400 }
        );
      }
      const designer = await prisma.user.findFirst({
        where: {
          id: userId,
          organizationId: actor.organizationId,
          role: "CAD_DESIGNER",
        },
      });
      if (!designer) {
        return NextResponse.json(
          { ok: false, error: "CAD Designer not found in this business" },
          { status: 404 }
        );
      }
      const token = crypto.randomBytes(24).toString("hex");
      const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
      const invite = await prisma.accountInvitation.create({
        data: {
          organizationId: actor.organizationId,
          token,
          role: "CAD_DESIGNER",
          email: designer.email.trim().toLowerCase(),
          displayName: designer.name,
          linkedKarigarId: designer.linkedKarigarId,
          canViewBills: true,
          expiresAt,
          createdById: actor.userId,
        },
      });
      return NextResponse.json({
        ok: true,
        invitePath: `/invite/${invite.token}`,
        email: invite.email,
      });
    }

    if (body?.action === "SET_DESIGNER_PASSWORD") {
      const userId = String(body?.userId || "").trim();
      const password = String(body?.password || "");
      if (!userId || password.length < 6) {
        return NextResponse.json(
          { ok: false, error: "Valid userId and password (min 6 chars) required" },
          { status: 400 }
        );
      }
      const designer = await prisma.user.findFirst({
        where: {
          id: userId,
          organizationId: actor.organizationId,
          role: "CAD_DESIGNER",
        },
      });
      if (!designer) {
        return NextResponse.json(
          { ok: false, error: "CAD Designer not found in this business" },
          { status: 404 }
        );
      }
      const passwordHash = await bcrypt.hash(password, 10);
      await prisma.user.update({
        where: { id: designer.id },
        data: { passwordHash, isActive: true },
      });
      return NextResponse.json({
        ok: true,
        email: designer.email,
        name: designer.name,
      });
    }

    if (body?.action === "CREATE_RESET_INVITE") {
      const customerId = String(body?.customerId || "").trim();
      const userId = body?.userId ? String(body.userId).trim() : null;
      if (!customerId) {
        return NextResponse.json(
          { ok: false, error: "customerId is required" },
          { status: 400 }
        );
      }
      const [cust, linkedUser] = await Promise.all([
        prisma.customer.findFirst({
          where: { id: customerId, organizationId: actor.organizationId },
        }),
        userId
          ? prisma.user.findFirst({
              where: {
                id: userId,
                organizationId: actor.organizationId,
                customerId,
              },
            })
          : prisma.user.findFirst({
              where: {
                organizationId: actor.organizationId,
                customerId,
                role: "CUSTOMER",
              },
            }),
      ]);
      if (!cust) {
        return NextResponse.json(
          { ok: false, error: "Customer not found" },
          { status: 404 }
        );
      }
      const digits = (cust.phone || "").replace(/\D/g, "");
      const fallbackEmail = digits
        ? `${digits}@customer.amjewellers.local`
        : `${cust.customerCode.toLowerCase().replace(/[^a-z0-9]/g, "")}@customer.amjewellers.local`;
      const email =
        linkedUser?.email ||
        (cust.email || "").trim().toLowerCase() ||
        fallbackEmail;
      const token = crypto.randomBytes(24).toString("hex");
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      const invite = await prisma.accountInvitation.create({
        data: {
          organizationId: actor.organizationId,
          token,
          role: "CUSTOMER",
          email,
          displayName: linkedUser?.name || cust.name,
          customerId: cust.id,
          canViewBills: linkedUser?.canViewBills ?? true,
          expiresAt,
          createdById: actor.userId,
        },
      });

      return NextResponse.json({
        ok: true,
        invitePath: `/invite/${invite.token}`,
        email,
      });
    }

    if (body?.action === "TOGGLE_BILL_ACCESS") {
      const userId = String(body?.userId || "").trim();
      const canViewBills = Boolean(body?.canViewBills);
      if (!userId) {
        return NextResponse.json(
          { ok: false, error: "userId is required" },
          { status: 400 }
        );
      }
      await prisma.user.updateMany({
        where: {
          id: userId,
          organizationId: actor.organizationId,
          role: "CUSTOMER",
        },
        data: { canViewBills },
      });
      return NextResponse.json({ ok: true, userId, canViewBills });
    }

    if (body?.action === "BULK_CREATE_CUSTOMER_INVITES") {
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 30 * 24 * 3600 * 1000);
      const [allCustomers, existingUsers, pendingInvites] = await Promise.all([
        prisma.customer.findMany({
          where: { organizationId: actor.organizationId, isActive: true },
          select: { id: true, customerCode: true, name: true, phone: true, email: true },
        }),
        prisma.user.findMany({
          where: {
            organizationId: actor.organizationId,
            role: "CUSTOMER",
            customerId: { not: null },
          },
          select: { customerId: true },
        }),
        prisma.accountInvitation.findMany({
          where: {
            organizationId: actor.organizationId,
            role: "CUSTOMER",
            acceptedAt: null,
            expiresAt: { gt: now },
            customerId: { not: null },
          },
          select: { customerId: true },
        }),
      ]);

      const linkedIds = new Set(existingUsers.map((u) => u.customerId!));
      const pendingIds = new Set(pendingInvites.map((i) => i.customerId!));

      const toInvite = allCustomers.filter(
        (c) => !linkedIds.has(c.id) && !pendingIds.has(c.id)
      );

      if (toInvite.length > 0) {
        await prisma.accountInvitation.createMany({
          data: toInvite.map((c) => {
            const digits = (c.phone || "").replace(/\D/g, "");
            const fallbackEmail = digits
              ? `${digits}@customer.amjewellers.local`
              : `${c.customerCode.toLowerCase().replace(/[^a-z0-9]/g, "")}@customer.amjewellers.local`;
            return {
              organizationId: actor.organizationId,
              token: crypto.randomBytes(24).toString("hex"),
              role: "CUSTOMER",
              email: (c.email || "").trim().toLowerCase() || fallbackEmail,
              displayName: c.name,
              customerId: c.id,
              expiresAt,
              createdById: actor.userId,
            };
          }),
        });
      }

      return NextResponse.json({
        ok: true,
        createdCount: toInvite.length,
        totalCustomers: allCustomers.length,
      });
    }

    const role = String(body?.role || "") as "CUSTOMER" | "CAD_DESIGNER";
    const email = String(body?.email || "").trim().toLowerCase();
    const displayName = String(body?.displayName || "").trim();
    const customerId = body?.customerId ? String(body.customerId) : null;
    const linkedKarigarId = body?.linkedKarigarId
      ? String(body.linkedKarigarId)
      : null;

    if ((role !== "CUSTOMER" && role !== "CAD_DESIGNER") || !email || !displayName) {
      return NextResponse.json(
        { ok: false, error: "Role, email, and displayName are required" },
        { status: 400 }
      );
    }
    if (role === "CUSTOMER" && !customerId) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Customer accounts must be explicitly linked to a verified customerId",
        },
        { status: 400 }
      );
    }

    if (customerId) {
      const cust = await prisma.customer.findFirst({
        where: { id: customerId, organizationId: actor.organizationId },
      });
      if (!cust) {
        return NextResponse.json(
          { ok: false, error: "Customer not found in this business" },
          { status: 404 }
        );
      }
    }

    const token = crypto.randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    const canViewBills = role === "CUSTOMER" ? body?.canViewBills !== false : true;

    const invite = await prisma.accountInvitation.create({
      data: {
        organizationId: actor.organizationId,
        token,
        role,
        email,
        displayName,
        customerId,
        linkedKarigarId,
        canViewBills,
        expiresAt,
        createdById: actor.userId,
      },
    });

    return NextResponse.json({
      ok: true,
      invite,
      invitePath: `/invite/${token}`,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
