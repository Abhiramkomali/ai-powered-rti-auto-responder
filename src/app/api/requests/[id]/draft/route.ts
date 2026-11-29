import { randomUUID } from "node:crypto";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { z } from "zod";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const draftSchema = z.object({
  content: z.string().trim().min(20).max(30000),
  aiGenerated: z.boolean().optional(),
});

const draftRoles = new Set([
  "PIO",
  "DEALING_OFFICER",
  "DEPARTMENT_ADMIN",
  "PLATFORM_ADMIN",
]);

async function getAuthorizedActor(id: string) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return { session: null, actor: null, request: null };
  }

  const actor = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      role: true,
      isActive: true,
      memberships: {
        where: { isActive: true },
        select: { departmentId: true },
      },
    },
  });

  const targetRequest = await prisma.rtiRequest.findUnique({
    where: { id },
    select: {
      id: true,
      departmentId: true,
      status: true,
      assignedOfficerId: true,
    },
  });

  return { session, actor, request: targetRequest };
}

function canAccessDrafts(
  actor: NonNullable<Awaited<ReturnType<typeof getAuthorizedActor>>["actor"]>,
  userId: string,
  targetRequest: NonNullable<Awaited<ReturnType<typeof getAuthorizedActor>>["request"]>,
) {
  if (!actor.isActive || !draftRoles.has(actor.role)) {
    return false;
  }

  if (actor.role === "PLATFORM_ADMIN") {
    return true;
  }

  const belongsToDepartment = actor.memberships.some(
    (membership) => membership.departmentId === targetRequest.departmentId,
  );

  if (!belongsToDepartment) {
    return false;
  }

  if (
    actor.role === "DEALING_OFFICER" &&
    targetRequest.assignedOfficerId !== userId
  ) {
    return false;
  }

  return true;
}

function errorResponse(
  requestId: string,
  status: number,
  code: string,
  message: string,
) {
  return NextResponse.json(
    { ok: false, error: { code, message }, requestId },
    { status },
  );
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = randomUUID();
  const { id } = await context.params;
  const { session, actor, request: targetRequest } =
    await getAuthorizedActor(id);

  if (!session?.user?.id || !actor?.isActive) {
    return errorResponse(
      requestId,
      401,
      "UNAUTHENTICATED",
      "Authentication is required.",
    );
  }

  if (!targetRequest) {
    return errorResponse(
      requestId,
      404,
      "NOT_FOUND",
      "RTI request not found.",
    );
  }

  if (!canAccessDrafts(actor, session.user.id, targetRequest)) {
    return errorResponse(
      requestId,
      403,
      "FORBIDDEN",
      "You do not have access to drafts for this request.",
    );
  }

  const drafts = await prisma.rtiResponseDraft.findMany({
    where: { requestId: id },
    orderBy: { updatedAt: "desc" },
  });

  return NextResponse.json({ ok: true, data: drafts, requestId });
}

export async function POST(
  httpRequest: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = randomUUID();
  const { id } = await context.params;
  const { session, actor, request: targetRequest } =
    await getAuthorizedActor(id);

  if (!session?.user?.id || !actor?.isActive) {
    return errorResponse(
      requestId,
      401,
      "UNAUTHENTICATED",
      "Authentication is required.",
    );
  }

  if (!targetRequest) {
    return errorResponse(
      requestId,
      404,
      "NOT_FOUND",
      "RTI request not found.",
    );
  }

  if (!canAccessDrafts(actor, session.user.id, targetRequest)) {
    return errorResponse(
      requestId,
      403,
      "FORBIDDEN",
      "Drafting access is not available for this request.",
    );
  }

  let body: unknown;

  try {
    body = await httpRequest.json();
  } catch {
    return errorResponse(
      requestId,
      400,
      "BAD_REQUEST",
      "Invalid JSON body.",
    );
  }

  const parsed = draftSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_FAILED",
          message: "Invalid response draft.",
          fieldErrors: parsed.error.flatten().fieldErrors as Record<
            string,
            string[]
          >,
        },
        requestId,
      },
      { status: 422 },
    );
  }

  const draft = await prisma.$transaction(async (tx) => {
    const saved = await tx.rtiResponseDraft.create({
      data: {
        requestId: id,
        content: parsed.data.content,
        aiGenerated: parsed.data.aiGenerated ?? false,
        status: "DRAFT",
        createdBy: session.user.id,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: session.user.id,
        action: "RESPONSE_DRAFT_SAVED",
        entityType: "RtiResponseDraft",
        entityId: saved.id,
        details: JSON.stringify({
          requestId: id,
          aiGenerated: saved.aiGenerated,
        }),
      },
    });

    return saved;
  });

  return NextResponse.json(
    { ok: true, data: draft, requestId },
    { status: 201 },
  );
}
