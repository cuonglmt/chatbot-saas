import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import { kbApi } from "@/lib/api";
import type { KnowledgeBaseDoc, PaginatedResponse } from "@/lib/api-types";

export const Route = createFileRoute("/_authenticated/documents")({
  component: DocumentsPage,
});

function statusColor(status: string) {
  if (status === "indexed")
    return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
  if (status === "draft")
    return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400";
  return "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400";
}

function DocumentsPage() {
  const { data: recentDocs } = useQuery({
    queryKey: ["kb-list-recent-docs"],
    queryFn: () => kbApi.list({ pageSize: 10 }),
  });

  const recent =
    (recentDocs as PaginatedResponse<KnowledgeBaseDoc> | undefined)?.data ?? [];

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tài liệu nội bộ</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Quản lý đầy đủ tại{" "}
            <Link to="/kb" className="text-blue-500 hover:underline">
              Knowledge Base
            </Link>
          </p>
        </div>
        <Link to="/kb/new">
          <Button size="sm">
            <Plus className="mr-1 h-4 w-4" />
            Thêm tài liệu
          </Button>
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Tài liệu gần đây</CardTitle>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có tài liệu nào.</p>
          ) : (
            <div className="space-y-3">
              {recent.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between gap-3 border-b pb-2 last:border-0"
                >
                  <div className="min-w-0 flex-1">
                    <Link
                      to="/kb/$id"
                      params={{ id: doc.id }}
                      className="block truncate text-sm font-medium hover:underline"
                    >
                      {doc.title}
                    </Link>
                    {"description" in doc && (doc as Record<string, unknown>).description ? (
                      <p className="truncate text-xs text-muted-foreground">
                        {String((doc as Record<string, unknown>).description)}
                      </p>
                    ) : null}
                  </div>
                  <Badge
                    variant="outline"
                    className={`shrink-0 text-xs ${statusColor(doc.status)}`}
                  >
                    {doc.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
