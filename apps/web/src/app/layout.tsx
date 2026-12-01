import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

const geistSans = Geist({ variable: "--font-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Replywise", template: "%s · Replywise" },
  description: "Your inbox, triaged. Replies drafted. Nothing sent without you.",
};

/**
 * A nonce CSP needs every page's whole HTML rendered per request (spec M7a §3.1): a
 * prerendered static shell carries Next's <script> tags without the request's nonce, and the
 * browser blocks them. `instant = false` here lets the root layout read headers() outside
 * <Suspense> (it turns off static-shell validation for the app), so no route has a static
 * shell. Nested <Suspense> boundaries still stream.
 */
export const instant = false;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Set by proxy.ts; next-themes puts it on its inline theme script.
  const nonce = (await headers()).get("x-nonce");
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full font-sans">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
          {...(nonce ? { nonce } : {})}
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
