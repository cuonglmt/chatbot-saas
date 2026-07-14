import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Users,
  LogOut,
  Sparkles,
  MessageSquare,
  Ticket,
  RefreshCw,
  Zap,
  BookOpen,
  Timer,
  Calendar,
  Settings,
  UserCheck,
  AlertTriangle,
  BarChart3,
  Brain,
  FileBarChart,
  FileText,
  Bot,
  Workflow,
  Activity,
  GraduationCap,
  ClipboardCheck,
  Radio,
  Split,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { useAuth } from "@/lib/auth-context";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";

const navGroups = [
  {
    label: "VẬN HÀNH",
    items: [
      { title: "Dashboard", url: "/dashboard", icon: LayoutDashboard },
      { title: "Hội thoại", url: "/conversations", icon: MessageSquare },
      { title: "Tickets", url: "/tickets", icon: Ticket },
      { title: "Ticket realtime", url: "/tickets-live", icon: Radio },
      { title: "Khách hàng", url: "/customers", icon: UserCheck },
      { title: "SLA", url: "/sla", icon: Timer },
      { title: "Escalations", url: "/escalations", icon: AlertTriangle },
      { title: "Khối lượng công việc", url: "/workload", icon: BarChart3 },
    ],
  },
  {
    label: "TRI THỨC & AI",
    items: [
      { title: "Playground", url: "/playground", icon: Bot },
      { title: "Flow Test", url: "/flow-test", icon: Workflow },
      { title: "Orchestrator Monitor", url: "/orchestrator-monitor", icon: Activity },
      { title: "Chấm draft AI", url: "/ai-draft-review", icon: ClipboardCheck },
      { title: "KB Learning", url: "/knowledge-learning", icon: GraduationCap },
      { title: "Knowledge Base", url: "/kb", icon: BookOpen },
      { title: "Tài liệu", url: "/documents", icon: FileText },
      { title: "AI Monitoring", url: "/ai-monitoring", icon: Brain },
      { title: "Triggers", url: "/triggers", icon: Zap },
      { title: "Scheduler", url: "/scheduler", icon: Calendar },
    ],
  },
  {
    label: "HỆ THỐNG",
    items: [
      { title: "Báo cáo & Xuất", url: "/reports", icon: FileBarChart },
      { title: "Đồng bộ", url: "/sync", icon: RefreshCw },
      { title: "Cài đặt", url: "/settings", icon: Settings },
      { title: "Định tuyến nhóm", url: "/group-routing", icon: Split },
      { title: "Người dùng", url: "/users", icon: Users },
    ],
  },
];

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

export function AppSidebar() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-1.5">
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0 group-data-[collapsible=icon]:hidden">
            <p className="truncate text-sm font-semibold">SLG Chatbot</p>
            <p className="truncate text-xs text-muted-foreground">AI Support Platform</p>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent>
        {navGroups.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const active = path === item.url || path.startsWith(item.url + "/");
                  return (
                    <SidebarMenuItem key={item.url}>
                      <SidebarMenuButton asChild isActive={active} tooltip={item.title}>
                        <Link to={item.url}>
                          <item.icon className="h-4 w-4" />
                          <span>{item.title}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter>
        <div className="flex items-center gap-2 px-2 py-1.5">
          <Avatar className="h-8 w-8">
            <AvatarImage src={undefined} />
            <AvatarFallback className="text-xs">
              {user ? initials(user.fullName ?? "") : "?"}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
            <p className="truncate text-sm font-medium">{user?.fullName}</p>
            <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 group-data-[collapsible=icon]:hidden"
            onClick={() => {
              logout();
              navigate({ to: "/login" });
            }}
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
