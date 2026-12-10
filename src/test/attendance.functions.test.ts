import { describe, expect, it } from "vitest";
import { isFaceAlreadyEnrolled } from "../lib/attendance.functions";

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
