
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import OfficerManagement from "./officer-management";

export const instant = false;

export default async function AdminOfficersPage() {
  await connection();

  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    redirect("/login");
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { role: true, isActive: true },
  });

  if (!user?.isActive) {
    redirect("/login");
  }

  if (user.role !== "PLATFORM_ADMIN") {
    redirect(
      user.role === "CITIZEN"
        ? "/citizen/dashboard"
        : "/officer/dashboard",
    );
  }

  return <OfficerManagement />;
}
