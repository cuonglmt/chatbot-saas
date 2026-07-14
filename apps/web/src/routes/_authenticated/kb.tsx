import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, Plus, FileText, Lock, Users as UsersIcon, Globe } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { kbApi } from "@/lib/api";

export const Route = createFileRoute("/_authenticated/kb")({
  component: KbList,
});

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

function KbList() {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [status, setStatus] = useState("all");

  const { data, isLoading } = useQuery({
    queryKey: [
      "kb",
      "list",
      {
        search: q || undefined,
        category: cat !== "all" ? cat : undefined,
        status: status !== "all" ? status : undefined,
      },
    ],
    queryFn: () =>
      kbApi.list({
        pageSize: 100,
        search: q || undefined,
        category: cat !== "all" ? cat : undefined,
        status: status !== "all" ? status : undefined,
      }),
  });

  const docs = data?.data ?? [];

  const categories = Array.from(new Set(docs.map((d) => d.category).filter(Boolean))) as string[];

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Knowledge base</h1>
          <p className="text-sm text-muted-foreground">Documents indexed for hybrid RAG search.</p>
        </div>
        <div className="flex gap-2">
          <Link to="/kb/search">
            <Button variant="outline">Test search</Button>
          </Link>
          <Link to="/kb/new">
            <Button>
              <Plus className="h-4 w-4" /> New doc
            </Button>
          </Link>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search title or content…"
            className="pl-8"
          />
        </div>
        <Select value={cat} onValueChange={setCat}>
          <SelectTrigger className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {categories.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All status</SelectItem>
            <SelectItem value="draft">Draft</SelectItem>
            <SelectItem value="indexed">Indexed</SelectItem>
            <SelectItem value="archived">Archived</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}

      <div className="grid gap-3 md:grid-cols-2">
        {docs.map((d) => (
          <Link key={d.id} to="/kb/$id" params={{ id: d.id }}>
            <Card className="h-full p-4 transition-colors hover:bg-muted/40">
              <div className="flex items-start gap-3">
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                  <FileText className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate text-sm font-medium">{d.title}</p>
                    <Badge
                      variant={d.status === "indexed" ? "default" : "secondary"}
                      className="capitalize"
                    >
                      {d.status}
                    </Badge>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{d.content}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <Badge variant="outline" className="gap-1">
                      {visIcon[d.visibility] ?? <Globe className="h-3 w-3" />} {d.visibility}
                    </Badge>
                    {d.category && (
                      <>
                        <span>·</span>
                        <span>{d.category}</span>
                      </>
                    )}
                    <span>·</span>
                    <span>{formatRelative(d.updatedAt)}</span>
                  </div>
                </div>
              </div>
            </Card>
          </Link>
        ))}
      </div>

      {!isLoading && docs.length === 0 && (
        <p className="py-12 text-center text-sm text-muted-foreground">No documents found.</p>
      )}
    </div>
  );
}
