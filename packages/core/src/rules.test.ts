import { describe, expect, it } from "vitest";
import { deriveCategory, type InboxCategory } from "./categories";
import {
  DEFAULT_PRIORITIZATION,
  hasUrgencyTerm,
  isAutomatedSender,
  isPrioritization,
  knownCorrespondentReason,
  PRIORITIZATIONS,
  prioritizeByRules,
  RULE_REASONS,
  type RulesInput,
} from "./rules";

const ME = "me@gmail.com";
const ada = { name: "Ada Lovelace", address: "ada@client.com" };
const me = { name: null, address: ME };

function input(overrides: Partial<RulesInput> = {}): RulesInput {
  return {
    mailboxEmail: ME,
    labels: ["INBOX"],
    from: ada,
    to: [],
    cc: [],
    subject: "Hello",
    knownCorrespondent: false,
    newestInboundIsBulk: false,
    ...overrides,
  };
}

const category = (overrides: Partial<RulesInput>): InboxCategory =>
  deriveCategory(prioritizeByRules(input(overrides)));

describe("prioritizeByRules", () => {
  it("urgent: an urgency term and the user in To", () => {
    const result = prioritizeByRules(input({ subject: "URGENTE: contrato", to: [me] }));
    expect(result).toEqual({
      urgency: 4,
      importance: 4,
      needsReply: true,
      reasons: [RULE_REASONS.urgentTerm, RULE_REASONS.direct],
    });
    expect(deriveCategory(result)).toBe("urgent");
  });

  it("urgent: an urgency term from a known correspondent while the user is only in Cc", () => {
    const result = prioritizeByRules(
      input({ subject: "Deadline tomorrow", cc: [me], knownCorrespondent: true }),
    );
    expect(result).toEqual({
      urgency: 4,
      importance: 4,
      needsReply: false,
      reasons: [RULE_REASONS.urgentTerm, knownCorrespondentReason("Ada Lovelace")],
    });
  });

  it("matches urgency terms as whole words, ignoring case and accents", () => {
    expect(hasUrgencyTerm("Reunião HOJE")).toBe(true);
    expect(hasUrgencyTerm("PRÁZO final")).toBe(true);
    expect(hasUrgencyTerm("asap!")).toBe(true);
    expect(hasUrgencyTerm("Today's agenda")).toBe(true);
    expect(hasUrgencyTerm("Urgently needed")).toBe(false);
    expect(hasUrgencyTerm("todayish")).toBe(false);
    expect(hasUrgencyTerm("Weekly report")).toBe(false);
  });

  it("ignores an urgency term when the user is neither in To nor a known correspondent", () => {
    expect(category({ subject: "URGENT offer", cc: [me] })).toBe("informational");
  });

  it("important: the Gmail IMPORTANT label, a star, or a known correspondent writing to the user", () => {
    expect(prioritizeByRules(input({ labels: ["INBOX", "IMPORTANT"], cc: [me] }))).toEqual({
      urgency: 2,
      importance: 4,
      needsReply: false,
      reasons: [RULE_REASONS.gmailImportant],
    });
    expect(prioritizeByRules(input({ labels: ["INBOX", "STARRED"] })).reasons).toEqual([
      RULE_REASONS.starred,
    ]);
    const known = prioritizeByRules(input({ to: [me], knownCorrespondent: true }));
    expect(known).toEqual({
      urgency: 2,
      importance: 4,
      needsReply: true,
      reasons: [knownCorrespondentReason("Ada Lovelace")],
    });
    // needsReply does not lower the category: importance 4 is checked first.
    expect(deriveCategory(known)).toBe("important");
  });

  it("puts urgent before important", () => {
    expect(category({ subject: "ASAP", to: [me], labels: ["INBOX", "IMPORTANT"] })).toBe("urgent");
  });

  it("needs_reply: a person wrote to the user directly", () => {
    expect(prioritizeByRules(input({ to: [me] }))).toEqual({
      urgency: 2,
      importance: 3,
      needsReply: true,
      reasons: [RULE_REASONS.direct, RULE_REASONS.person],
    });
  });

  it("informational: the user only in Cc, or an automated sender", () => {
    expect(prioritizeByRules(input({ cc: [me] }))).toEqual({
      urgency: 1,
      importance: 2,
      needsReply: false,
      reasons: [RULE_REASONS.ccOnly],
    });
    expect(
      prioritizeByRules(
        input({ to: [me], from: { name: "Shop", address: "noreply@shop.example" } }),
      ),
    ).toEqual({ urgency: 1, importance: 2, needsReply: false, reasons: [RULE_REASONS.automated] });
  });

  it("bulk mail from an unknown sender is informational, never needs_reply", () => {
    const aliexpress = { name: "AliExpress", address: "ae-item-radar43@newarrival.aliexpress.com" };
    const result = prioritizeByRules(
      input({ to: [me], from: aliexpress, newestInboundIsBulk: true }),
    );
    expect(result).toEqual({
      urgency: 1,
      importance: 2,
      needsReply: false,
      reasons: ["Bulk email (has an unsubscribe link)"],
    });
    expect(result.reasons).not.toContain(RULE_REASONS.person);
    expect(deriveCategory(result)).toBe("informational");
    // Not bulk: the same sender is still a person.
    expect(category({ to: [me], from: aliexpress })).toBe("needs_reply");
  });

  it("bulk mail marked IMPORTANT is important and does not need a reply", () => {
    const result = prioritizeByRules(
      input({ to: [me], labels: ["INBOX", "IMPORTANT"], newestInboundIsBulk: true }),
    );
    expect(deriveCategory(result)).toBe("important");
    expect(result.needsReply).toBe(false);
  });

  it("keeps the automated reason for local-part matches, next to the bulk reason", () => {
    const result = prioritizeByRules(
      input({ from: { name: null, address: "noreply@x.com" }, newestInboundIsBulk: true }),
    );
    expect(result.reasons).toEqual([RULE_REASONS.automated, RULE_REASONS.bulk]);
  });

  it("low_priority: everything else", () => {
    expect(prioritizeByRules(input())).toEqual({
      urgency: 1,
      importance: 1,
      needsReply: false,
      reasons: [RULE_REASONS.notDirect],
    });
  });

  it("compares the mailbox address case-insensitively and names the sender by address when unnamed", () => {
    expect(category({ to: [{ name: null, address: "Me@Gmail.com" }] })).toBe("needs_reply");
    const result = prioritizeByRules(
      input({ to: [me], knownCorrespondent: true, from: { name: null, address: "bo@x.com" } }),
    );
    expect(result.reasons).toEqual([knownCorrespondentReason("bo@x.com")]);
  });

  it("returns scores whose derived category is the rule's category", () => {
    const cases: Array<[Partial<RulesInput>, InboxCategory]> = [
      [{ subject: "hoje", to: [me] }, "urgent"],
      [{ labels: ["IMPORTANT"], to: [me] }, "important"],
      [{ labels: ["STARRED"] }, "important"],
      [{ to: [me] }, "needs_reply"],
      [{ cc: [me] }, "informational"],
      [{ from: { name: null, address: "alerts@bank.example" } }, "informational"],
      [{}, "low_priority"],
    ];
    for (const [overrides, expected] of cases) {
      expect(category(overrides), JSON.stringify(overrides)).toBe(expected);
    }
  });
});

describe("isAutomatedSender", () => {
  it("matches the automated local parts as whole segments, case-insensitively", () => {
    for (const address of [
      "noreply@x.com",
      "No-Reply@x.com",
      "donotreply@x.com",
      "do-not-reply@x.com",
      "notification@x.com",
      "notifications@x.com",
      "MAILER-DAEMON@x.com",
      "bounce-123@x.com",
      "newsletter@x.com",
      "alert@x.com",
      "alerts@x.com",
      "info+alerts@x.com",
      "team.no-reply@x.com",
    ]) {
      expect(isAutomatedSender(address), address).toBe(true);
    }
    for (const address of ["ada@x.com", "alerta@x.com", "bouncer@x.com", "notify@x.com"]) {
      expect(isAutomatedSender(address), address).toBe(false);
    }
  });
});

describe("prioritization values", () => {
  it("lists AI first and defaults to AI", () => {
    expect(PRIORITIZATIONS).toEqual(["ai", "rules", "off"]);
    expect(DEFAULT_PRIORITIZATION).toBe("ai");
  });
});

describe("isPrioritization", () => {
  it("accepts only ai, rules and off", () => {
    expect(isPrioritization("rules")).toBe(true);
    expect(isPrioritization("ai")).toBe(true);
    expect(isPrioritization("off")).toBe(true);
    expect(isPrioritization("AI")).toBe(false);
    expect(isPrioritization("none")).toBe(false);
    expect(isPrioritization("")).toBe(false);
  });
});
