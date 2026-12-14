"use client";
import { useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { BookingStatus } from "@prisma/client";
import { correctAttendanceAction } from "@/app/actions";
import type { CorrectionInput } from "@/lib/attendance-corrections";
export type CorrectionHistory = {
  id: string;
  fromStatus: string;
  toStatus: string;
  reason: string;
  actorName: string;
  createdAt: string;
};
export function AttendanceCorrectionForm({
  bookingId,
  status,
  version,
  history,
}: {
  bookingId: string;
  status: "SERVED" | "NO_SHOW";
  version: number;
  history: CorrectionHistory[];
}) {
  const router = useRouter(),
    reasonId = useId();
  const [reason, setReason] = useState("");
  const [review, setReview] = useState<CorrectionInput | null>(null);
  const [pending, setPending] = useState(false),
    [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const confirmRef = useRef<HTMLButtonElement>(null);
  const target =
    status === BookingStatus.SERVED
      ? BookingStatus.NO_SHOW
      : BookingStatus.SERVED;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!review) {
      if (reason.trim().length < 10 || reason.trim().length > 500) {
        setError("Enter a reason of 10-500 characters.");
        return;
      }
      setReview({
        bookingId,
        expectedStatus: status,
        targetStatus: target,
        expectedVersion: version,
        reason: reason.trim(),
        requestId: crypto.randomUUID(),
      });
      setTimeout(() => confirmRef.current?.focus(), 0);
      return;
    }
    setPending(true);
    try {
      const result = await correctAttendanceAction(review);
      if (!result.ok) {
        setError(result.error);
        router.refresh();
        return;
      }
      setSuccess("Correction recorded. Attendance history has been updated.");
      setReview(null);
      setReason("");
      router.refresh();
    } catch {
      setError(
        "Could not confirm the correction. Retry with the same details or refresh to check its result.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <details className="max-w-sm rounded border border-neutral-300 p-2 text-xs">
      <summary className="cursor-pointer font-medium">
        Correct attendance / history
      </summary>
      <form onSubmit={submit} className="mt-3 space-y-2">
        <p>
          Correct {status} to {target}. This does not change plate stock.
        </p>
        <label htmlFor={reasonId} className="block font-medium">
          Reason for correction
        </label>
        <textarea
          id={reasonId}
          required
          minLength={10}
          maxLength={500}
          value={reason}
          disabled={pending}
          onChange={(event) => {
            setReason(event.target.value);
            setReview(null);
            setSuccess("");
          }}
          className="w-full rounded border border-neutral-300 p-2"
        />
        {review && (
          <p role="status">
            Confirm changing {review.expectedStatus} to {review.targetStatus}{" "}
            for this booking. Reason: {review.reason}
          </p>
        )}
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        {success && <p role="status">{success}</p>}
        <button
          ref={confirmRef}
          type="submit"
          disabled={pending}
          className="rounded border border-neutral-700 px-3 py-1.5 disabled:opacity-50"
        >
          {pending
            ? "Saving..."
            : review
              ? "Confirm correction"
              : "Review correction"}
        </button>
        {review && (
          <button
            type="button"
            disabled={pending}
            onClick={() => setReview(null)}
            className="ml-2 underline"
          >
            Cancel correction
          </button>
        )}
      </form>
      <h3 className="mt-4 font-semibold">
        Recent correction history (newest 20)
      </h3>
      {history.length === 0 ? (
        <p>No corrections recorded.</p>
      ) : (
        <ol className="mt-2 space-y-2">
          {history.map((entry) => (
            <li key={entry.id}>
              <p>
                {entry.fromStatus} to {entry.toStatus} - {entry.actorName} -{" "}
                <time dateTime={entry.createdAt}>
                  {new Date(entry.createdAt).toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  })}{" "}
                  IST
                </time>
              </p>
              <p>{entry.reason}</p>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}
