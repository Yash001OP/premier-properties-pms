import { JobStatus, JobType } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { requireAuth } from "@/server/auth/session";
import { assertPermission } from "@/server/authorization/policy";
import { ForbiddenError } from "@/server/http/errors";
import { ok, withApiHandler } from "@/server/http/response";
import {
  isLondonComplianceReminderHour,
  runComplianceReminderSweep,
} from "@/server/modules/compliance/compliance.service";


export const POST = withApiHandler(async (request) => {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");
  const force = request.nextUrl.searchParams.get("force") === "true";
  let companyId: string | undefined;

  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    companyId = request.nextUrl.searchParams.get("companyId") ?? undefined;
  } else {
    const ctx = await requireAuth(request);
    assertPermission(ctx, "compliance:write");
    companyId = ctx.companyId;
  }

  const now = new Date();
  if (!force && !isLondonComplianceReminderHour(now)) {
    throw new ForbiddenError(
      "Compliance reminder job runs at 07:00 Europe/London (pass force=true to override)"
    );
  }

  const job = await prisma.backgroundJob.create({
    data: {
      companyId: companyId ?? null,
      jobType: JobType.COMPLIANCE_REMINDER,
      payloadJson: { scheduledFor: "07:00", timeZone: "Europe/London", force },
      status: JobStatus.RUNNING,
      attempts: 1,
      runAt: now,
    },
  });

  try {
    const result = await runComplianceReminderSweep(companyId, now);
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: JobStatus.COMPLETED,
        completedAt: new Date(),
        resultJson: result,
      },
    });
    return ok({ jobId: job.id, ...result });
  } catch (error) {
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: JobStatus.FAILED,
        lastError: error instanceof Error ? error.message : "Unknown error",
        completedAt: new Date(),
      },
    });
    throw error;
  }
});
