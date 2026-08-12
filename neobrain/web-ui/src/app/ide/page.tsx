import type { Metadata } from "next";
import { IdeWorkspace } from "@/components/ide/workspace";

export const metadata: Metadata = {
  title: "IDE",
  description: "ИИ-среда разработки NeoBrain",
};

export default function IdePage() {
  return <IdeWorkspace />;
}
