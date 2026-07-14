import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Plus, Trash2, Edit, Users as UsersIcon } from "lucide-react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { departmentsApi } from "@/lib/api";
import type { Department } from "@/lib/api-types";

export const Route = createFileRoute("/_authenticated/departments")({ component: DepartmentsPage });

function formatRelative(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function DepartmentsPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Department | null>(null);
  const [name, setName] = useState("");
  const [editName, setEditName] = useState("");
  const [saving, setSaving] = useState(false);
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["departments"],
    queryFn: () => departmentsApi.list({ pageSize: 100 }),
  });

  const list: Department[] = data?.data ?? [];

  const create = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await departmentsApi.create({ name: name.trim() });
      await qc.invalidateQueries({ queryKey: ["departments"] });
      setName("");
      setCreateOpen(false);
      toast.success("Department created");
    } catch {
      toast.error("Failed to create department");
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (dept: Department) => {
    setEditTarget(dept);
    setEditName(dept.name);
  };

  const saveEdit = async () => {
    if (!editTarget || !editName.trim()) return;
    setSaving(true);
    try {
      await departmentsApi.update(editTarget.id, { name: editName.trim() });
      await qc.invalidateQueries({ queryKey: ["departments"] });
      setEditTarget(null);
      toast.success("Department updated");
    } catch {
      toast.error("Failed to update department");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string, deptName: string) => {
    try {
      await departmentsApi.remove(id);
      await qc.invalidateQueries({ queryKey: ["departments"] });
      toast.success(`"${deptName}" removed`);
    } catch {
      toast.error("Failed to remove department");
    }
  };

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Departments</h1>
          <p className="text-sm text-muted-foreground">Manage teams and their assignments.</p>
        </div>

        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 h-4 w-4" /> New department
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New department</DialogTitle>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && create()}
                placeholder="e.g. Customer Support"
              />
            </div>
            <DialogFooter>
              <Button onClick={create} disabled={saving || !name.trim()}>
                {saving ? "Creating…" : "Create"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <p className="p-4 text-sm text-muted-foreground">Loading departments…</p>
          ) : list.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">
              No departments yet. Create one to get started.
            </p>
          ) : (
            <ul className="divide-y">
              {list.map((dept) => (
                <li key={dept.id} className="flex items-center gap-3 p-3 hover:bg-muted/40">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{dept.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {dept.slug} · created {formatRelative(dept.createdAt)}
                    </p>
                  </div>
                  <Badge variant="secondary" className="gap-1">
                    <UsersIcon className="h-3 w-3" />
                    {dept._count?.users ?? 0}
                  </Badge>
                  {dept.canAccessSharedKb && (
                    <Badge variant="outline" className="text-xs">
                      Shared KB
                    </Badge>
                  )}
                  <Button variant="ghost" size="icon" onClick={() => openEdit(dept)} title="Edit">
                    <Edit className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => remove(dept.id, dept.name)}
                    title="Remove"
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={editTarget !== null}
        onOpenChange={(o) => {
          if (!o) setEditTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit department</DialogTitle>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && saveEdit()}
            />
          </div>
          <DialogFooter>
            <Button onClick={saveEdit} disabled={saving || !editName.trim()}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
