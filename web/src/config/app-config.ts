import { t } from "@/i18n";

import packageJson from "../../package.json";

const currentYear = new Date().getFullYear();

export const APP_CONFIG = {
  name: "Hercules",
  version: packageJson.version,
  copyright: `© ${currentYear}, Hercules.`,
  meta: {
    title: t("Hercules — AI Application Security Console"),
    description: t("Console for the LLM-driven autonomous application security platform"),
  },
};
