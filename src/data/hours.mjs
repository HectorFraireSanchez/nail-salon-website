import { readFileSync } from "node:fs";
import { validateBusinessHoursConfig } from "../public/business-hours.js";

const configUrl = new URL("./business-hours.json", import.meta.url);

export const businessHours = JSON.parse(readFileSync(configUrl, "utf8"));

const configurationErrors = validateBusinessHoursConfig(businessHours);
if (configurationErrors.length) {
  throw new Error(`Invalid business-hours.json:\n- ${configurationErrors.join("\n- ")}`);
}
