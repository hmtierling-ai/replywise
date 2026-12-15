import { createCn } from "cn/config";
import { TEXT_STYLES } from "./design-tokens";

/** Class joiner + Tailwind conflict resolver that knows the design system's text styles. */
export const cn = createCn({
  extend: { classGroups: { "font-size": [{ text: [...TEXT_STYLES] }] } },
});
