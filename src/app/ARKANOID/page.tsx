import type { Metadata } from "next";
import { ArkanoidClassicDraft } from "@/components/arkanoid/ArkanoidClassicDraft";
import {
  ARKANOID_PAGE_DESCRIPTION,
  ARKANOID_PAGE_TITLE,
  ARKANOID_PATH,
} from "@/lib/arkanoid/meta";

const canonicalBase = "https://www.gearupquiz.com";

export const metadata: Metadata = {
  title: ARKANOID_PAGE_TITLE,
  description: ARKANOID_PAGE_DESCRIPTION,
  alternates: {
    canonical: `${canonicalBase}${ARKANOID_PATH}`,
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default function ArkanoidPage() {
  return (
    <main
      className="flex min-h-screen flex-col items-center justify-center bg-[#0b0d12] p-4 text-[#e8eaf0]"
      style={{
        fontFamily:
          '"Segoe UI", var(--font-noto-sans-tc), "PingFang TC", "Noto Sans TC", sans-serif',
      }}
    >
      <ArkanoidClassicDraft />
    </main>
  );
}