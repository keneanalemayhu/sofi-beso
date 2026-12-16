// @/app/dump/layout.tsx

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "የወረቀት ትእዛዞች",
  description: "Created by Kenean Alemayhu",
};

export default function DumpLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
