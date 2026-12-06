import {
  Prisma,
  PrismaClient,
  BookingStatus,
  Role,
  type AttendanceCorrection,
} from "@prisma/client";
import { z } from "zod";
import { getISTServiceDate } from "./service-date";

export class CorrectionError extends Error {}
export const correctionInput = z
  .object({
    bookingId: z.string().trim().min(1).max(128),
    requestId: z.string().uuid(),
    expectedStatus: z.enum([BookingStatus.SERVED, BookingStatus.NO_SHOW]),
    targetStatus: z.enum([BookingStatus.SERVED, BookingStatus.NO_SHOW]),
    expectedVersion: z.number().int().nonnegative().safe(),
    reason: z.string().trim().min(10).max(500),
  })
  .strict()
  .refine((input) => input.expectedStatus !== input.targetStatus, {
    message: "Choose the opposite finalized status",
  });
export type CorrectionInput = z.infer<typeof correctionInput>;

/** Server-only domain entry: actor identity comes from the authenticated session. */
export async function applyAttendanceCorrection(
  db: PrismaClient,
  actorId: string,
  raw: unknown,
): Promise<AttendanceCorrection> {
  const parsed = correctionInput.safeParse(raw);
  if (!parsed.success)
    throw new CorrectionError(
      "Invalid correction: use opposite finalized states, current version, and a reason of 10-500 characters",
    );
  const input = parsed.data;
  const replay = (receipt: AttendanceCorrection) => {
    if (
      receipt.bookingId !== input.bookingId ||
      receipt.fromStatus !== input.expectedStatus ||
      receipt.toStatus !== input.targetStatus ||
      receipt.fromVersion !== input.expectedVersion ||
      receipt.reason !== input.reason
    )
      throw new CorrectionError(
        "This request ID was already used for another correction",
      );
    return receipt;
  };
  const key = { actorId_requestId: { actorId, requestId: input.requestId } };
  try {
    return await db.$transaction(async (tx) => {
      const actor = await tx.user.findUnique({
        where: { id: actorId },
        select: { role: true },
      });
      if (actor?.role !== Role.KITCHEN)
        throw new CorrectionError("Unauthorized");
      const receipt = await tx.attendanceCorrection.findUnique({ where: key });
      if (receipt) return replay(receipt);
      const clock = await tx.$queryRaw<
        { now: Date }[]
      >`SELECT clock_timestamp() AS now`;
      const result = await tx.booking.updateMany({
        where: {
          id: input.bookingId,
          status: input.expectedStatus,
          attendanceVersion: input.expectedVersion,
          offering: {
            service: { serviceDate: { lte: getISTServiceDate(clock[0].now) } },
          },
        },
        data: { status: input.targetStatus },
      });
      if (result.count !== 1) {
        // A simultaneous identical request may have committed while we waited on its row.
        const accepted = await tx.attendanceCorrection.findUnique({
          where: key,
        });
        if (accepted) return replay(accepted);
        throw new CorrectionError(
          "Booking changed or cannot be corrected. Refresh and review its current status",
        );
      }
      return tx.attendanceCorrection.create({
        data: {
          bookingId: input.bookingId,
          actorId,
          requestId: input.requestId,
          fromStatus: input.expectedStatus,
          toStatus: input.targetStatus,
          fromVersion: input.expectedVersion,
          toVersion: input.expectedVersion + 1,
          reason: input.reason,
        },
      });
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const receipt = await db.attendanceCorrection.findUnique({ where: key });
      if (receipt) return replay(receipt);
    }
    throw error;
  }
}
