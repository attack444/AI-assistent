import type { LucideIcon } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";

export function AdminPlaceholderPage({
  title,
  description,
  icon: Icon,
}: {
  title: string;
  description: string;
  icon: LucideIcon;
}) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold sm:text-xl">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <Card>
        <CardContent className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <div className="flex size-12 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="size-6" />
          </div>
          <p className="text-sm font-medium">Раздел в разработке</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Мы уже проектируем этот экран. Общая тема, сайдбар и компоненты
            уже готовы — раздел подключится на следующем спринте.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
