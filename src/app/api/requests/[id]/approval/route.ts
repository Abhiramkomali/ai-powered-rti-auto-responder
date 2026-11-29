
import { randomUUID } from "node:crypto";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { isValidRequestStatusTransition } from "@/lib/domain/requests";
import { prisma } from "@/lib/prisma";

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

export async function POST(
  _request: Request,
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

  if (!actor?.isActive || actor.role !== "PIO") {
    return errorResponse(
      requestId,
      403,
      "FORBIDDEN",
      "Only a PIO can approve a response.",
    );
  }

  const target = await prisma.rtiRequest.findUnique({
    where: { id },
    select: {
      id: true,
      departmentId: true,
    },
  });

  if (!target) {
    return errorResponse(
      requestId,
      404,
      "NOT_FOUND",
      "RTI request not found.",
    );
  }

  if (
    !actor.memberships.some(
      (membership) => membership.departmentId === target.departmentId,
    )
  ) {
    return errorResponse(
      requestId,
      403,
      "FORBIDDEN",
      "This request belongs to another department.",
    );
  }

  try {
    const approved = await prisma.$transaction(async (tx) => {
      const currentRequest = await tx.rtiRequest.findUnique({
        where: { id },
        select: { status: true },
      });

      if (!currentRequest) {
        throw new Error("APPROVAL_CONFLICT");
      }

      if (currentRequest.status !== "AWAITING_APPROVAL") {
        throw new Error("APPROVAL_STATUS_INVALID");
      }

      const canApprove = isValidRequestStatusTransition(
        currentRequest.status,
        "APPROVED",
        {
          feeResolved: false,
          thirdPartyConsultationComplete: false,
          transferAccepted: false,
          humanApprovalRecorded: true,
          approvedResponseExists: false,
        },
      );

      if (!canApprove) {
        throw new Error("APPROVAL_STATUS_INVALID");
      }

      const draft = await tx.rtiResponseDraft.findFirst({
        where: { requestId: id },
        orderBy: { updatedAt: "desc" },
      });

      if (!draft) {
        throw new Error("DRAFT_NOT_FOUND");
      }

      if (draft.status === "APPROVED") {
        throw new Error("DRAFT_ALREADY_APPROVED");
      }

      const draftUpdate = await tx.rtiResponseDraft.updateMany({
        where: {
          id: draft.id,
          status: draft.status,
        },
        data: {
          status: "APPROVED",
          approvedBy: session.user.id,
          approvedAt: new Date(),
        },
      });

      const requestUpdate = await tx.rtiRequest.updateMany({
        where: {
          id,
          status: "AWAITING_APPROVAL",
        },
        data: { status: "APPROVED" },
      });

      if (draftUpdate.count !== 1 || requestUpdate.count !== 1) {
        throw new Error("APPROVAL_CONFLICT");
      }

      const savedDraft = await tx.rtiResponseDraft.findUnique({
        where: { id: draft.id },
      });

      if (!savedDraft) {
        throw new Error("APPROVAL_CONFLICT");
      }

      await tx.requestStatusHistory.create({
        data: {
          requestId: id,
          fromStatus: currentRequest.status,
          toStatus: "APPROVED",
          remarks: "Response approved by an authorized PIO.",
          changedBy: session.user.id,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          action: "RESPONSE_APPROVED",
          entityType: "RtiResponseDraft",
          entityId: draft.id,
          details: JSON.stringify({ requestId: id }),
        },
      });

      return savedDraft;
    });

    return NextResponse.json({
      ok: true,
      data: approved,
      requestId,
    });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "DRAFT_NOT_FOUND") {
        return errorResponse(
          requestId,
          409,
          "CONFLICT",
          "A response draft is required before approval.",
        );
      }

      if (error.message === "DRAFT_ALREADY_APPROVED") {
        return errorResponse(
          requestId,
          409,
          "CONFLICT",
          "This response draft is already approved.",
        );
      }

      if (error.message === "APPROVAL_STATUS_INVALID") {
        return errorResponse(
          requestId,
          409,
          "CONFLICT",
          "The request must be awaiting approval before the PIO can approve it.",
        );
      }

      if (error.message === "APPROVAL_CONFLICT") {
        return errorResponse(
          requestId,
          409,
          "CONFLICT",
          "The request changed during approval. Please refresh and try again.",
        );
      }
    }

    console.error("Response approval failed:", error);

    return errorResponse(
      requestId,
      500,
      "INTERNAL_ERROR",
      "Unable to approve the response.",
    );
  }
}
