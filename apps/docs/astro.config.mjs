import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

const repo = "https://github.com/33dew/aiodeploy";

export default defineConfig({
  site: "https://33dew.github.io",
  base: "/aiodeploy",
  integrations: [
    starlight({
      title: "aiodeploy",
      description:
        "Własny panel do stawiania apek, botów i baz danych na VPS. Jedna komenda i działa.",
      defaultLocale: "root",
      locales: { root: { label: "Polski", lang: "pl" } },
      logo: { src: "./src/assets/logo.svg" },
      favicon: "/favicon.svg",
      social: [{ icon: "github", label: "GitHub", href: repo }],
      editLink: { baseUrl: `${repo}/edit/main/apps/docs/` },
      lastUpdated: true,
      customCss: [
        "@fontsource-variable/inter",
        "@fontsource-variable/jetbrains-mono",
        "./src/styles/theme.css",
      ],
      sidebar: [
        { label: "Start", items: [{ autogenerate: { directory: "start" } }] },
        { label: "Apki", items: [{ autogenerate: { directory: "apki" } }] },
        { label: "Bazy danych", items: [{ autogenerate: { directory: "bazy" } }] },
        { label: "Zespół", items: [{ autogenerate: { directory: "zespol" } }] },
        { label: "Serwer", items: [{ autogenerate: { directory: "serwer" } }] },
        { label: "Rozwój", collapsed: true, items: [{ autogenerate: { directory: "rozwoj" } }] },
      ],
    }),
  ],
});
