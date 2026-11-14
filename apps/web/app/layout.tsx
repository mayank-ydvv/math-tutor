import type { Metadata, Viewport } from "next";
import { ServiceWorker } from "@/components/ServiceWorker";
import "@fontsource/kalam/400.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Notebook Tutor",
  description: "A voice math tutor that lives in your notebook and helps only when you ask.",
  manifest: "/manifest.json",
  appleWebApp: { capable: true, title: "Tutor", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/icon-192.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbf8f1" },
    { media: "(prefers-color-scheme: dark)", color: "#16181d" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// Your own handwriting font (e.g. made with Calligraphr): put it in public/fonts/ and set
// NEXT_PUBLIC_HANDWRITING_FONT_URL=/fonts/yours.woff2. Kalam is the stand-in until then.
const studentFont = process.env.NEXT_PUBLIC_HANDWRITING_FONT_URL;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      {studentFont && (
        <head>
          <style>{`@font-face{font-family:"StudentHand";src:url(${JSON.stringify(studentFont)});font-display:swap}`}</style>
        </head>
      )}
      <body>
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
