import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { kbApi } from "@/lib/api";

export const Route = createFileRoute("/_authenticated/kb/search")({ component: KbSearch });

function KbSearch() {
  const [q, setQ] = useState("onboarding agents");

  const { data, isFetching } = useQuery({
    queryKey: ["kb", "search", q],
    queryFn: () => kbApi.list({ search: q || undefined, pageSize: 10 }),
    enabled: q.trim().length > 0,
  });

  const results = data?.data ?? [];

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <div className="flex items-center gap-2">
        <Link to="/kb">
          <Button variant="ghost" size="icon">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <h1 className="text-xl font-semibold">Search knowledge base</h1>
      </div>
      <Card>
        <CardContent className="p-4">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Try: refund policy, onboarding…"
              className="pl-8"
            />
          </div>
        </CardContent>
      </Card>

      {isFetching && <p className="text-sm text-muted-foreground">Searching…</p>}

      <div className="space-y-2">
        {results.map((doc) => (
          <Card key={doc.id}>
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-3">
                <Link to="/kb/$id" params={{ id: doc.id }} className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium hover:underline">{doc.title}</p>
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{doc.content}</p>
                </Link>
                <Badge
                  variant={doc.status === "indexed" ? "default" : "secondary"}
                  className="capitalize"
                >
                  {doc.status}
                </Badge>
              </div>
              {doc.category && (
                <div className="mt-2 text-[11px] text-muted-foreground">{doc.category}</div>
              )}
            </CardContent>
          </Card>
        ))}
        {!isFetching && q.trim().length > 0 && results.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">No results for "{q}"</p>
        )}
      </div>
    </div>
  );
}
