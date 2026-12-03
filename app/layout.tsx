import "./globals.css";
import type { Metadata } from "next";
import { AppShell } from "./components/AppShell";
import { Inter } from "next/font/google";
import { ConvexClientProvider } from "./providers";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Digital Signature",
  description: "Upload and sign PDF documents",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  const convexOk =
    typeof convexUrl === "string" &&
    convexUrl.length > 0 &&
    /^https?:\/\//i.test(convexUrl);

  if (!convexOk) {
    return (
      <html lang="en" className={inter.variable}>
        <body className="min-h-screen bg-neutral-50 px-4 py-16 font-sans text-neutral-900">
          <div className="mx-auto max-w-lg">
            <h1 className="text-xl font-semibold">
              Convex URL not configured for this deployment
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-neutral-600">
              Set{" "}
              <code className="rounded bg-neutral-100 px-1.5 py-0.5 text-xs">
                NEXT_PUBLIC_CONVEX_URL=https://your-deployment.convex.cloud
              </code>{" "}
              on this host (e.g. Vercel Environment Variables → Production →
              redeploy).
            </p>
          </div>
        </body>
      </html>
    );
  }

  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen bg-neutral-50 font-sans antialiased text-neutral-900">
        <ConvexClientProvider convexUrl={convexUrl}>
          <AppShell>{children}</AppShell>
        </ConvexClientProvider>
      </body>
    </html>
  );
}
