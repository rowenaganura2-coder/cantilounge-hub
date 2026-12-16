import { describe, expect, it } from "vitest";
import { findMatchingFaceDescriptor, isFaceAlreadyEnrolled } from "../lib/attendance.functions";

describe("face enrollment uniqueness", () => {
  it("rejects a face descriptor already enrolled to any staff account", () => {
    const enrolled = Array.from({ length: 128 }, (_, index) => (index === 0 ? 0.1 : 0));
    const incoming = Array.from({ length: 128 }, (_, index) => (index === 0 ? 0.2 : 0));

    expect(isFaceAlreadyEnrolled(incoming, [{ descriptor: enrolled }])).toBe(true);
  });

  it("allows a face descriptor that does not match an existing enrollment", () => {
    const enrolled = Array.from({ length: 128 }, () => 0);
    const incoming = Array.from({ length: 128 }, () => 1);

    expect(isFaceAlreadyEnrolled(incoming, [{ descriptor: enrolled }])).toBe(false);
  });
});

describe("face descriptor matching", () => {
  it("does not match a descriptor outside the verification threshold", () => {
    const enrolled = Array.from({ length: 128 }, () => 0);
    const presented = Array.from({ length: 128 }, () => 1);

    expect(
      findMatchingFaceDescriptor(presented, [{ user_id: "staff-1", descriptor: enrolled }]),
    ).toBeNull();
  });

  it("rejects equally close face enrollments as ambiguous", () => {
    const first = Array.from({ length: 128 }, (_, index) => (index === 0 ? 0.1 : 0));
    const second = Array.from({ length: 128 }, (_, index) => (index === 0 ? -0.1 : 0));
    const presented = Array.from({ length: 128 }, () => 0);

    expect(
      findMatchingFaceDescriptor(presented, [
        { user_id: "staff-1", descriptor: first },
        { user_id: "staff-2", descriptor: second },
      ]),
    ).toBeNull();
  });
});
