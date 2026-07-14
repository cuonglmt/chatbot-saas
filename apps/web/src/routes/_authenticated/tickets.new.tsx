import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ticketsApi } from "@/lib/api";

export const Route = createFileRoute("/_authenticated/tickets/new")({
  validateSearch: (s: Record<string, unknown>) => ({ from: (s.from as string) ?? "" }),
  component: NewTicket,
});

function NewTicket() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("3");
  const [customerName, setCustomerName] = useState("");
  const [customerIdJira, setCustomerIdJira] = useState("");
  const [picIdJira, setPicIdJira] = useState("");

  const createMutation = useMutation({
    mutationFn: () =>
      ticketsApi.create({
        summary,
        description,
        priority,
        customerName,
        customerIdJira,
        picIdJira,
        conversationId: search.from || undefined,
      }),
    onSuccess: () => {
      toast.success("Ticket created in Jira");
      navigate({ to: "/tickets" });
    },
    onError: () => toast.error("Failed to create ticket"),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate();
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <div className="flex items-center gap-2">
        <Link to="/tickets">
          <Button variant="ghost" size="icon">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <h1 className="text-xl font-semibold">New ticket</h1>
      </div>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Details</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={submit}>
            {search.from && (
              <p className="rounded-md bg-muted px-3 py-2 text-xs">
                Created from conversation <span className="font-mono">{search.from}</span>
              </p>
            )}
            <div className="space-y-1.5">
              <Label>Summary</Label>
              <Input
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                required
                placeholder="Short summary"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={6}
                placeholder="Steps to reproduce…"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Customer Name</Label>
                <Input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  required
                  placeholder="Customer name"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Customer ID (Jira)</Label>
                <Input
                  value={customerIdJira}
                  onChange={(e) => setCustomerIdJira(e.target.value)}
                  required
                  placeholder="Jira customer ID"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>PIC ID (Jira)</Label>
              <Input
                value={picIdJira}
                onChange={(e) => setPicIdJira(e.target.value)}
                required
                placeholder="Person in charge Jira ID"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Priority</Label>
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">Highest</SelectItem>
                  <SelectItem value="2">High</SelectItem>
                  <SelectItem value="3">Medium</SelectItem>
                  <SelectItem value="4">Low</SelectItem>
                  <SelectItem value="5">Lowest</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button type="submit" disabled={createMutation.isPending} className="w-full">
              {createMutation.isPending ? "Creating…" : "Create ticket"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
