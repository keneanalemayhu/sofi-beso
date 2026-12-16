// @/app/dump/[branch]/page.tsx

import { PaperEntryScreen } from "@/components/paper/PaperEntryScreen";
import { redirect } from "next/navigation";

export default async function Page({
  params,
}: {
  params: Promise<{ branch: string }>;
}) {
  const { branch } = await params;
  if (branch === "main") redirect("/dump");
  return <PaperEntryScreen branchSlug={branch} />;
}
