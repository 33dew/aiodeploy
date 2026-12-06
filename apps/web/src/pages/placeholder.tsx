import type { LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export function PlaceholderPage({
  title,
  icon,
  emptyTitle,
  description,
}: {
  title: string;
  icon: LucideIcon;
  emptyTitle: string;
  description: string;
}) {
  return (
    <>
      <PageHeader title={title} />
      <section className="card">
        <EmptyState icon={icon} title={emptyTitle} description={description}>
          <span className="badge st-ac">Coming in the next release</span>
        </EmptyState>
      </section>
    </>
  );
}
