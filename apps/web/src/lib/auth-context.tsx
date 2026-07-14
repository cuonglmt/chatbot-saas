import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { tokenStore } from "./api-client";
import { authApi, usersApi } from "./api";
import type { User } from "./api-types";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (input: {
    email: string;
    password: string;
    fullName: string;
    organizationName: string;
  }) => Promise<User>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  setUser: (u: User) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const DEV_AUTO_LOGIN = import.meta.env.VITE_DEV_AUTO_LOGIN === "true";

const MOCK_USER: User = {
  id: "dev-user",
  email: "admin@demo.com",
  fullName: "Dev Admin",
  role: "admin",
  organizationId: "dev-org",
  departmentId: null,
  chatwootAgentId: null,
  settings: {},
  createdAt: new Date().toISOString(),
  lastActive: new Date().toISOString(),
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(DEV_AUTO_LOGIN ? MOCK_USER : null);
  const [loading, setLoading] = useState(!DEV_AUTO_LOGIN);

  useEffect(() => {
    if (DEV_AUTO_LOGIN) return;
    let mounted = true;
    const token = tokenStore.getAccess() ?? tokenStore.getRefresh();
    if (!token) {
      setLoading(false);
      return;
    }
    usersApi
      .me()
      .then((u) => {
        if (mounted) setUser(u);
      })
      .catch(() => {
        tokenStore.clear();
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const value: AuthContextValue = {
    user,
    loading,
    setUser,
    async login(email, password) {
      const res = await authApi.login(email, password);
      setUser(res.user);
      return res.user;
    },
    async register(input) {
      const res = await authApi.register(input);
      setUser(res.user);
      return res.user;
    },
    logout() {
      authApi.logout();
      setUser(null);
    },
    async refreshUser() {
      const u = await usersApi.me();
      setUser(u);
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
