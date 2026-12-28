import { prisma } from "../lib/db";
import { verifyDomainInvariants } from "../lib/invariants";

async function main() {
  try {
    const report = await verifyDomainInvariants(prisma);
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) {
      console.error(
        `Invariant verification FAILED with ${report.totalViolations} violation(s).`,
      );
      process.exitCode = 1;
    } else {
      console.log("All 7 domain invariants PASSED.");
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Failed to run invariant verifier:", err instanceof Error ? err.message : err);
  process.exit(1);
});
