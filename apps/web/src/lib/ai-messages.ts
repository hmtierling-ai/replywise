export const AI_ERROR_MESSAGES: Record<string, string> = {
  invalid_format: "That doesn't look like an Anthropic API key. Keys start with sk-ant-.",
  invalid_key: "Anthropic rejected this key. Check it in the Anthropic Console and try again.",
  unreachable: "Couldn't reach Anthropic to check the key. Try again in a moment.",
  invalid_model: "Choose one of the listed models.",
  invalid_preferences: "Choose one of the listed tones and models.",
  invalid_priority: "Choose AI, Rules or Off.",
};

export const AI_SUCCESS_MESSAGES: Record<string, string> = {
  saved: "Key saved. Mail from the last 7 days will be classified over the next few minutes.",
  removed: "Key removed. Classification is paused.",
  model: "Classification model updated. It applies to newly classified threads.",
  writing: "Writing preferences saved.",
  priority_rules: "Priority set to Rules. Your inbox was re-sorted.",
  priority_ai:
    "Priority set to AI. With a valid key, mail from the last 7 days is classified over the next few minutes.",
  priority_off: "Automatic sorting is off. No classification tokens are used.",
};
