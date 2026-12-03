import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  // Idempotent sample seed for local development/verification only
  const demoEmail = "demo-candidate@interviewiq.local";
  const existing = await prisma.user.findUnique({ where: { email: demoEmail } });
  if (!existing) {
    await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: demoEmail,
          name: "Demo Candidate",
          credits: 100,
          role: "user",
        },
      });
      await tx.creditTransaction.create({
        data: {
          userId: user.id,
          amount: 100,
          transactionType: "initial_grant",
          description: "Welcome credit grant",
          idempotencyKey: `initial-grant:${user.id}`,
        },
      });
    });
    console.log("Seeded demo candidate:", demoEmail);
  } else {
    console.log("Demo candidate already exists:", demoEmail);
  }
}

main()
  .catch((err) => {
    console.error("Seed error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
