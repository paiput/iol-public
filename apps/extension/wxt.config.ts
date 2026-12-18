import { defineConfig } from "wxt";
import { resolveApiBaseUrl } from "./src/shared/api-base-url";

export default defineConfig({
  srcDir: "src",
  modules: ["@wxt-dev/module-react"],
  imports: false,
  // Port 3000 belongs to the API in local development.
  dev: { server: { port: 3100 } },
  manifest: ({ command }) => {
    const configuredApiBaseUrl = import.meta.env.WXT_API_BASE_URL;
    if (command === "build" && !configuredApiBaseUrl) {
      throw new Error("Set WXT_API_BASE_URL in apps/extension/.env before building the extension");
    }

    return {
      name: "IOL Insights",
      description: "Detecta acciones y CEDEARs en cualquier página y muestra su cotización en IOL y noticias relacionadas.",
      permissions: ["storage", "scripting", "activeTab"],
      host_permissions: [`${new URL(resolveApiBaseUrl(configuredApiBaseUrl)).origin}/*`],
      optional_host_permissions: ["https://*/*", "http://*/*"],
      action: { default_title: "IOL Insights: activar en este sitio" },
      // The modal's stylesheet and fonts are fetched from the page the user allowed. Listing them
      // here grants no access to any site.
      web_accessible_resources: [
        { resources: ["fonts/*.woff2", "content-scripts/*.css"], matches: ["<all_urls>"] },
      ],
    };
  },
});
