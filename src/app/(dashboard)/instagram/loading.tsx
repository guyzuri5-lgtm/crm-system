import { PageSkeleton } from "@/components/page-skeleton";
import { SkelList } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton title="הודעות אינסטגרם">
      <SkelList rows={6} />
    </PageSkeleton>
  );
}
