import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";

export function AuthLayout({
  children,
  title,
  subtitle,
  footer,
}: {
  children: ReactNode;
  title: string;
  subtitle: string;
  footer: ReactNode;
}) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="flex flex-col justify-between p-8 lg:p-12">
        <Link to="/" className="flex items-center gap-2 font-semibold">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-primary text-primary-foreground">
            <Sparkles className="h-4 w-4" />
          </div>
          <span>SLG Chatbot</span>
        </Link>

        <div className="mx-auto w-full max-w-sm">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>
          <div className="mt-8">{children}</div>
          <div className="mt-6 text-center text-sm text-muted-foreground">{footer}</div>
        </div>

        <p className="text-xs text-muted-foreground">© {new Date().getFullYear()} GoSmartLog</p>
      </div>

      <div className="relative hidden overflow-hidden bg-primary lg:block">
        <div
          className="absolute inset-0 opacity-30"
          style={{
            backgroundImage:
              "radial-gradient(circle at 20% 20%, hsl(0 0% 100% / 0.25), transparent 40%), radial-gradient(circle at 80% 60%, hsl(0 0% 100% / 0.18), transparent 50%)",
          }}
        />
        <div className="relative flex h-full flex-col justify-end p-12 text-primary-foreground">
          <blockquote className="space-y-3">
            <p className="text-2xl font-medium leading-snug">
              “The cleanest admin we've shipped. Our team manages users in seconds, not minutes.”
            </p>
            <footer className="text-sm opacity-80">— Engineering Lead, Acme Corp</footer>
          </blockquote>
        </div>
      </div>
    </div>
  );
}
