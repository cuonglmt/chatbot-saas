interface KbUsageTableProps {
  topArticles: Array<{ kbId: string; title: string; queries: number; avgScore: number }>;
  outdated: Array<{ id: string; title: string; updatedAt: string }>;
}

export function KbUsageTable({ topArticles, outdated }: KbUsageTableProps) {
  return (
    <div className="space-y-3">
      {topArticles.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">Tài liệu được dùng nhiều nhất</p>
          <div className="space-y-1">
            {topArticles.slice(0, 5).map((a, i) => (
              <div key={a.kbId} className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground w-4 shrink-0">{i + 1}.</span>
                <span className="truncate flex-1 ml-1" title={a.title}>{a.title.slice(0, 22)}</span>
                <span className="shrink-0 ml-2 font-medium text-blue-600">{a.queries} lần</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {outdated.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">Tài liệu cũ (&gt;30 ngày)</p>
          <div className="space-y-1">
            {outdated.slice(0, 3).map(d => (
              <div key={d.id} className="flex items-center justify-between text-xs">
                <span className="truncate flex-1 text-amber-600" title={d.title}>{d.title.slice(0, 26)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
