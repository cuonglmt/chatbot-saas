import type {
  AuthResponse,
  CreateUserDto,
  ListUsersQuery,
  PaginatedResponse,
  Role,
  UpdateUserDto,
  User,
} from "./api-types";

// Set VITE_MOCK_API=true to use in-browser mock data.
// By default (false), requests go to real API via Vite proxy.
export function isMockMode(): boolean {
  return import.meta.env.VITE_MOCK_API === "true";
}

const STORE_KEY = "mock.db.v1";
const SESSION_KEY = "mock.session.userId";

interface MockDb {
  users: User[];
  passwords: Record<string, string>; // userId -> password
  orgId: string;
}

function nowIso() {
  return new Date().toISOString();
}

function uid() {
  return crypto.randomUUID();
}

function seed(): MockDb {
  const orgId = uid();
  const adminId = uid();
  const users: User[] = [
    {
      id: adminId,
      email: "admin@demo.com",
      fullName: "Demo Admin",
      role: "admin",
      organizationId: orgId,
      departmentId: null,
      chatwootAgentId: null,
      settings: {},
      createdAt: nowIso(),
      lastActive: nowIso(),
    },
    ...Array.from({ length: 8 }).map<User>((_, i) => ({
      id: uid(),
      email: `user${i + 1}@demo.com`,
      fullName: `Demo User ${i + 1}`,
      role: (i % 3 === 0 ? "agent" : i % 3 === 1 ? "viewer" : "agent") as Role,
      organizationId: orgId,
      departmentId: null,
      chatwootAgentId: null,
      settings: {},
      createdAt: nowIso(),
      lastActive: nowIso(),
    })),
  ];
  const passwords: Record<string, string> = { [adminId]: "admin123" };
  users.slice(1).forEach((u, i) => (passwords[u.id] = `user${i + 1}pass`));
  return { users, passwords, orgId };
}

function load(): MockDb {
  if (typeof window === "undefined") return seed();
  const raw = localStorage.getItem(STORE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw) as MockDb;
    } catch {
      // fall through to reseed
    }
  }
  const db = seed();
  localStorage.setItem(STORE_KEY, JSON.stringify(db));
  return db;
}

function save(db: MockDb) {
  localStorage.setItem(STORE_KEY, JSON.stringify(db));
}

function delay<T>(value: T, ms = 200): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

function setSession(userId: string) {
  localStorage.setItem(SESSION_KEY, userId);
}

function getSessionUser(db: MockDb): User | null {
  const id = localStorage.getItem(SESSION_KEY);
  if (!id) return null;
  return db.users.find((u) => u.id === id) ?? null;
}

function makeAuth(user: User): AuthResponse {
  return {
    accessToken: `mock.access.${user.id}`,
    refreshToken: `mock.refresh.${user.id}`,
    user,
  };
}

export const mockApi = {
  async login(email: string, password: string): Promise<AuthResponse> {
    const db = load();
    const user = db.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
    if (!user) throw new Error("Email không tồn tại");
    const expected = db.passwords[user.id];
    if (expected && expected !== password) throw new Error("Sai mật khẩu");
    setSession(user.id);
    return delay(makeAuth(user));
  },

  async register(input: {
    email: string;
    password: string;
    fullName: string;
    organizationName: string;
  }): Promise<AuthResponse> {
    const db = load();
    if (db.users.some((u) => u.email.toLowerCase() === input.email.toLowerCase())) {
      throw new Error("Email đã được sử dụng");
    }
    const user: User = {
      id: uid(),
      email: input.email,
      fullName: input.fullName,
      role: "admin",
      organizationId: uid(),
      departmentId: null,
      chatwootAgentId: null,
      settings: {},
      createdAt: nowIso(),
      lastActive: nowIso(),
    };
    db.users.unshift(user);
    db.passwords[user.id] = input.password;
    save(db);
    setSession(user.id);
    return delay(makeAuth(user));
  },

  async me(): Promise<User> {
    const db = load();
    const u = getSessionUser(db);
    if (!u) throw new Error("Unauthorized");
    return delay(u);
  },

  async listUsers(query: ListUsersQuery): Promise<PaginatedResponse<User>> {
    const db = load();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    let list = [...db.users];
    if (query.search) {
      const s = query.search.toLowerCase();
      list = list.filter(
        (u) => (u.fullName ?? "").toLowerCase().includes(s) || u.email.toLowerCase().includes(s),
      );
    }
    if (query.role) list = list.filter((u) => u.role === query.role);
    const total = list.length;
    const start = (page - 1) * pageSize;
    return delay({
      data: list.slice(start, start + pageSize),
      pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    });
  },

  async getUser(id: string): Promise<User> {
    const db = load();
    const u = db.users.find((x) => x.id === id);
    if (!u) throw new Error("Không tìm thấy người dùng");
    return delay(u);
  },

  async createUser(body: CreateUserDto): Promise<User> {
    const db = load();
    if (db.users.some((u) => u.email.toLowerCase() === body.email.toLowerCase())) {
      throw new Error("Email đã tồn tại");
    }
    const user: User = {
      id: uid(),
      email: body.email,
      fullName: body.fullName,
      role: body.role,
      organizationId: db.orgId,
      departmentId: body.departmentId ?? null,
      chatwootAgentId: body.chatwootAgentId ?? null,
      settings: {},
      createdAt: nowIso(),
      lastActive: nowIso(),
    };
    db.users.unshift(user);
    db.passwords[user.id] = body.password;
    save(db);
    return delay(user);
  },

  async updateUser(id: string, body: UpdateUserDto): Promise<User> {
    const db = load();
    const idx = db.users.findIndex((u) => u.id === id);
    if (idx === -1) throw new Error("Không tìm thấy người dùng");
    const updated: User = { ...db.users[idx], ...body, updatedAt: nowIso() } as User;
    db.users[idx] = updated;
    save(db);
    return delay(updated);
  },

  async updateMe(body: UpdateUserDto): Promise<User> {
    const db = load();
    const me = getSessionUser(db);
    if (!me) throw new Error("Unauthorized");
    return mockApi.updateUser(me.id, body);
  },

  async changePassword(body: { currentPassword: string; newPassword: string }): Promise<void> {
    const db = load();
    const me = getSessionUser(db);
    if (!me) throw new Error("Unauthorized");
    const current = db.passwords[me.id];
    if (current && current !== body.currentPassword)
      throw new Error("Mật khẩu hiện tại không đúng");
    db.passwords[me.id] = body.newPassword;
    save(db);
    return delay(undefined);
  },

  async removeUser(id: string): Promise<void> {
    const db = load();
    const idx = db.users.findIndex((u) => u.id === id);
    if (idx === -1) throw new Error("Không tìm thấy người dùng");
    db.users.splice(idx, 1);
    save(db);
    return delay(undefined);
  },
};
