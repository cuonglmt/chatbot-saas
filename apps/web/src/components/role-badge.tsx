import { Badge } from "@/components/ui/badge";

const styles: Record<string, string> = {
  admin: "border-transparent bg-primary/10 text-primary",
  agent: "border-transparent bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  viewer: "border-transparent bg-muted text-muted-foreground",
};

export function RoleBadge({ role }: { role: string }) {
  return (
    <Badge variant="outline" className={styles[role] ?? styles.viewer}>
      {role}
    </Badge>
  );
}
