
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
      "Only a PIO can issue a response.",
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
    const finalResponse = await prisma.$transaction(async (tx) => {
      const currentRequest = await tx.rtiRequest.findUnique({
        where: { id },
        select: {
          status: true,
          finalResponse: true,
        },
      });

      if (!currentRequest) {
        throw new Error("ISSUE_CONFLICT");
      }

      if (currentRequest.finalResponse) {
        throw new Error("RESPONSE_ALREADY_ISSUED");
      }

      if (currentRequest.status !== "APPROVED") {
        throw new Error("REQUEST_NOT_APPROVED");
      }

      const canIssue = isValidRequestStatusTransition(
        currentRequest.status,
        "RESPONSE_ISSUED",
        {
          feeResolved: false,
          thirdPartyConsultationComplete: false,
          transferAccepted: false,
          humanApprovalRecorded: false,
          approvedResponseExists: true,
        },
      );

      if (!canIssue) {
        throw new Error("REQUEST_NOT_APPROVED");
      }

      const draft = await tx.rtiResponseDraft.findFirst({
        where: {
          requestId: id,
          status: "APPROVED",
        },
        orderBy: { approvedAt: "desc" },
      });

      if (!draft) {
        throw new Error("APPROVED_DRAFT_NOT_FOUND");
      }

      const requestUpdate = await tx.rtiRequest.updateMany({
        where: {
          id,
          status: "APPROVED",
        },
        data: { status: "RESPONSE_ISSUED" },
      });

      if (requestUpdate.count !== 1) {
        throw new Error("ISSUE_CONFLICT");
      }

      const saved = await tx.rtiFinalResponse.create({
        data: {
          requestId: id,
          draftId: draft.id,
          content: draft.content,
          issuedBy: session.user.id,
        },
      });

      await tx.requestStatusHistory.create({
        data: {
          requestId: id,
          fromStatus: "APPROVED",
          toStatus: "RESPONSE_ISSUED",
          remarks: "Approved response issued to the citizen.",
          changedBy: session.user.id,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          action: "FINAL_RESPONSE_ISSUED",
          entityType: "RtiFinalResponse",
          entityId: saved.id,
          details: JSON.stringify({
            requestId: id,
            draftId: draft.id,
          }),
        },
      });

      return saved;
    });

    return NextResponse.json({
      ok: true,
      data: finalResponse,
      requestId,
    });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "RESPONSE_ALREADY_ISSUED") {
        return errorResponse(
          requestId,
          409,
          "CONFLICT",
          "A final response has already been issued.",
        );
      }

      if (error.message === "REQUEST_NOT_APPROVED") {
        return errorResponse(
          requestId,
          409,
          "CONFLICT",
          "The request must be approved before a response can be issued.",
        );
      }

      if (error.message === "APPROVED_DRAFT_NOT_FOUND") {
        return errorResponse(
          requestId,
          409,
          "CONFLICT",
          "An approved response draft is required before issue.",
        );
      }

      if (error.message === "ISSUE_CONFLICT") {
        return errorResponse(
          requestId,
          409,
          "CONFLICT",
          "The request changed during issuance. Please refresh and try again.",
        );
      }
    }

    console.error("Final response issuance failed:", error);

    return errorResponse(
      requestId,
      500,
      "INTERNAL_ERROR",
      "Unable to issue the final response.",
    );
  }
}
