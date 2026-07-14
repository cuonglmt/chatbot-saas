# Frontend Implementation Brief

**Project:** AI Chatbot SaaS - Admin Dashboard
**Backend Status:** Phase 01-02 Complete (Authentication + User Management)
**Priority:** P1 (High) | **Assignee:** Frontend Team

---

## Tổng quan

Xây dựng admin dashboard web application với các tính năng:
- Authentication (Login/Register)
- User Management (CRUD)
- Profile Management
- Multi-tenant isolation
- Role-based access control (Admin, Agent, Viewer)

---

## Components Cần Build

### 1. Authentication Components

#### LoginPage
**Route:** `/login`
**Features:**
- Email input field (autofocus)
- Password input field (show/hide toggle)
- "Remember me" checkbox (optional)
- Login button with loading state
- Link to register page
- Error message display
- Redirect to dashboard after successful login

**API:** `POST /api/v1/auth/login`

---

#### RegisterPage
**Route:** `/register`
**Features:**
- Email input field
- Password input field (strength indicator)
- Full name input field
- Organization name input field
- Register button with loading state
- Link to login page
- Error message display
- Redirect to dashboard/onboarding after successful registration

**API:** `POST /api/v1/auth/register`

---

### 2. User Management Components

#### UsersListPage
**Route:** `/users`
**Features:**
- **Search bar:** Search by name or email (debounced)
- **Role filter:** Dropdown with Admin/Agent/Viewer options
- **Department filter:** Dropdown (if applicable)
- **Data table** with columns:
  - Avatar/Profile photo
  - Full name
  - Email
  - Role (badge/chip)
  - Last active (relative time)
  - Actions (View, Edit, Delete)
- **Pagination controls:** Previous, Next, Page numbers
- **"Create User" button** (visible for admin only)
- **Empty state:** When no users found
- **Loading state:** Skeleton or spinner

**APIs:**
- `GET /api/v1/users?page=1&limit=20&search=john&role=agent`

**Authorization:** All roles can view

---

#### UserProfilePage
**Route:** `/profile` or `/users/me`
**Features:**
- **View mode:**
  - Display avatar
  - Display full name
  - Display email
  - Display role (badge)
  - Display organization
  - Display department (if assigned)
  - Display last active timestamp
  - "Edit Profile" button
  - "Change Password" button
- **Edit mode:**
  - Upload/change avatar
  - Edit full name field
  - Edit email field
  - Edit department dropdown (optional)
  - Save button
  - Cancel button
  - Validation errors display

**APIs:**
- `GET /api/v1/users/me`
- `PATCH /api/v1/users/me`

**Authorization:** All authenticated users

---

#### ChangePasswordModal
**Trigger:** From profile page or user menu
**Features:**
- Current password input field
- New password input field (with strength indicator)
- Confirm new password field
- Submit button with loading state
- Cancel button
- Validation: Current password required, new password requirements, passwords match
- Success/error message display
- Auto-close on success

**API:** `POST /api/v1/users/me/change-password`

**Authorization:** All authenticated users

---

#### CreateUserModal/Page
**Route:** `/users/create` or modal
**Features:**
- Email input field
- Temporary password input field (with generator option)
- Full name input field
- Role dropdown (Admin, Agent, Viewer)
- Department dropdown (optional)
- Chatwoot Agent ID field (optional, number)
- Submit button with loading state
- Cancel button
- Validation errors display
- Success message and redirect to users list

**API:** `POST /api/v1/users`

**Authorization:** Admin only

---

#### EditUserModal/Page
**Route:** `/users/:id/edit` or modal
**Features:**
- Pre-filled form with user data
- Full name input field
- Email input field
- Role dropdown (Admin, Agent, Viewer) - admin only
- Department dropdown (optional)
- Chatwoot Agent ID field (optional)
- Save button with loading state
- Cancel button
- Validation errors display
- Success message

**APIs:**
- `GET /api/v1/users/:id` (load data)
- `PATCH /api/v1/users/:id` (update)

**Authorization:** Admin can edit any user, non-admin can only edit self

---

#### UserDetailPage (Optional)
**Route:** `/users/:id`
**Features:**
- Display full user information
- Activity history (if available)
- Edit button (if authorized)
- Delete button (admin only)
- Back to list button

**API:** `GET /api/v1/users/:id`

**Authorization:** All roles (same organization only)

---

### 3. Layout Components

#### AppLayout
**Features:**
- Header/Navbar
  - Logo/Brand name
  - User menu dropdown (Profile, Change Password, Logout)
- Sidebar navigation
  - Dashboard link
  - Users link
  - Settings link (optional)
  - Role-based visibility (admin sees all)
- Main content area
- Footer (optional)
- Responsive design (collapse sidebar on mobile)

---

#### ProtectedRoute
**Purpose:** Wrap routes that require authentication
**Features:**
- Check if user is authenticated (has valid token)
- Check user role if route requires specific role
- Redirect to login if not authenticated
- Redirect to unauthorized page if insufficient permissions
- Auto-refresh token if expired

---

### 4. Shared Components

#### UserTable
**Props:** `users: User[]`, `onEdit`, `onDelete`, `onView`
**Features:**
- Sortable columns
- Row actions menu
- Role badges with colors
- Avatar display
- Responsive table

---

#### UserCard
**Props:** `user: User`
**Features:**
- Display user summary
- Avatar
- Name, email, role
- Action buttons

---

#### RoleBadge
**Props:** `role: 'admin' | 'agent' | 'viewer'`
**Features:**
- Color-coded badges (admin=red, agent=blue, viewer=green)
- Icon (optional)

---

#### PasswordStrengthIndicator
**Props:** `password: string`
**Features:**
- Visual bar (weak/medium/strong)
- Text label
- Color coding

---

#### Pagination
**Props:** `currentPage`, `totalPages`, `onPageChange`
**Features:**
- Previous/Next buttons
- Page number buttons
- "..." for skipped pages
- Disabled state for first/last page

---

#### ErrorMessage
**Props:** `message: string | string[]`
**Features:**
- Display single or multiple error messages
- Dismissible
- Icon
- Color coding (error=red, warning=yellow)

---

#### LoadingSpinner
**Features:**
- Centered spinner
- Optional overlay for full-page loading
- Size variants (small, medium, large)

---

#### ConfirmDialog
**Props:** `title`, `message`, `onConfirm`, `onCancel`
**Features:**
- Modal dialog
- Confirm/Cancel buttons
- Danger variant for delete actions

---

## Tech Stack Requirements

### Minimum Required
- **Framework:** React 18+ with TypeScript
- **Routing:** React Router v6
- **State Management:** Zustand or Redux Toolkit
- **HTTP Client:** Axios
- **Data Fetching:** React Query (TanStack Query)
- **Forms:** React Hook Form + Zod validation
- **UI Library:** MUI, Ant Design, or shadcn/ui
- **Notifications:** react-hot-toast or notistack

### Optional
- **Styling:** TailwindCSS or MUI theming
- **Icons:** Lucide React or MUI Icons
- **Date formatting:** date-fns or dayjs

---

## API Endpoints Summary

### Authentication (Public)
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/auth/register` | Register new user + organization |
| POST | `/api/v1/auth/login` | Login with email/password |
| POST | `/api/v1/auth/refresh` | Refresh access token |

### User Management (Authenticated)
| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/v1/users` | All | List users with pagination/search |
| GET | `/api/v1/users/me` | All | Get current user profile |
| PATCH | `/api/v1/users/me` | All | Update own profile |
| POST | `/api/v1/users/me/change-password` | All | Change own password |
| POST | `/api/v1/users` | Admin | Create new user |
| GET | `/api/v1/users/:id` | All | Get user by ID |
| PATCH | `/api/v1/users/:id` | Admin/Self | Update user |
| DELETE | `/api/v1/users/:id` | Admin | Delete user (soft delete) |

**Full API documentation:** `FRONTEND-API-INTEGRATION-GUIDE.md`

---

## Routing Structure

```
/login                    - LoginPage (public)
/register                 - RegisterPage (public)
/                         - Redirect to /dashboard or /login
/dashboard                - Dashboard (protected)
/users                    - UsersListPage (protected)
/users/create             - CreateUserPage (protected, admin only)
/users/:id                - UserDetailPage (protected)
/users/:id/edit           - EditUserPage (protected, admin/self)
/profile                  - UserProfilePage (protected)
/unauthorized             - UnauthorizedPage
/404                      - NotFoundPage
```

---

## State Management Structure

### Auth State
```typescript
{
  accessToken: string | null;
  refreshToken: string | null;
  user: User | null;
  isAuthenticated: boolean;
}
```

### Actions
- `login(email, password)`
- `register(data)`
- `logout()`
- `refreshToken()`
- `updateProfile(data)`

---

## Security Requirements

### Token Management
- Store `accessToken` in memory (state)
- Store `refreshToken` in localStorage
- Never expose tokens in URL
- Clear tokens on logout

### Token Refresh
- Intercept 401 responses
- Attempt token refresh automatically
- Retry original request with new token
- Logout if refresh fails

### Protected Routes
- Check authentication before rendering
- Check role requirements
- Redirect to login if not authenticated
- Redirect to unauthorized if insufficient permissions

### Role-Based UI
- Hide "Create User" button for non-admin
- Hide "Delete" action for non-admin
- Disable role change for non-admin in edit form
- Show appropriate error messages

---

## Implementation Checklist

### Phase 1: Setup (4h)
- [ ] Initialize React + TypeScript project
- [ ] Install dependencies (router, state, UI library, etc.)
- [ ] Setup folder structure
- [ ] Configure axios instance
- [ ] Setup React Query
- [ ] Setup auth state management

### Phase 2: Authentication (6h)
- [ ] Build LoginPage component
- [ ] Build RegisterPage component
- [ ] Implement login functionality
- [ ] Implement register functionality
- [ ] Implement token refresh logic
- [ ] Build ProtectedRoute component
- [ ] Test auth flow end-to-end

### Phase 3: Layout (2h)
- [ ] Build AppLayout component
- [ ] Build Header with user menu
- [ ] Build Sidebar navigation
- [ ] Implement responsive design
- [ ] Add role-based menu items

### Phase 4: User List (4h)
- [ ] Build UsersListPage component
- [ ] Build UserTable component
- [ ] Implement pagination
- [ ] Implement search functionality
- [ ] Implement role filter
- [ ] Add loading/empty states

### Phase 5: User Profile (3h)
- [ ] Build UserProfilePage component
- [ ] Implement view mode
- [ ] Implement edit mode
- [ ] Build ChangePasswordModal
- [ ] Test profile updates

### Phase 6: User CRUD (5h)
- [ ] Build CreateUserModal/Page
- [ ] Build EditUserModal/Page
- [ ] Implement create user (admin)
- [ ] Implement update user
- [ ] Implement delete user (admin)
- [ ] Add confirmation dialogs

### Phase 7: Shared Components (3h)
- [ ] Build RoleBadge component
- [ ] Build PasswordStrengthIndicator
- [ ] Build Pagination component
- [ ] Build ErrorMessage component
- [ ] Build LoadingSpinner component
- [ ] Build ConfirmDialog component

### Phase 8: Polish & Testing (5h)
- [ ] Add toast notifications
- [ ] Improve error handling
- [ ] Add loading states everywhere
- [ ] Test all CRUD operations
- [ ] Test RBAC enforcement
- [ ] Test token refresh
- [ ] Fix responsive issues
- [ ] Accessibility improvements

**Total Estimate:** 32 hours (~4-5 days)

---

## Validation Rules

### Email
- Must be valid email format
- Required for login/register

### Password
- Minimum 8 characters
- At least one uppercase letter
- At least one lowercase letter
- At least one number
- Required for login/register/create user

### Full Name
- Required
- Minimum 2 characters
- Maximum 100 characters

### Organization Name
- Required for registration
- Minimum 2 characters
- Maximum 100 characters

### Role
- Must be one of: 'admin', 'agent', 'viewer'
- Required for create user

---

## Error Handling Strategy

### Display Errors
- Form validation errors: Below input fields
- API errors: Toast notification
- Global errors: Error boundary

### Error Types
- 400: Show validation messages
- 401: Redirect to login
- 403: Show "Insufficient permissions" message
- 404: Show "Not found" page
- 409: Show "Email already exists" message
- 429: Show "Too many requests" message
- 500: Show "Server error" message

---

## Performance Considerations

- Debounce search input (300ms)
- Lazy load pages with React.lazy
- Memoize expensive computations
- Optimize re-renders with React.memo
- Cache API responses with React Query
- Paginate user lists (20 per page)

---

**Full API Reference:** `FRONTEND-API-INTEGRATION-GUIDE.md`
**Support:** Backend Team
**Status:** Ready for Implementation
