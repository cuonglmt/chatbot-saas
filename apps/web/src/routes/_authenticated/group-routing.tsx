import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Plus, Trash2, Edit } from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { groupRoutingApi, usersApi } from "@/lib/api";
import type { GroupRouting } from "@/lib/api-types";

export const Route = createFileRoute("/_authenticated/group-routing")({
  component: GroupRoutingPage,
});

const NONE = "__none__";

function GroupRoutingPage() {
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<GroupRouting | null>(null);
  const [saving, setSaving] = useState(false);

  // Create form
  const [zaloGroupId, setZaloGroupId] = useState("");
  const [jiraPicId, setJiraPicId] = useState("");
  const [asmUserId, setAsmUserId] = useState<string>(NONE);

  // Edit form
  const [eJiraPicId, setEJiraPicId] = useState("");
  const [eAsmUserId, setEAsmUserId] = useState<string>(NONE);
  const [eActive, setEActive] = useState(true);

  const { data: rows, isLoading } = useQuery({
    queryKey: ["group-routings"],
    queryFn: () => groupRoutingApi.list(),
  });
  const { data: known } = useQuery({
    queryKey: ["group-routings", "known"],
    queryFn: () => groupRoutingApi.knownGroups(),
  });
  const { data: usersRes } = useQuery({
    queryKey: ["users", "asm-picker"],
    queryFn: () => usersApi.list({ pageSize: 200 }),
  });

  const list = rows ?? [];
  const users = usersRes?.data ?? [];
  // Only offer groups that aren't routed yet.
  const routedIds = useMemo(() => new Set(list.map((r) => r.zaloGroupId)), [list]);
  const availableGroups = (known ?? []).filter((g) => !routedIds.has(g.zaloGroupId));
  const selectedKnown = (known ?? []).find((g) => g.zaloGroupId === zaloGroupId);

  const asmName = (id: string | null | undefined) => {
    if (!id) return null;
    const u = users.find((x) => x.id === id);
    return u?.fullName || u?.email || id;
  };

  const resetCreate = () => {
    setZaloGroupId("");
    setJiraPicId("");
    setAsmUserId(NONE);
  };

  const create = async () => {
    if (!zaloGroupId) return;
    setSaving(true);
    try {
      await groupRoutingApi.create({
        zaloGroupId,
        groupName: selectedKnown?.groupName,
        system: selectedKnown?.system ?? undefined,
        jiraPicId: jiraPicId.trim() || undefined,
        asmUserId: asmUserId === NONE ? undefined : asmUserId,
      });
      await qc.invalidateQueries({ queryKey: ["group-routings"] });
      resetCreate();
      setCreateOpen(false);
      toast.success("Đã thêm định tuyến nhóm");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không tạo được định tuyến");
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (r: GroupRouting) => {
    setEditTarget(r);
    setEJiraPicId(r.jiraPicId ?? "");
    setEAsmUserId(r.asmUserId ?? NONE);
    setEActive(r.isActive);
  };

  const saveEdit = async () => {
    if (!editTarget) return;
    setSaving(true);
    try {
      await groupRoutingApi.update(editTarget.id, {
        jiraPicId: eJiraPicId.trim(),
        asmUserId: eAsmUserId === NONE ? "" : eAsmUserId,
        isActive: eActive,
      });
      await qc.invalidateQueries({ queryKey: ["group-routings"] });
      setEditTarget(null);
      toast.success("Đã cập nhật");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không cập nhật được");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (r: GroupRouting) => {
    try {
      await groupRoutingApi.remove(r.id);
      await qc.invalidateQueries({ queryKey: ["group-routings"] });
      toast.success("Đã xoá");
    } catch {
      toast.error("Không xoá được");
    }
  };

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Định tuyến nhóm Zalo → PIC</h1>
          <p className="text-sm text-muted-foreground">
            Gán PIC (Jira accountId) và ASM cho ticket tự tạo theo từng nhóm Zalo. Nhóm chưa khai
            báo sẽ fallback theo hệ thống rồi tới PIC mặc định.
          </p>
        </div>

        <Dialog
          open={createOpen}
          onOpenChange={(o) => {
            setCreateOpen(o);
            if (!o) resetCreate();
          }}
        >
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 h-4 w-4" /> Thêm định tuyến
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Thêm định tuyến nhóm</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label>Nhóm Zalo</Label>
                <Select value={zaloGroupId} onValueChange={setZaloGroupId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn nhóm…" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableGroups.map((g) => (
                      <SelectItem key={g.zaloGroupId} value={g.zaloGroupId}>
                        {g.groupName}
                        {g.system ? ` · ${g.system}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Jira PIC (accountId)</Label>
                <Input
                  value={jiraPicId}
                  onChange={(e) => setJiraPicId(e.target.value)}
                  placeholder="vd 5f8a…  (để trống = fallback theo hệ thống)"
                />
              </div>
              <div className="space-y-1.5">
                <Label>ASM phụ trách</Label>
                <Select value={asmUserId} onValueChange={setAsmUserId}>
                  <SelectTrigger>
                    <SelectValue placeholder="(không đặt)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>(không đặt)</SelectItem>
                    {users.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.fullName || u.email}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button onClick={create} disabled={saving || !zaloGroupId}>
                {saving ? "Đang lưu…" : "Tạo"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <p className="p-4 text-sm text-muted-foreground">Đang tải…</p>
          ) : list.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">
              Chưa có định tuyến nào. Thêm một mục để gán PIC theo nhóm.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nhóm Zalo</TableHead>
                  <TableHead>Hệ thống</TableHead>
                  <TableHead>Jira PIC</TableHead>
                  <TableHead>ASM</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead className="text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <div className="font-medium">{r.groupName || "(không tên)"}</div>
                      <div className="text-[11px] text-muted-foreground">{r.zaloGroupId}</div>
                    </TableCell>
                    <TableCell>
                      {r.system ? <Badge variant="outline">{r.system}</Badge> : "—"}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{r.jiraPicId || "—"}</TableCell>
                    <TableCell>{asmName(r.asmUserId) || "—"}</TableCell>
                    <TableCell>
                      <Badge variant={r.isActive ? "secondary" : "outline"}>
                        {r.isActive ? "Bật" : "Tắt"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" onClick={() => openEdit(r)} title="Sửa">
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => remove(r)}
                        title="Xoá"
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={editTarget !== null} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sửa định tuyến — {editTarget?.groupName || editTarget?.zaloGroupId}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Jira PIC (accountId)</Label>
              <Input
                value={eJiraPicId}
                onChange={(e) => setEJiraPicId(e.target.value)}
                placeholder="để trống = fallback theo hệ thống"
              />
            </div>
            <div className="space-y-1.5">
              <Label>ASM phụ trách</Label>
              <Select value={eAsmUserId} onValueChange={setEAsmUserId}>
                <SelectTrigger>
                  <SelectValue placeholder="(không đặt)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>(không đặt)</SelectItem>
                  {users.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.fullName || u.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Switch checked={eActive} onCheckedChange={setEActive} id="active" />
              <Label htmlFor="active">Đang bật</Label>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={saveEdit} disabled={saving}>
              {saving ? "Đang lưu…" : "Lưu"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
