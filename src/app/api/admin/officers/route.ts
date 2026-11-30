
import { getServerSession } from "next-auth";
import { hash } from "bcryptjs";
import { z } from "zod";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const officerRoles = [
  "APIO",
  "DEALING_OFFICER",
  "PIO",
  "FIRST_APPELLATE_AUTHORITY",
  "DEPARTMENT_ADMIN",
] as const;

async function getPlatformAdmin() {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return { error: "Unauthorized", status: 401 } as const;
  }

  const admin = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { role: true, isActive: true },
  });

  if (!admin?.isActive || admin.role !== "PLATFORM_ADMIN") {
    return { error: "Forbidden", status: 403 } as const;
  }

  return { admin: true } as const;
}

const createOfficerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  password: z.string()
    .min(8)
    .max(72)
    .regex(/[a-z]/, "Password needs a lowercase letter.")
    .regex(/[A-Z]/, "Password needs an uppercase letter.")
    .regex(/\d/, "Password needs a number."),
  role: z.enum(officerRoles),
  departmentId: z.string().min(1),
});

const updateOfficerSchema = z.object({
  userId: z.string().min(1),
  isActive: z.boolean(),
});

export async function GET() {
  const authorization = await getPlatformAdmin();

  if ("error" in authorization) {
    return Response.json(
      { error: authorization.error },
      { status: authorization.status },
    );
  }

  const [officers, departments] = await Promise.all([
    prisma.user.findMany({
      where: { role: { in: [...officerRoles] } },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        memberships: {
          select: {
            id: true,
            isActive: true,
            department: {
              select: { id: true, name: true },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.department.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return Response.json({ officers, departments });
}

export async function POST(request: Request) {
  const authorization = await getPlatformAdmin();

  if ("error" in authorization) {
    return Response.json(
      { error: authorization.error },
      { status: authorization.status },
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createOfficerSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      { error: "Invalid officer details.", details: parsed.error.flatten() },
      { status: 422 },
    );
  }

  const { name, password, role, departmentId } = parsed.data;
  const email = parsed.data.email.trim().toLowerCase();

  try {
    const department = await prisma.department.findUnique({
      where: { id: departmentId },
      select: { id: true },
    });

    if (!department) {
      return Response.json(
        { error: "Department not found." },
        { status: 404 },
      );
    }

    const passwordHash = await hash(password, 12);

    const officer = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name,
          email,
          passwordHash,
          role,
          isActive: true,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
        },
      });

      await tx.departmentMembership.create({
        data: {
          userId: user.id,
          departmentId,
          isActive: true,
        },
      });

      return user;
    });

    return Response.json(
      { message: "Officer account created successfully.", officer },
      { status: 201 },
    );
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return Response.json(
        { error: "An account already exists with this email." },
        { status: 409 },
      );
    }

    console.error("Officer creation failed:", error);

    return Response.json(
      { error: "Unable to create officer account." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  const authorization = await getPlatformAdmin();

  if ("error" in authorization) {
    return Response.json(
      { error: authorization.error },
      { status: authorization.status },
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = updateOfficerSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      { error: "Invalid account update." },
      { status: 422 },
    );
  }

  const target = await prisma.user.findUnique({
    where: { id: parsed.data.userId },
    select: { id: true, role: true },
  });

  if (!target || !officerRoles.includes(target.role as typeof officerRoles[number])) {
    return Response.json(
      { error: "Officer account not found." },
      { status: 404 },
    );
  }

  const officer = await prisma.user.update({
    where: { id: target.id },
    data: { isActive: parsed.data.isActive },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
    },
  });

  return Response.json({
    message: parsed.data.isActive
      ? "Officer account activated."
      : "Officer account deactivated.",
    officer,
  });
}
