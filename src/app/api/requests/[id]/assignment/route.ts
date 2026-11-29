
import { randomUUID } from "node:crypto";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { z } from "zod";

import { authOptions } from "@/lib/auth";
import { isValidRequestStatusTransition } from "@/lib/domain/requests";
import { prisma } from "@/lib/prisma";

const assignmentSchema = z.object({
  assignedOfficerId: z.string().trim().min(1).max(191).nullable(),
});

const assignmentRoles = new Set([
  "PIO",
  "DEPARTMENT_ADMIN",
  "PLATFORM_ADMIN",
]);

const assignableStatuses = new Set([
  "SUBMITTED",
  "ROUTING",
  "ASSIGNED",
  "UNDER_REVIEW",
  "AWAITING_FEE",
  "AWAITING_THIRD_PARTY",
  "DRAFTING_RESPONSE",
  "AWAITING_APPROVAL",
]);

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

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = randomUUID();
  const { id } = await context.params;
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return errorResponse(
      requestId,
      401,
      "UNAUTHENTICATED",
      "Authentication is required.",
    );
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

  if (!actor?.isActive || !assignmentRoles.has(actor.role)) {
    return errorResponse(
      requestId,
      403,
      "FORBIDDEN",
      "Only a PIO, department administrator, or platform administrator can manage assignments.",
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return errorResponse(
      requestId,
      400,
      "BAD_REQUEST",
      "Invalid JSON body.",
    );
  }

  const parsed = assignmentSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_FAILED",
          message: "Invalid assignment information.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        requestId,
      },
      { status: 422 },
    );
  }

  const targetRequest = await prisma.rtiRequest.findUnique({
    where: { id },
    select: {
      id: true,
      departmentId: true,
      status: true,
      assignedOfficerId: true,
    },
  });

  if (!targetRequest) {
    return errorResponse(
      requestId,
      404,
      "NOT_FOUND",
      "RTI request not found.",
    );
  }

  const actorHasDepartmentAccess =
    actor.role === "PLATFORM_ADMIN" ||
    actor.memberships.some(
      (membership) =>
        membership.departmentId === targetRequest.departmentId,
    );

  if (!actorHasDepartmentAccess) {
    return errorResponse(
      requestId,
      403,
      "FORBIDDEN",
      "This request belongs to another department.",
    );
  }

  const assignedOfficerId = parsed.data.assignedOfficerId;

  if (assignedOfficerId) {
    const officer = await prisma.user.findFirst({
      where: {
        id: assignedOfficerId,
        role: "DEALING_OFFICER",
        isActive: true,
        memberships: {
          some: {
            departmentId: targetRequest.departmentId,
            isActive: true,
          },
        },
      },
      select: { id: true },
    });

    if (!officer) {
      return errorResponse(
        requestId,
        422,
        "INVALID_ASSIGNMENT",
        "Select an active Dealing Officer who belongs to this department.",
      );
    }
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.rtiRequest.findUnique({
        where: { id },
        select: {
          id: true,
          departmentId: true,
          status: true,
          assignedOfficerId: true,
        },
      });

      if (!current) {
        return { kind: "not_found" as const };
      }

      if (current.departmentId !== targetRequest.departmentId) {
        return { kind: "conflict" as const };
      }

      const assignmentChanged =
        current.assignedOfficerId !== assignedOfficerId;

      if (
        assignmentChanged &&
        !assignableStatuses.has(current.status)
      ) {
        return { kind: "invalid_status" as const };
      }

      if (assignedOfficerId) {
        const officer = await tx.user.findFirst({
          where: {
            id: assignedOfficerId,
            role: "DEALING_OFFICER",
            isActive: true,
            memberships: {
              some: {
                departmentId: current.departmentId,
                isActive: true,
              },
            },
          },
          select: { id: true },
        });

        if (!officer) {
          return { kind: "invalid_assignment" as const };
        }
      }

      if (assignmentChanged) {
        const statusChangesToAssigned =
          assignedOfficerId !== null &&
          current.status !== "ASSIGNED" &&
          isValidRequestStatusTransition(
            current.status,
            "ASSIGNED",
          );

        const nextStatus = statusChangesToAssigned
          ? "ASSIGNED"
          : current.status;

        const updated = await tx.rtiRequest.updateMany({
          where: {
            id,
            status: current.status,
            assignedOfficerId: current.assignedOfficerId,
          },
          data: {
            assignedOfficerId,
            ...(statusChangesToAssigned
              ? { status: "ASSIGNED" }
              : {}),
          },
        });

        if (updated.count !== 1) {
          return { kind: "conflict" as const };
        }

        if (statusChangesToAssigned) {
          await tx.requestStatusHistory.create({
            data: {
              requestId: id,
              fromStatus: current.status,
              toStatus: nextStatus,
              remarks: "Request assigned to a Dealing Officer.",
              changedBy: session.user.id,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: session.user.id,
            action: assignedOfficerId
              ? "REQUEST_ASSIGNED"
              : "REQUEST_UNASSIGNED",
            entityType: "RtiRequest",
            entityId: id,
            details: JSON.stringify({
              previousAssignedOfficerId:
                current.assignedOfficerId,
              assignedOfficerId,
              departmentId: current.departmentId,
              statusChanged: statusChangesToAssigned,
            }),
          },
        });
      } else if (
        assignedOfficerId &&
        current.status !== "ASSIGNED" &&
        isValidRequestStatusTransition(
          current.status,
          "ASSIGNED",
        )
      ) {
        const updated = await tx.rtiRequest.updateMany({
          where: {
            id,
            status: current.status,
            assignedOfficerId,
          },
          data: { status: "ASSIGNED" },
        });

        if (updated.count !== 1) {
          return { kind: "conflict" as const };
        }

        await tx.requestStatusHistory.create({
          data: {
            requestId: id,
            fromStatus: current.status,
            toStatus: "ASSIGNED",
            remarks: "Request assignment confirmed.",
            changedBy: session.user.id,
          },
        });
      }

      const saved = await tx.rtiRequest.findUnique({
        where: { id },
        select: {
          id: true,
          assignedOfficerId: true,
          status: true,
          assignedOfficer: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      });

      return saved
        ? { kind: "success" as const, data: saved }
        : { kind: "not_found" as const };
    });

    if (result.kind === "not_found") {
      return errorResponse(
        requestId,
        404,
        "NOT_FOUND",
        "RTI request not found.",
      );
    }

    if (result.kind === "conflict") {
      return errorResponse(
        requestId,
        409,
        "CONFLICT",
        "The request changed while its assignment was being updated. Refresh and try again.",
      );
    }

    if (result.kind === "invalid_assignment") {
      return errorResponse(
        requestId,
        422,
        "INVALID_ASSIGNMENT",
        "Select an active Dealing Officer who belongs to this department.",
      );
    }

    if (result.kind === "invalid_status") {
      return errorResponse(
        requestId,
        409,
        "INVALID_REQUEST_STATUS",
        "This request cannot be assigned or reassigned in its current status.",
      );
    }

    return NextResponse.json({
      ok: true,
      data: result.data,
      requestId,
    });
  } catch (error) {
    console.error(
      "Failed to update RTI request assignment:",
      error,
    );

    return errorResponse(
      requestId,
      500,
      "INTERNAL_ERROR",
      "Unable to update the request assignment.",
    );
  }
}
