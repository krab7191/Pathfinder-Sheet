-- Roles and account access (docs/DECISIONS.md D24, RTM AUTH-14..18, SEC-13).

CREATE TYPE user_role AS ENUM ('user', 'admin');

ALTER TABLE users
    ADD COLUMN role user_role NOT NULL DEFAULT 'user',
    -- Set when an admin disables the account: sign-in refused, sessions gone,
    -- data kept so access can be restored.
    ADD COLUMN disabled_at TIMESTAMPTZ;

-- Existing installs: the first account is the bootstrap user, who administers.
UPDATE users SET role = 'admin' WHERE id = (SELECT min(id) FROM users);
