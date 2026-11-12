# nTrack — OnTells Attendance System

Phase 1: authentication foundation.

## Prerequisites

- A Supabase project with the schema already applied.
- Local static server (VS Code Live Server recommended, port 5500).

## Supabase configuration

In your Supabase dashboard:

1. **Authentication → URL Configuration**
   - Site URL: `http://localhost:5500`
   - Redirect URLs: `http://localhost:5500/**`

2. Confirm the publishable key and project URL match `js/supabase-client.js`.

## Creating users

Public signup is disabled. Create users from **Authentication → Users → Add User** with "Auto Confirm User" on. The `on_auth_user_created` trigger creates a `profiles` row automatically with `role = 'student'`.

To promote a user:

```sql
UPDATE profiles SET role = 'super_admin', full_name = 'OnTells Admin'
WHERE email = 'admin@example.com';