export const POS_DRAFT_KEY = "cantilounge:pos-draft";
export const POS_FOCUS_ORDER_KEY = "cantilounge:focus-order";
export const POS_DRAFT_UPDATED_EVENT = "cantilounge:pos-draft-updated";

export type ActiveOrderSummary = {
  itemCount: number;
  total: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readActiveOrderSummary(): ActiveOrderSummary | null {
  if (typeof window === "undefined") return null;
  try {
    const serialized = window.sessionStorage.getItem(POS_DRAFT_KEY);
    if (!serialized) return null;
    const parsed: unknown = JSON.parse(serialized);
    if (!isRecord(parsed) || !isRecord(parsed["summary"])) return null;
    const { itemCount, total } = parsed["summary"];
    if (
      typeof itemCount !== "number" ||
      !Number.isInteger(itemCount) ||
      itemCount < 1 ||
      typeof total !== "number" ||
      !Number.isFinite(total)
    ) {
      return null;
    }
    return { itemCount, total };
  } catch (error) {
    console.error("Could not read the active order summary from session storage.", error);
    return null;
  }
}

export function notifyPosDraftUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(POS_DRAFT_UPDATED_EVENT));
  }
}

export function clearPosDraft() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(POS_DRAFT_KEY);
  } catch (error) {
    console.error("Could not clear the active order draft from session storage.", error);
  }
  notifyPosDraftUpdated();
}
