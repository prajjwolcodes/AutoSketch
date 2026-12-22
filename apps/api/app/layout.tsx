// The root layout Next.js needs for pages. The API's routes don't use it; /privacy does.
import type { ReactNode } from "react";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          color: "#111827",
          background: "#fff",
          fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
          lineHeight: 1.6,
        }}
      >
        {children}
      </body>
    </html>
  );
}
