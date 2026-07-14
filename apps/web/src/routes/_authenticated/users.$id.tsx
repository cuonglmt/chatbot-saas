import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { ArrowLeft, Pencil, Trash2, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { RoleBadge } from "@/components/role-badge";
import { UserFormDialog } from "@/components/user-form-dialog";
import { usersApi } from "@/lib/api";
import { ApiException } from "@/lib/api-client";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/_authenticated/users/$id")({
  component: UserDetailPage,
});

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

function UserDetailPage() {
  const { id } = Route.useParams();
  const { user: me } = useAuth();
  const navigate = useNavigate();
  const isAdmin = me?.role === "admin";
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const {
    data: user,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ["user", id],
    queryFn: () => usersApi.get(id),
  });

  const canEdit = isAdmin || me?.id === id;

  const onDelete = async () => {
    setDeleting(true);
    try {
      await usersApi.remove(id);
      toast.success("User deleted");
      navigate({ to: "/users" });
    } catch (err) {
      toast.error(err instanceof ApiException ? err.message : "Delete failed");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <Button variant="ghost" size="sm" asChild>
        <Link to="/users">
          <ArrowLeft className="h-4 w-4" /> Back to users
        </Link>
      </Button>

      {isLoading || !user ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <Card>
          <CardHeader className="flex flex-row items-start justify-between space-y-0">
            <div className="flex items-center gap-4">
              <Avatar className="h-16 w-16">
                <AvatarImage src={undefined} />
                <AvatarFallback>{initials(user.fullName ?? "")}</AvatarFallback>
              </Avatar>
              <div>
                <CardTitle className="text-xl">{user.fullName}</CardTitle>
                <p className="text-sm text-muted-foreground">{user.email}</p>
                <div className="mt-2">
                  <RoleBadge role={user.role} />
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              {canEdit && (
                <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                  <Pencil className="h-4 w-4" /> Edit
                </Button>
              )}
              {isAdmin && me?.id !== user.id && (
                <Button variant="outline" size="sm" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="h-4 w-4" /> Delete
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label="User ID" value={user.id} />
            <Field label="Organization ID" value={user.organizationId} />
            <Field label="Department" value={user.departmentId ?? "—"} />
            <Field label="Chatwoot Agent" value={user.chatwootAgentId?.toString() ?? "—"} />
            <Field label="Created" value={format(new Date(user.createdAt), "PPp")} />
            <Field
              label="Last active"
              value={user.lastActive ? format(new Date(user.lastActive), "PPp") : "—"}
            />
          </CardContent>
        </Card>
      )}

      {user && (
        <UserFormDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          initial={user}
          onSaved={() => refetch()}
        />
      )}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this user?</AlertDialogTitle>
            <AlertDialogDescription>
              This is a soft delete and the user won't be able to sign in.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                onDelete();
              }}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="break-all text-sm">{value}</p>
    </div>
  );
}
