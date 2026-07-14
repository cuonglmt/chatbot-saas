import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { customersApi } from "@/lib/api";
import { toast } from "sonner";

interface CreateCustomerDialogProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

export function CreateCustomerDialog({ open, onOpenChange }: CreateCustomerDialogProps) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [tierVal, setTierVal] = useState("medium");
  const [code, setCode] = useState("");
  const [notes, setNotes] = useState("");

  const createMutation = useMutation({
    mutationFn: () => customersApi.create({ name, email: email || undefined, phone: phone || undefined, tier: tierVal, code: code || undefined, notes: notes || undefined }),
    onSuccess: () => {
      toast.success("Đã tạo khách hàng");
      qc.invalidateQueries({ queryKey: ["customers"] });
      onOpenChange(false);
      setName(""); setEmail(""); setPhone(""); setCode(""); setNotes(""); setTierVal("medium");
    },
    onError: () => toast.error("Không thể tạo khách hàng"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10">
              <Plus className="h-4 w-4 text-primary" />
            </div>
            Thêm khách hàng
          </DialogTitle>
          <DialogDescription>Tạo khách hàng mới và phân loại tier.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => { e.preventDefault(); createMutation.mutate(); }} className="space-y-4 mt-2">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Tên khách hàng <span className="text-red-500">*</span></Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Tên công ty hoặc khách hàng" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Mã khách hàng</Label>
              <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="VD: KH001" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Tier</Label>
              <Select value={tierVal} onValueChange={setTierVal}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="strategic">Strategic (SLA 4h)</SelectItem>
                  <SelectItem value="key">Key (SLA 8h)</SelectItem>
                  <SelectItem value="medium">Medium (SLA 24h)</SelectItem>
                  <SelectItem value="small">Small (SLA 72h)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Email</Label>
              <Input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="email@company.com" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Số điện thoại</Label>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0901234567" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Ghi chú</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Ghi chú về khách hàng..." className="resize-none" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Huỷ</Button>
            <Button type="submit" disabled={createMutation.isPending || !name}>
              {createMutation.isPending ? (<><Loader2 className="h-4 w-4 animate-spin" /> Đang tạo...</>) : "Tạo khách hàng"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
