
import { loadEnvConfig } from "@next/env";
import { hash } from "bcryptjs";
import { PrismaClient } from "../src/generated/prisma/client";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

loadEnvConfig(process.cwd());

const prisma = new PrismaClient();

async function main() {
  const email = "dealing.officer.test@soochna.local";
  const departmentId = "public-works";

  const rl = createInterface({ input: stdin, output: stdout });

  try {
    const password = await rl.question(
      "Enter a temporary password (minimum 12 characters): "
    );

    if (password.length < 12 || password.length > 72) {
      throw new Error("Password must contain 12–72 characters.");
    }

    if (
      !/[a-z]/.test(password) ||
      !/[A-Z]/.test(password) ||
      !/[0-9]/.test(password)
    ) {
      throw new Error(
        "Password must contain lowercase, uppercase, and a digit."
      );
    }

    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      throw new Error(
        "Test account already exists. No existing account was modified."
      );
    }

    const department = await prisma.department.findUnique({
      where: { id: departmentId },
    });

    if (!department) {
      throw new Error("Public Works Department was not found.");
    }

    const passwordHash = await hash(password, 12);

    const officer = await prisma.$transaction(async (tx) => {
      return tx.user.create({
        data: {
          name: "Test Dealing Officer",
          email,
          passwordHash,
          role: "DEALING_OFFICER",
          isActive: true,
          memberships: {
            create: {
              departmentId,
              isActive: true,
            },
          },
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
          memberships: {
            select: {
              department: {
                select: { name: true },
              },
              isActive: true,
            },
          },
        },
      });
    });

    console.log("\nTest Dealing Officer created successfully:");
    console.log(JSON.stringify(officer, null, 2));
  } finally {
    rl.close();
  }
}

main()
  .catch((error: unknown) => {
    console.error(
      "\nFailed to create test officer:",
      error instanceof Error ? error.message : error
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
