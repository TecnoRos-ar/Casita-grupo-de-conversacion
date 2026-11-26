-- Casita: login real (Google + link magico por email) con sesiones en base de datos.
-- Solo se guarda el HASH (SHA-256) de los tokens: si se filtra la base, no sirven para entrar.

CREATE TABLE sessions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash  TEXT NOT NULL UNIQUE,
  user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE login_tokens (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email       TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ
);
CREATE INDEX login_tokens_email_idx ON login_tokens (email, created_at);

-- El email se guarda siempre en minusculas.
ALTER TABLE profiles ADD CONSTRAINT profiles_email_lower CHECK (email IS NULL OR email = lower(email));
