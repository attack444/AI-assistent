import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { useAsyncAction } from "@/hooks/use-async-action";

export function SettingsPage() {
  const { run: save, isPending } = useAsyncAction(async (event: React.FormEvent) => {
    event.preventDefault();
    await new Promise((resolve) => setTimeout(resolve, 1200));
    toast.success("Настройки сохранены");
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">Настройки</h1>
        <p className="text-sm text-muted-foreground">
          Общие параметры хостинг-панели и уведомлений.
        </p>
      </div>

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Основные</CardTitle>
          <CardDescription>Эти данные видны только администраторам.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={(e) => save(e)}>
            <div className="grid gap-2">
              <Label htmlFor="admin-email">Почта для алертов</Label>
              <Input id="admin-email" type="email" defaultValue="admin@neobrain.site" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="cpu-threshold">Порог алерта CPU, %</Label>
              <Input id="cpu-threshold" type="number" defaultValue={85} />
            </div>
            <Separator />
            <div className="flex justify-end">
              {/* disabled + спиннер на время отправки — защита от повторного сабмита. */}
              <Button type="submit" disabled={isPending}>
                {isPending ? <Loader2 className="animate-spin" /> : <Save />}
                {isPending ? "Сохраняем…" : "Сохранить"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
