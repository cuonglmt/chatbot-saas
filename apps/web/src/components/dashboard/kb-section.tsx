import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { kbApi, analyticsApi } from "@/lib/api";
import type { KnowledgeBaseDoc } from "@/lib/api-types";
import { KbUsageTable } from "./kb-usage-table";

type PaginatedResponse<T> = {
  data: T[];
  pagination: { total: number; page: number; pageSize: number };
};

export function KbSection() {
  const { data: allDocs } = useQuery({
    queryKey: ["kb-list-total"],
    queryFn: () => kbApi.list({ pageSize: 1 }),
  });
  const { data: published } = useQuery({
    queryKey: ["kb-list-indexed"],
    queryFn: () => kbApi.list({ pageSize: 1, status: "indexed" } as Parameters<typeof kbApi.list>[0]),
  });
  const { data: draft } = useQuery({
    queryKey: ["kb-list-draft"],
    queryFn: () => kbApi.list({ pageSize: 1, status: "draft" } as Parameters<typeof kbApi.list>[0]),
  });
  const { data: recentDocs } = useQuery({
    queryKey: ["kb-list-recent"],
    queryFn: () => kbApi.list({ pageSize: 5 }),
  });
  const { data: kbUsage } = useQuery({
    queryKey: ["analytics-kb-usage"],
    queryFn: () => analyticsApi.kbUsage(),
  });

  const total = (allDocs as PaginatedResponse<KnowledgeBaseDoc> | undefined)?.pagination?.total ?? 0;
  const publishedCount = (published as PaginatedResponse<KnowledgeBaseDoc> | undefined)?.pagination?.total ?? 0;
  const draftCount = (draft as PaginatedResponse<KnowledgeBaseDoc> | undefined)?.pagination?.total ?? 0;
  const recent = (recentDocs as PaginatedResponse<KnowledgeBaseDoc> | undefined)?.data ?? [];

  const usage = kbUsage as { totalQueries?: number; hitRate?: number; topArticles?: Array<{ kbId: string; title: string; queries: number; avgScore: number }> } | undefined;
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000);
  const outdated = recent.filter(d => new Date(d.updatedAt) < thirtyDaysAgo).map(d => ({ id: d.id, title: d.title, updatedAt: d.updatedAt }));

  const statusColor = (status: string) => {
    if (status === "indexed") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
    if (status === "draft") return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400";
    if (status === "processing") return "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400";
    return "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400";
  };

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-semibold uppercase tracking-wide">5. Knowledge Base</CardTitle>
        <Link to="/kb" className="text-xs text-blue-500 hover:underline">Xem chi tiết</Link>
      </CardHeader>
      <CardContent className="space-y-4 flex-1">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md bg-muted p-2 text-center">
            <div className="text-xl font-bold">{total}</div>
            <div className="text-xs text-muted-foreground">Tổng tài liệu</div>
          </div>
          <div className="rounded-md bg-muted p-2 text-center">
            <div className="text-xl font-bold text-emerald-600">{publishedCount}</div>
            <div className="text-xs text-muted-foreground">Indexed</div>
          </div>
          <div className="rounded-md bg-muted p-2 text-center">
            <div className="text-xl font-bold text-amber-600">{draftCount}</div>
            <div className="text-xs text-muted-foreground">Draft</div>
          </div>
          <div className="rounded-md bg-muted p-2 text-center">
            <div className="text-xl font-bold text-blue-600">{usage?.totalQueries ?? 0}</div>
            <div className="text-xs text-muted-foreground">Truy vấn KB</div>
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">Tài liệu gần đây</p>
          {recent.length === 0 ? (
            <p className="text-xs text-muted-foreground">Chưa có tài liệu nào.</p>
          ) : (
            <div className="space-y-2">
              {recent.map((doc) => (
                <div key={doc.id} className="flex items-center justify-between gap-2">
                  <span className="text-xs truncate flex-1" title={doc.title}>{doc.title}</span>
                  <Badge variant="outline" className={`text-xs shrink-0 ${statusColor(doc.status)}`}>
                    {doc.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>

        <KbUsageTable topArticles={usage?.topArticles ?? []} outdated={outdated} />
      </CardContent>
    </Card>
  );
}
