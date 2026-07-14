import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Lock, Users as UsersIcon, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { kbApi } from "@/lib/api";

export const Route = createFileRoute("/_authenticated/kb/$id")({ component: KbDetail });

function formatRelative(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

const visIcon: Record<string, React.ReactNode> = {
  private: <Lock className="h-3 w-3" />,
  department: <UsersIcon className="h-3 w-3" />,
  organization: <Globe className="h-3 w-3" />,
};

function KbDetail() {
  const { id } = useParams({ from: "/_authenticated/kb/$id" });

  const {
    data: doc,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["kb", id],
    queryFn: () => kbApi.get(id),
  });

  if (isLoading) return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;
  if (isError || !doc)
    return (
      <div className="p-6">
        Not found.{" "}
        <Link to="/kb" className="underline">
          Back
        </Link>
      </div>
    );

  const chunks = doc.chunks ?? [];

  return (
    <div className="grid gap-6 p-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Link to="/kb">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <p className="text-xs text-muted-foreground">{doc.category ?? "Uncategorized"}</p>
            <h1 className="text-xl font-semibold">{doc.title}</h1>
          </div>
          <Badge
            className="ml-auto capitalize"
            variant={doc.status === "indexed" ? "default" : "secondary"}
          >
            {doc.status}
          </Badge>
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Content</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{doc.content}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Chunks ({chunks.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {chunks.length === 0 && <p className="text-sm text-muted-foreground">No chunks yet.</p>}
            {chunks.map((c) => (
              <div key={c.id} className="flex items-start gap-3 rounded-md border p-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-500" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{c.content}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {c.tokenCount} tokens · chunk #{c.chunkIndex + 1}
                  </p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <aside className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Metadata</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Language</span>
              <span>{doc.language}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Source</span>
              <span className="capitalize">{doc.sourceType}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Updated</span>
              <span>{formatRelative(doc.updatedAt)}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-muted-foreground">Visibility</span>
              <Badge variant="outline" className="gap-1">
                {visIcon[doc.visibility] ?? <Globe className="h-3 w-3" />} {doc.visibility}
              </Badge>
            </div>
            {doc.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {doc.tags.map((t) => (
                  <Badge key={t} variant="secondary" className="text-[10px]">
                    {t}
                  </Badge>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Chunks</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm font-medium">
              {chunks.length} chunk{chunks.length !== 1 ? "s" : ""}
            </p>
            <p className="text-xs text-muted-foreground">indexed for vector search</p>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}
