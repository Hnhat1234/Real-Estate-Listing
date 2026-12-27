import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { AuthProvider } from "@/lib/auth-context";
import { ThemeProvider } from "@/lib/theme-context";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";

function resolveSiteUrl(): URL {
  const raw = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  try {
    return new URL(raw);
  } catch {
    return new URL("http://localhost:3000");
  }
}

const outfit = localFont({
  src: "./fonts/outfit-variable.ttf",
  variable: "--font-outfit",
  weight: "100 900",
  display: "swap",
});

const SITE_NAME = "Real Estate Portal";
const SITE_DESCRIPTION =
  "Browse properties for sale or rent by location and price. Contact listing agents directly to arrange a viewing.";

export const metadata: Metadata = {
  metadataBase: resolveSiteUrl(),
  title: {
    default: "Real Estate Portal",
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: "Real Estate Portal",
    description: SITE_DESCRIPTION,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${outfit.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col font-sans text-ink">
        <script
          dangerouslySetInnerHTML={{
            __html:
              'try{if(localStorage.getItem("rel-theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}',
          }}
        />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-sm focus:text-accent-contrast"
        >
          Skip to content
        </a>
        <ThemeProvider>
          <AuthProvider>
            <Header />
            <main id="main" className="flex-1">
              {children}
            </main>
            <Footer />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
