import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Plathong Asian Food",
    template: "%s | Plathong Asian Food",
  },
  description: "Internal retail operations for Plathong Asian Food.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}
