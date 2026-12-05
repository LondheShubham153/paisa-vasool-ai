import type { Metadata } from "next";
import "@fontsource-variable/manrope";
import "@fontsource/ibm-plex-mono/400.css";
import "./styles.css";

export const metadata: Metadata = {
  title: "Paisa Vasool AI | Personal Cloud Cost Tracker",
  description: "Explore personal AWS costs by month and verify answers against Cost Explorer.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
