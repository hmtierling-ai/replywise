/** Hint under the reply editor (spec M9 §2). */
export function fieldsToFillText(list: readonly string[]): string {
  const n = list.length;
  return `${n} ${n === 1 ? "field" : "fields"} to fill in: ${list.join(", ")}`;
}

/** Why Send is disabled (spec M9 §2). */
export function fillBeforeSendingText(list: readonly string[]): string {
  return `Fill in ${list.join(", ")} before sending`;
}
