import type { Metadata } from "next";

import { UsersDirectory } from "@/components/admin/users-directory";

export const metadata: Metadata = {
  title: "Пользователи Neobrain",
};

export default function AdminUsersPage() {
  return (
    <div className="mx-auto w-full max-w-7xl">
      <UsersDirectory />
    </div>
  );
}
