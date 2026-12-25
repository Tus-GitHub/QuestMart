import { Providers } from "@/redux/provider";
import ClientInitializer from "./ClientInitializer";
import PageMotion from "./components/PageMotion";
import QuestMotion from "./components/QuestMotion";
import UIProvider from "./components/UIProvider";
import SiteHeader from "./components/SiteHeader";
import SiteFooter from "./components/SiteFooter";
import OutsideHall from "./components/OutsideHall";
import HallWindow from "./components/HallWindow";
import { themeBootScript } from "@/lib/theme.mjs";
import { openingBootScript } from "@/lib/quest-motion.mjs";
import { hallBootScript } from "@/lib/hall/stay.mjs";
import "./globals.css";
import "./animations.css";
import "./light-theme.css";
import "./quest-motion.css";
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#0c0f13" };
export const metadata = {
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "QuestMart", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
  title: {
    default: "QuestMart — Your next adventure awaits",
    template: "%s · QuestMart",
  },
  description:
    "Discover your next favorite. Buy and sell pre-owned physical games with other players on QuestMart.",
};
export default function RootLayout({ children }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" data-scheme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        <script dangerouslySetInnerHTML={{ __html: openingBootScript }} />
        <script dangerouslySetInnerHTML={{ __html: hallBootScript }} />
      </head>
      <body>
        <Providers>
          <UIProvider>
            <a href="#main-content" className="skip-link">
              Skip to content
            </a>
            <ClientInitializer />
            <HallWindow />
            <PageMotion />
            <QuestMotion />
            <OutsideHall>
              <SiteHeader />
            </OutsideHall>
            <main id="main-content">{children}</main>
            <OutsideHall>
              <SiteFooter />
            </OutsideHall>
          </UIProvider>
        </Providers>
      </body>
    </html>
  );
}
