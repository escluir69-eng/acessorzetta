import { describe, expect, it } from "vitest";
import {
  isValidAgendaRange,
  parsePersonalAgendaInput,
  samePersonalAgendaRecord,
} from "@/server/agenda";

const validRecord = {
  id: "agenda_123",
  kind: "appointment",
  title: "Consulta",
  startDate: "2026-12-10",
  time: "09:30",
  description: "",
  recurrence: "none",
  favorite: false,
  reminder: true,
  items: [],
} as const;

describe("personal Agenda API contract", () => {
  it("accepts a valid personal event and normalizes custom dates", () => {
    const parsed = parsePersonalAgendaInput({
      ...validRecord,
      recurrence: "custom",
      customDates: ["2026-12-12", "2026-12-11", "2026-12-12"],
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.customDates).toEqual(["2026-12-11", "2026-12-12"]);
  });

  it("rejects invalid dates, unknown fields and malformed identifiers", () => {
    expect(parsePersonalAgendaInput({ ...validRecord, startDate: "10/12/2026" }).success).toBe(false);
    expect(parsePersonalAgendaInput({ ...validRecord, id: "../other-user" }).success).toBe(false);
    expect(parsePersonalAgendaInput({ ...validRecord, ownerId: "attacker" }).success).toBe(false);
  });

  it("accepts only ordered, valid date ranges", () => {
    expect(isValidAgendaRange("2026-12-01", "2026-12-31")).toBe(true);
    expect(isValidAgendaRange("2026-12-31", "2026-12-01")).toBe(false);
    expect(isValidAgendaRange("01/12/2026", null)).toBe(false);
  });

  it("recognizes exact idempotent retries without accepting changed payloads", () => {
    const existing = { ...validRecord, ownerId: "owner", createdAt: "now", updatedAt: "now" };
    expect(samePersonalAgendaRecord(existing, validRecord)).toBe(true);
    expect(samePersonalAgendaRecord(existing, { ...validRecord, title: "Outro evento" })).toBe(false);
  });
});
