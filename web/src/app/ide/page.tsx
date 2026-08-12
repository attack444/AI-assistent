import type { Metadata } from "next";

import { IdeWorkspace } from "@/components/ide/ide-workspace";

export const metadata: Metadata = {
  title: "ИИ-среда разработки",
  description:
    "Файловое дерево, редактор кода и чат с ИИ-агентом в одном окне neobrain.site.",
};

export default function IdePage() {
  return <IdeWorkspace />;
}
