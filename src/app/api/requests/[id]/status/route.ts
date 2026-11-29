import { randomUUID } from "node:crypto";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { z } from "zod";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  isValidRequestStatusTransition,
  requestStatuses,
  type RequestStatus,
} from "@/lib/domain/requests";

const officerRoles = new Set([
  "APIO",
  "DEALING_OFFICER",
  "PIO",
  "FIRST_APPELLATE_AUTHORITY",
  "DEPARTMENT_ADMIN",
  "PLATFORM_ADMIN",
]);

const statusSchema = z.object({
  status: z.enum(requestStatuses),
  remarks: z.string().trim().max(2000).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = randomUUID();
  const { id } = await context.params;
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return NextResponse.json(
      { ok: false, error: { code: "UNAUTHENTICATED", message: "Authentication is required." }, requestId },
      { status: 401 },
    );
  }

  const actor = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      role: true,
      isActive: true,
      memberships: { where: { isActive: true }, select: { departmentId: true } },
    },
  });

  if (!actor?.isActive || !officerRoles.has(actor.role)) {
    return NextResponse.json(
      { ok: false, error: { code: "FORBIDDEN", message: "Officer access is required." }, requestId },
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "BAD_REQUEST", message: "Invalid JSON body." }, requestId },
      { status: 400 },
    );
  }

  const parsed = statusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "VALIDATION_FAILED", message: "Invalid status information.", fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]> }, requestId },
      { status: 422 },
    );
  }

  const existing = await prisma.rtiRequest.findUnique({
    where: { id },
    select: {
      id: true,
      departmentId: true,
      status: true,
      assignedOfficerId: true,
    },
  });

  if (!existing) {
    return NextResponse.json(
      { ok: false, error: { code: "NOT_FOUND", message: "RTI request not found." }, requestId },
      { status: 404 },
    );
  }

  const membershipDepartmentIds = new Set(
    actor.memberships.map((membership) => membership.departmentId),
  );
  if (actor.role !== "PLATFORM_ADMIN" && !membershipDepartmentIds.has(existing.departmentId)) {
    return NextResponse.json(
      { ok: false, error: { code: "FORBIDDEN", message: "This request belongs to another department." }, requestId },
      { status: 403 },
    );
  }

  if (
    actor.role === "DEALING_OFFICER" &&
    existing.assignedOfficerId !== session.user.id
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "FORBIDDEN",
          message: "You can only update requests assigned to you.",
        },
        requestId,
      },
      { status: 403 },
    );
  }

  const toStatus: RequestStatus = parsed.data.status;
  const dealingOfficerTransitions: Partial<
    Record<RequestStatus, readonly RequestStatus[]>
  > = {
    ASSIGNED: ["UNDER_REVIEW"],
    UNDER_REVIEW: ["DRAFTING_RESPONSE"],
    DRAFTING_RESPONSE: ["AWAITING_APPROVAL"],
    AWAITING_APPROVAL: ["DRAFTING_RESPONSE"],
  };
  const dealingOfficerCanTransition =
    actor.role === "DEALING_OFFICER" &&
    (dealingOfficerTransitions[existing.status] ?? []).includes(toStatus);
  const departmentAdminCanTransition =
    actor.role === "DEPARTMENT_ADMIN" &&
    ((existing.status === "SUBMITTED" && toStatus === "ROUTING") ||
      (existing.status === "ROUTING" &&
        toStatus === "ASSIGNED" &&
        existing.assignedOfficerId !== null));
  const roleCanTransition =
    actor.role === "PLATFORM_ADMIN" ||
    actor.role === "PIO" ||
    dealingOfficerCanTransition ||
    departmentAdminCanTransition;

  if (!roleCanTransition) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "FORBIDDEN",
          message:
            "Your role is not authorized to make this request status change.",
        },
        requestId,
      },
      { status: 403 },
    );
  }

  if (toStatus === "APPROVED" || toStatus === "RESPONSE_ISSUED") {
    if (actor.role !== "PIO") {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "FORBIDDEN",
            message:
              "Only an authorized PIO can approve or issue a response.",
          },
          requestId,
        },
        { status: 403 },
      );
    }

    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "CONFLICT",
          message:
            "Use the dedicated approval or issuance action to complete this response workflow.",
        },
        requestId,
      },
      { status: 409 },
    );
  }

  if (!isValidRequestStatusTransition(existing.status, toStatus, {
    feeResolved: false,
    thirdPartyConsultationComplete: false,
    transferAccepted: false,
    humanApprovalRecorded: false,
    approvedResponseExists: false,
  })) {
    return NextResponse.json(
      { ok: false, error: { code: "CONFLICT", message: `Status cannot change from ${existing.status} to ${toStatus}.` }, requestId },
      { status: 409 },
    );
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.rtiRequest.updateMany({
        where: {
          id,
          status: existing.status,
          ...(actor.role === "DEALING_OFFICER"
            ? { assignedOfficerId: session.user.id }
            : {}),
        },
        data: { status: toStatus },
      });

      if (saved.count !== 1) {
        return null;
      }

      await tx.requestStatusHistory.create({
        data: {
          requestId: id,
          fromStatus: existing.status,
          toStatus,
          remarks: parsed.data.remarks,
          changedBy: session.user.id,
        },
      });

      return tx.rtiRequest.findUnique({
        where: { id },
        select: { id: true, status: true, submittedAt: true },
      });
    });

    if (!updated) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "CONFLICT",
            message:
              "The request status or assignment changed. Refresh and try again.",
          },
          requestId,
        },
        { status: 409 },
      );
    }

    return NextResponse.json(
      { ok: true, data: updated, requestId },
      { status: 200 },
    );
  } catch (error) {
    console.error("Failed to update RTI status:", error);
    return NextResponse.json(
      { ok: false, error: { code: "INTERNAL_ERROR", message: "Unable to update the request status." }, requestId },
      { status: 500 },
    );
  }
}
