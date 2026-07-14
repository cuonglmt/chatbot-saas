import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Loader2,
  ChevronUp,
  ChevronDown,
  Minus,
  ChevronsUp,
  ChevronsDown,
} from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { ticketsApi } from "@/lib/api";
import { JIRA_PROJECTS } from "./ticket-constants";

const PRIORITIES = [
  { value: "Highest", label: "Highest", icon: <ChevronsUp className="h-3.5 w-3.5" />, color: "text-red-600" },
  { value: "High", label: "High", icon: <ChevronUp className="h-3.5 w-3.5" />, color: "text-orange-500" },
  { value: "Medium", label: "Medium", icon: <Minus className="h-3.5 w-3.5" />, color: "text-amber-500" },
  { value: "Low", label: "Low", icon: <ChevronDown className="h-3.5 w-3.5" />, color: "text-blue-500" },
  { value: "Lowest", label: "Lowest", icon: <ChevronsDown className="h-3.5 w-3.5" />, color: "text-slate-400" },
];

interface CreateTicketDialogProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

// TODO: Replace with currentUser.jiraId or org settings
const JIRA_PIC = "712020:35020ab3-311c-4aeb-a1f5-ae0c2d723c63";

export function CreateTicketDialog({ open, onOpenChange }: CreateTicketDialogProps) {
  const queryClient = useQueryClient();
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("Medium");
  const [customerName, setCustomerName] = useState("");
  const [issueType, setIssueType] = useState("Task");
  const [projectKey, setProjectKey] = useState("AM");

  const createMutation = useMutation({
    mutationFn: () =>
      ticketsApi.create({
        summary, description, priority, customerName, projectKey,
        customerIdJira: JIRA_PIC, picIdJira: JIRA_PIC, issueType,
        startDate: new Date().toISOString().split("T")[0],
        dueDate: new Date(Date.now() + 7 * 86400000).toISOString().split("T")[0],
      }),
    onSuccess: () => {
      toast.success("Ticket created in Jira");
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
      queryClient.invalidateQueries({ queryKey: ["tickets-stats"] });
      onOpenChange(false);
      setSummary(""); setDescription(""); setCustomerName(""); setPriority("Medium");
    },
    onError: () => toast.error("Failed to create ticket"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10"><Plus className="h-4 w-4 text-primary" /></div>
            Tạo Ticket
          </DialogTitle>
          <DialogDescription>Tạo ticket mới và đồng bộ tới Jira.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => { e.preventDefault(); createMutation.mutate(); }} className="space-y-4 mt-2">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Tiêu đề <span className="text-red-500">*</span></Label>
            <Input value={summary} onChange={(e) => setSummary(e.target.value)} required placeholder="Mô tả ngắn gọn vấn đề..." />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Mô tả</Label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} placeholder="Mô tả chi tiết vấn đề..." className="resize-none" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Jira Space <span className="text-red-500">*</span></Label>
            <Select value={projectKey} onValueChange={setProjectKey}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {JIRA_PROJECTS.map((p) => (
                  <SelectItem key={p.key} value={p.key}>
                    <span className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${p.color}`} />
                      <span className="font-mono text-xs">{p.key}</span>
                      <span>{p.name}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Độ ưu tiên</Label>
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PRIORITIES.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      <span className={`flex items-center gap-1.5 ${p.color}`}>{p.icon}{p.label}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Loại vấn đề</Label>
              <Select value={issueType} onValueChange={setIssueType}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Task">Task</SelectItem>
                  <SelectItem value="Bug">Bug</SelectItem>
                  <SelectItem value="Story">Story</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Tên khách hàng <span className="text-red-500">*</span></Label>
            <Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} required placeholder="Tên khách hàng hoặc người báo cáo" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Huỷ</Button>
            <Button type="submit" disabled={createMutation.isPending || !summary || !customerName}>
              {createMutation.isPending ? (<><Loader2 className="h-4 w-4 animate-spin" /> Đang tạo...</>) : "Tạo ticket"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
