import { useState } from 'react'
import { Check, Palette, Save } from 'lucide-react'

import { SectionCard } from '@/components/common/section-card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { BRAND_LABELS, useTheme, type Brand, type ThemeMode } from '@/components/theme/theme-context'
import { useAsyncAction } from '@/hooks/use-async-action'
import { mockApi } from '@/data/mock-api'
import { cn } from '@/lib/utils'

const modes: Array<{ value: ThemeMode; label: string }> = [
  { value: 'light', label: 'Светлая' },
  { value: 'dark', label: 'Тёмная' },
  { value: 'system', label: 'Системная' },
]

const brandSwatches: Array<{ brand: Brand; className: string }> = [
  { brand: 'core', className: 'from-blue-500 to-cyan-400' },
  { brand: 'neobrain', className: 'from-violet-500 to-indigo-400' },
  { brand: '5mb2', className: 'from-orange-500 to-rose-500' },
]

const toggles = [
  { id: 'alerts', label: 'Алерты о нагрузке VPS', hint: 'Push при CPU выше 85% дольше 5 минут' },
  { id: 'digest', label: 'Ежедневный дайджест', hint: 'Сводка регистраций и расходов на ИИ' },
  { id: 'deploy', label: 'Уведомления о деплоях', hint: 'Сообщать об успешных и упавших сборках' },
]

export function SettingsPage() {
  const { mode, setMode, brand, setBrand } = useTheme()
  const [enabled, setEnabled] = useState<Record<string, boolean>>({
    alerts: true,
    digest: false,
    deploy: true,
  })

  const save = useAsyncAction(async () => mockApi.saveFile('settings.json'), {
    successMessage: 'Настройки сохранены',
    successDescription: 'Изменения применены ко всей экосистеме',
  })

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <SectionCard
        title="Оформление"
        description="Тема и акцентный цвет применяются ко всем продуктам экосистемы"
      >
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <Label htmlFor="theme-mode">Режим темы</Label>
            <Tabs
              id="theme-mode"
              value={mode}
              onValueChange={(value) => setMode(value as ThemeMode)}
            >
              <TabsList className="w-full sm:w-fit sm:self-start">
                {modes.map((item) => (
                  <TabsTrigger key={item.value} value={item.value} className="flex-1 sm:flex-none">
                    {item.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>

          <div className="flex flex-col gap-2">
            <Label>
              <Palette className="size-4" />
              Акцентный цвет
            </Label>
            <div className="flex flex-wrap gap-2">
              {brandSwatches.map((swatch) => (
                <button
                  key={swatch.brand}
                  type="button"
                  onClick={() => setBrand(swatch.brand)}
                  aria-pressed={brand === swatch.brand}
                  className={cn(
                    'hover:bg-accent flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors',
                    brand === swatch.brand && 'border-primary bg-accent',
                  )}
                >
                  <span
                    className={cn('size-4 rounded-full bg-linear-to-br', swatch.className)}
                    aria-hidden
                  />
                  {BRAND_LABELS[swatch.brand]}
                  {brand === swatch.brand ? <Check className="text-primary size-4" /> : null}
                </button>
              ))}
            </div>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Уведомления" description="Что присылать в Telegram и на почту">
        <div className="flex flex-col">
          {toggles.map((item, index) => (
            <div key={item.id}>
              {index > 0 ? <Separator className="my-3" /> : null}
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <Label htmlFor={item.id} className="font-medium">
                    {item.label}
                  </Label>
                  <p className="text-muted-foreground mt-1 text-sm">{item.hint}</p>
                </div>
                <Switch
                  id={item.id}
                  checked={enabled[item.id]}
                  onCheckedChange={(checked) =>
                    setEnabled((current) => ({ ...current, [item.id]: checked }))
                  }
                />
              </div>
            </div>
          ))}
        </div>
      </SectionCard>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="ghost" disabled={save.pending}>
          Отменить
        </Button>
        <Button loading={save.pending} onClick={() => void save.run()}>
          {save.pending ? null : <Save />}
          Сохранить настройки
        </Button>
      </div>
    </div>
  )
}
