import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { PrismaClient, Role, BookingStatus, Meal } from "@prisma/client";
import {
  applyAttendanceCorrection,
  CorrectionError,
} from "../lib/attendance-corrections";
import { getISTServiceDate } from "../lib/service-date";

const url = process.env.ATTENDANCE_TEST_DATABASE_URL;
test(
  "PostgreSQL finalized attendance corrections",
  { skip: !url },
  async (t) => {
    if (!["localhost", "127.0.0.1"].includes(new URL(url!).hostname))
      throw new Error("Use a dedicated local test database");
    const db = new PrismaClient({ datasources: { db: { url } } });
    const prefix = randomUUID();
    const kitchen = await db.user.create({
      data: {
        name: "Kitchen fixture",
        email: `${prefix}-kitchen@local.test`,
        password: "not-a-login-hash",
        role: Role.KITCHEN,
      },
    });
    const student = await db.user.create({
      data: {
        name: "Student fixture",
        email: `${prefix}-student@local.test`,
        password: "not-a-login-hash",
        role: Role.STUDENT,
      },
    });
    const secretary = await db.user.create({
      data: {
        name: "Secretary fixture",
        email: `${prefix}-secretary@local.test`,
        password: "not-a-login-hash",
        role: Role.SECRETARY,
      },
    });
    const item = await db.menuItem.create({
      data: {
        name: "Test meal",
        description: "Fixture",
        ingredients: "Fixture",
        included: true,
      },
    });
    async function fixture(
      status: BookingStatus = BookingStatus.SERVED,
      future = false,
    ) {
      const today = getISTServiceDate();
      const date = future ? new Date(today.getTime() + 86400000) : today;
      const service = await db.service.upsert({
        where: { meal_serviceDate: { meal: Meal.LUNCH, serviceDate: date } },
        create: {
          meal: Meal.LUNCH,
          serviceDate: date,
          cutoffAt: new Date(Date.now() - 60000),
          published: true,
        },
        update: {},
      });
      const dish = await db.menuItem.create({
        data: {
          name: `Fixture ${randomUUID()}`,
          description: "Fixture",
          ingredients: "Fixture",
          included: true,
        },
      });
      const offering = await db.offering.create({
        data: {
          serviceId: service.id,
          menuItemId: dish.id,
          quantityTotal: 20,
          quantityLeft: 10,
        },
      });
      const booking = await db.booking.create({
        data: { userId: student.id, offeringId: offering.id, count: 2, status },
      });
      return { booking, offering };
    }
    const input = (bookingId: string, extra = {}) => ({
      bookingId,
      requestId: randomUUID(),
      expectedStatus: "SERVED",
      targetStatus: "NO_SHOW",
      expectedVersion: 0,
      reason: "Correcting a kitchen operator mistake",
      ...extra,
    });
    try {
      await t.test(
        "roles, invalid transitions, reasons, future and unfinalized rows are denied",
        async () => {
          const { booking } = await fixture();
          for (const actor of [student.id, secretary.id, "missing-user"])
            await assert.rejects(
              applyAttendanceCorrection(db, actor, input(booking.id)),
              /Unauthorized/,
            );
          for (const extra of [
            { reason: "   " },
            { targetStatus: "BOOKED" },
            { targetStatus: "CANCELLED" },
            { targetStatus: "SERVED" },
            { expectedVersion: -1 },
          ])
            await assert.rejects(
              applyAttendanceCorrection(
                db,
                kitchen.id,
                input(booking.id, extra),
              ),
              CorrectionError,
            );
          for (const status of [
            BookingStatus.BOOKED,
            BookingStatus.CANCELLED,
          ]) {
            const row = await fixture(status);
            await assert.rejects(
              applyAttendanceCorrection(db, kitchen.id, input(row.booking.id)),
              /cannot be corrected/,
            );
          }
          const future = await fixture(BookingStatus.SERVED, true);
          await assert.rejects(
            applyAttendanceCorrection(db, kitchen.id, input(future.booking.id)),
            /cannot be corrected/,
          );
        },
      );
      await t.test(
        "identical duplicate requests share one immutable receipt and preserve stock",
        async () => {
          const { booking, offering } = await fixture(),
            request = input(booking.id);
          const [a, b] = await Promise.all([
            applyAttendanceCorrection(db, kitchen.id, request),
            applyAttendanceCorrection(db, kitchen.id, request),
          ]);
          assert.equal(a.id, b.id);
          assert.equal(
            (await applyAttendanceCorrection(db, kitchen.id, request)).id,
            a.id,
          );
          assert.equal(
            await db.attendanceCorrection.count({
              where: { bookingId: booking.id },
            }),
            1,
          );
          const final = await db.booking.findUniqueOrThrow({
            where: { id: booking.id },
          });
          assert.equal(final.status, "NO_SHOW");
          assert.equal(final.attendanceVersion, 1);
          assert.equal(final.count, 2);
          assert.equal(
            (
              await db.offering.findUniqueOrThrow({
                where: { id: offering.id },
              })
            ).quantityLeft,
            10,
          );
          await assert.rejects(
            applyAttendanceCorrection(db, kitchen.id, {
              ...request,
              reason: "A different request using the same key",
            }),
            /already used/,
          );
          await assert.rejects(
            db.attendanceCorrection.update({
              where: { id: a.id },
              data: { reason: "Tampered history" },
            }),
          );
          await assert.rejects(
            db.attendanceCorrection.delete({ where: { id: a.id } }),
          );
          assert.equal(
            (
              await db.attendanceCorrection.findUniqueOrThrow({
                where: { id: a.id },
              })
            ).reason,
            request.reason,
          );
        },
      );
      await t.test(
        "competing requests accept once, and version fences an ABA status cycle",
        async () => {
          const { booking } = await fixture();
          const results = await Promise.allSettled([
            applyAttendanceCorrection(db, kitchen.id, input(booking.id)),
            applyAttendanceCorrection(db, kitchen.id, input(booking.id)),
          ]);
          assert.equal(
            results.filter((r) => r.status === "fulfilled").length,
            1,
          );
          await applyAttendanceCorrection(
            db,
            kitchen.id,
            input(booking.id, {
              expectedStatus: "NO_SHOW",
              targetStatus: "SERVED",
              expectedVersion: 1,
            }),
          );
          assert.equal(
            (await db.booking.findUniqueOrThrow({ where: { id: booking.id } }))
              .attendanceVersion,
            2,
          );
          await assert.rejects(
            applyAttendanceCorrection(db, kitchen.id, input(booking.id)),
            /Booking changed/,
          );
        },
      );
      await t.test(
        "legacy bulk finalization participates in the version fence",
        async () => {
          const { booking, offering } = await fixture(BookingStatus.BOOKED);
          const results = await Promise.allSettled([
            db.booking.updateMany({
              where: { id: booking.id, status: "BOOKED" },
              data: { status: "NO_SHOW" },
            }),
            applyAttendanceCorrection(db, kitchen.id, input(booking.id)),
          ]);
          assert.equal(results[0].status, "fulfilled");
          assert.equal(results[1].status, "rejected");
          const final = await db.booking.findUniqueOrThrow({
            where: { id: booking.id },
          });
          assert.equal(final.status, "NO_SHOW");
          assert.equal(final.attendanceVersion, 1);
          assert.equal(
            await db.attendanceCorrection.count({
              where: { bookingId: booking.id },
            }),
            0,
          );
          assert.equal(
            (
              await db.offering.findUniqueOrThrow({
                where: { id: offering.id },
              })
            ).quantityLeft,
            10,
          );
        },
      );
      await t.test(
        "audit insertion failure rolls back status and version",
        async () => {
          const { booking } = await fixture();
          await db.$executeRawUnsafe(
            `CREATE FUNCTION test_reject_attendance_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Simulated audit failure'; END; $$`,
          );
          await db.$executeRawUnsafe(
            `CREATE TRIGGER test_reject_attendance_insert BEFORE INSERT ON "AttendanceCorrection" FOR EACH ROW EXECUTE FUNCTION test_reject_attendance_insert()`,
          );
          try {
            await assert.rejects(
              applyAttendanceCorrection(db, kitchen.id, input(booking.id)),
            );
            const final = await db.booking.findUniqueOrThrow({
              where: { id: booking.id },
            });
            assert.equal(final.status, "SERVED");
            assert.equal(final.attendanceVersion, 0);
          } finally {
            await db.$executeRawUnsafe(
              `DROP TRIGGER test_reject_attendance_insert ON "AttendanceCorrection"`,
            );
            await db.$executeRawUnsafe(
              `DROP FUNCTION test_reject_attendance_insert()`,
            );
          }
        },
      );
    } finally {
      await db.$disconnect();
    }
  },
);
