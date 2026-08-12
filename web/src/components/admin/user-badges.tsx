import { Badge } from "@/components/ui/badge";
import { PLAN_LABELS, SUBSCRIPTION_TONES } from "@/lib/labels";
import type { SubscriptionPlan, SubscriptionStatus } from "@/lib/types";

export function SubscriptionBadge({ status }: { status: SubscriptionStatus }) {
  const tone = SUBSCRIPTION_TONES[status];
  return (
    <Badge variant="outline" className={tone.className}>
      {tone.label}
    </Badge>
  );
}

export function PlanBadge({ plan }: { plan: SubscriptionPlan }) {
  return (
    <Badge variant="secondary" className="font-mono text-[11px] tracking-tight">
      {PLAN_LABELS[plan]}
    </Badge>
  );
}
