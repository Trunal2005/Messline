ALTER TABLE "Booking" ADD COLUMN "attendanceVersion" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE "AttendanceCorrection" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "fromStatus" "BookingStatus" NOT NULL,
  "toStatus" "BookingStatus" NOT NULL,
  "fromVersion" INTEGER NOT NULL,
  "toVersion" INTEGER NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttendanceCorrection_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AttendanceCorrection_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AttendanceCorrection_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "attendance_correction_transition" CHECK (
    "fromStatus" IN ('SERVED', 'NO_SHOW') AND "toStatus" IN ('SERVED', 'NO_SHOW') AND
    "fromStatus" <> "toStatus" AND "toVersion" = "fromVersion" + 1 AND
    "fromVersion" >= 0 AND length(trim("reason")) BETWEEN 10 AND 500
  )
);
CREATE UNIQUE INDEX "AttendanceCorrection_actorId_requestId_key" ON "AttendanceCorrection"("actorId", "requestId");
CREATE INDEX "AttendanceCorrection_bookingId_createdAt_idx" ON "AttendanceCorrection"("bookingId", "createdAt");
-- Cover all status writers, including bulk finalization and legacy callers; prevent ABA.
CREATE FUNCTION advance_attendance_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW."attendanceVersion" := OLD."attendanceVersion" + 1;
  ELSIF NEW."attendanceVersion" IS DISTINCT FROM OLD."attendanceVersion" THEN
    RAISE EXCEPTION 'Attendance version changes require a status transition';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER booking_attendance_version BEFORE UPDATE ON "Booking"
  FOR EACH ROW EXECUTE FUNCTION advance_attendance_version();
CREATE FUNCTION preserve_attendance_correction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Attendance correction history is append-only'; END;
$$;
CREATE TRIGGER immutable_attendance_correction BEFORE UPDATE OR DELETE ON "AttendanceCorrection"
  FOR EACH ROW EXECUTE FUNCTION preserve_attendance_correction();
