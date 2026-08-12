import type { Metadata } from "next";

import { SettingsForm } from "@/components/admin/settings-form";

export const metadata: Metadata = {
  title: "Настройки",
};

export default function AdminSettingsPage() {
  return (
    <div className="mx-auto w-full max-w-4xl">
      <SettingsForm />
    </div>
  );
}
