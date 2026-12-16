// @/app/dump/page.tsx

"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PaperEntryScreen } from "@/components/paper/PaperEntryScreen";
import { getBranch } from "@/lib/config";

export default function Page() {
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (getBranch() === "imperial") {
      router.replace("/dump/imperial");
      return;
    }
    // The saved branch lives in localStorage, readable only after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReady(true);
  }, [router]);

  if (!ready) return null;
  return <PaperEntryScreen branchSlug="main" />;
}
