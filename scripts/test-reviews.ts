import assert from "node:assert/strict";
import {
  clampReviewPage,
  computeDishQualityTrends,
  moderationActionSchema,
  parseQualityWindow,
  parseReviewSort,
  reviewSubmissionSchema,
} from "../lib/reviews";

function testReviewValidationAndControls() {
  const valid = reviewSubmissionSchema.safeParse({
    dishId: "dish-1",
    stars: "5",
    body: "  Great lunch!  ",
  });
  assert.equal(valid.success, true);
  if (valid.success) {
    assert.equal(valid.data.stars, 5);
    assert.equal(valid.data.body, "Great lunch!");
  }

  const badStars = reviewSubmissionSchema.safeParse({
    dishId: "dish-1",
    stars: "6",
  });
  assert.equal(badStars.success, false);

  assert.equal(parseReviewSort("highest"), "highest");
  assert.equal(parseReviewSort("lowest"), "lowest");
  assert.equal(parseReviewSort("unknown"), "newest");

  assert.equal(clampReviewPage("0", 5), 1);
  assert.equal(clampReviewPage("99", 5), 5);
  assert.equal(clampReviewPage("abc", 5), 1);
  assert.equal(clampReviewPage("3", 5), 3);

  assert.equal(parseQualityWindow("60"), 60);
  assert.equal(parseQualityWindow("90"), 90);
  assert.equal(parseQualityWindow("15"), 30);
}

function testModerationSchema() {
  const missingReason = moderationActionSchema.safeParse({
    reviewId: "r1",
    hidden: true,
    reason: "no",
  });
  assert.equal(missingReason.success, false);

  const validHide = moderationActionSchema.safeParse({
    reviewId: "r1",
    hidden: true,
    reason: "Contains abusive language",
  });
  assert.equal(validHide.success, true);

  const validRestore = moderationActionSchema.safeParse({
    reviewId: "r1",
    hidden: false,
  });
  assert.equal(validRestore.success, true);
}

function testQualityTrendAggregation() {
  const now = new Date("2026-12-28T06:00:00.000Z");
  const dishes = [
    { id: "d1", name: "Sambar", active: true },
    { id: "d2", name: "Poha", active: true },
  ];
  const reviews = [
    // Current window for Sambar: 2 visible (avg 2.5), 1 hidden (ignored), 1 verified
    { menuItemId: "d1", stars: 2, verifiedDiner: true, hidden: false, createdAt: new Date("2026-12-20T00:00:00.000Z") },
    { menuItemId: "d1", stars: 3, verifiedDiner: false, hidden: false, createdAt: new Date("2026-12-21T00:00:00.000Z") },
    { menuItemId: "d1", stars: 5, verifiedDiner: true, hidden: true, createdAt: new Date("2026-12-22T00:00:00.000Z") },
    // Previous window for Sambar: avg 4.0 -> delta -1.5
    { menuItemId: "d1", stars: 4, verifiedDiner: true, hidden: false, createdAt: new Date("2026-11-10T00:00:00.000Z") },
    // Current window for Poha: avg 5.0, 100% verified
    { menuItemId: "d2", stars: 5, verifiedDiner: true, hidden: false, createdAt: new Date("2026-12-22T00:00:00.000Z") },
  ];
  const complaints = [
    { menuItemId: "d1", createdAt: new Date("2026-12-20T00:00:00.000Z") },
    { menuItemId: "d1", createdAt: new Date("2026-12-23T00:00:00.000Z") },
  ];

  const rows = computeDishQualityTrends(dishes, reviews, complaints, 30, now);
  assert.equal(rows[0].menuItemId, "d1");
  assert.equal(rows[0].averageStars, 2.5);
  assert.equal(rows[0].previousAverageStars, 4);
  assert.equal(rows[0].ratingDelta, -1.5);
  assert.equal(rows[0].verifiedPercent, 50);
  assert.equal(rows[0].complaintCount, 2);
  assert.equal(rows[0].needsAttention, true);

  assert.equal(rows[1].menuItemId, "d2");
  assert.equal(rows[1].averageStars, 5);
  assert.equal(rows[1].verifiedPercent, 100);
  assert.equal(rows[1].needsAttention, false);
}

testReviewValidationAndControls();
testModerationSchema();
testQualityTrendAggregation();
console.log("All review moderation and quality trend checks passed.");
