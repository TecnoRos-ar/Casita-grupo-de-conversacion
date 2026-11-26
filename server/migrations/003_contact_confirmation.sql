-- Casita: los contactos se vinculan por EMAIL verificado y solo cuando la otra persona acepta.
-- El telefono pasa a ser un dato informativo (no identifica ni vincula a nadie).
-- Tambien agrega el correo secundario de recuperacion.

-- ------------------------------------------------------------ correo de recuperacion
ALTER TABLE profiles ADD COLUMN recovery_email TEXT;   -- solo se guarda YA verificado
ALTER TABLE profiles ADD CONSTRAINT profiles_recovery_lower
  CHECK (recovery_email IS NULL OR recovery_email = lower(recovery_email));
ALTER TABLE profiles ADD CONSTRAINT profiles_recovery_differs
  CHECK (recovery_email IS NULL OR recovery_email IS DISTINCT FROM email);
CREATE UNIQUE INDEX profiles_recovery_email_uq ON profiles (recovery_email) WHERE recovery_email IS NOT NULL;

-- Confirmaciones pendientes de un correo de recuperacion (token de un solo uso, solo su hash).
CREATE TABLE email_verifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  email       TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ
);
CREATE INDEX email_verifications_user_idx ON email_verifications (user_id, created_at);

-- ------------------------------------------------------------------ contactos
ALTER TABLE contacts ALTER COLUMN telefono DROP NOT NULL;
ALTER TABLE contacts ALTER COLUMN telefono_norm DROP NOT NULL;

ALTER TABLE contacts ADD COLUMN email TEXT;
-- Cuenta que debe CONFIRMAR este contacto. Mientras tanto linked_user_id sigue vacio,
-- asi que no hay chat, grupos ni tareas con esa persona.
ALTER TABLE contacts ADD COLUMN pending_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE contacts ADD COLUMN declined_at TIMESTAMPTZ;   -- la otra persona rechazo: no se vuelve a pedir

ALTER TABLE contacts ADD CONSTRAINT contacts_email_lower CHECK (email IS NULL OR email = lower(email));
CREATE UNIQUE INDEX contacts_owner_email_uq ON contacts (owner_id, email) WHERE email IS NOT NULL;
CREATE INDEX contacts_email_idx ON contacts (email) WHERE email IS NOT NULL;
CREATE INDEX contacts_pending_idx ON contacts (pending_user_id) WHERE pending_user_id IS NOT NULL;
