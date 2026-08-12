import type { Metadata } from "next";
import { IdeWorkspace } from "@/components/ide/workspace";

export const metadata: Metadata = {
  title: "ИИ IDE",
};

export default function IdePage() {
  return <IdeWorkspace />;
}
