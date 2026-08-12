import { useLocation } from "react-router-dom";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { adminNavItems } from "@/pages/admin/admin-nav";

export function AdminHeader() {
  const { pathname } = useLocation();
  const current =
    adminNavItems.find((item) =>
      item.end ? pathname === item.url : pathname.startsWith(item.url),
    ) ?? adminNavItems[0];

  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-3 backdrop-blur-sm sm:px-4">
      {/* На мобильных SidebarTrigger сворачивает меню в иконку-«бургер». */}
      <SidebarTrigger className="-ml-1" aria-label="Открыть меню" />
      <Separator orientation="vertical" className="mr-1 h-4" />
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbPage className="font-medium text-foreground">
              {current.title}
            </BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="ml-auto flex items-center gap-2">
        <ThemeToggle />
        <Avatar className="size-8">
          <AvatarFallback className="bg-primary/10 text-xs font-medium text-primary">
            АД
          </AvatarFallback>
        </Avatar>
      </div>
    </header>
  );
}
