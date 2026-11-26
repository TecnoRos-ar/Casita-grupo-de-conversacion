-- Casita: esquema inicial (Etapa 1: usuarios y contactos + base de chat, tareas y voz)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------- perfiles
CREATE TABLE profiles (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre         TEXT NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 80),
  telefono       TEXT,
  telefono_norm  TEXT UNIQUE,           -- clave normalizada para vincular contactos
  email          TEXT UNIQUE,           -- login por Google / link magico (pendiente)
  google_sub     TEXT UNIQUE,
  color          TEXT NOT NULL DEFAULT '#e8673c',
  avatar_url     TEXT,
  is_demo        BOOLEAN NOT NULL DEFAULT false,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- contactos
-- Libreta de cada usuario. Un contacto puede no tener cuenta todavia
-- (linked_user_id NULL) y se vincula solo cuando esa persona se registra.
CREATE TABLE contacts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  nombre          TEXT NOT NULL,
  telefono        TEXT NOT NULL,
  telefono_norm   TEXT NOT NULL,
  linked_user_id  UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_id, telefono_norm)
);
CREATE INDEX contacts_norm_idx ON contacts (telefono_norm);
CREATE INDEX contacts_linked_idx ON contacts (linked_user_id);

-- ------------------------------------------------------------------ grupos
CREATE TABLE groups (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      TEXT NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 60),
  emoji       TEXT NOT NULL DEFAULT '🏠',
  bg          TEXT NOT NULL DEFAULT '#ffe3d3',
  created_by  UUID NOT NULL REFERENCES profiles(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE group_members (
  group_id   UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role       TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  joined_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX group_members_user_idx ON group_members (user_id);

-- ----------------------------------------------------------- conversaciones
-- Chat de un grupo (tipo 'group') o chat uno a uno (tipo 'direct').
-- direct_key = "uuidMenor:uuidMayor" evita duplicar chats directos.
CREATE TABLE conversations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo        TEXT NOT NULL CHECK (tipo IN ('group', 'direct')),
  group_id    UUID UNIQUE REFERENCES groups(id) ON DELETE CASCADE,
  direct_key  TEXT UNIQUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (tipo = 'group'  AND group_id IS NOT NULL AND direct_key IS NULL) OR
    (tipo = 'direct' AND group_id IS NULL     AND direct_key IS NOT NULL)
  )
);

CREATE TABLE conversation_members (
  conversation_id  UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id          UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  last_read_at     TIMESTAMPTZ NOT NULL DEFAULT 'epoch',
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX conversation_members_user_idx ON conversation_members (user_id);

CREATE TABLE messages (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id   UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id         UUID NOT NULL REFERENCES profiles(id),
  texto             TEXT NOT NULL CHECK (length(btrim(texto)) BETWEEN 1 AND 4000),
  es_evento_tarea   BOOLEAN NOT NULL DEFAULT false,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX messages_conv_created_idx ON messages (conversation_id, created_at DESC);

-- ------------------------------------------------------------------ tareas
-- Se asigna a una persona (assignee_user_id) o a un grupo (assignee_group_id).
-- En una tarea de grupo, el primero que la "toma" queda en taken_by.
CREATE TABLE tasks (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo              TEXT NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 140),
  detalle             TEXT NOT NULL DEFAULT '',
  due_date            DATE,
  estado              TEXT NOT NULL DEFAULT 'pending' CHECK (estado IN ('pending', 'in_progress', 'done')),
  created_by          UUID NOT NULL REFERENCES profiles(id),
  assignee_user_id    UUID REFERENCES profiles(id),
  assignee_group_id   UUID REFERENCES groups(id) ON DELETE CASCADE,
  taken_by            UUID REFERENCES profiles(id),
  conversation_id     UUID REFERENCES conversations(id) ON DELETE SET NULL,
  last_reminded_at    TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at        TIMESTAMPTZ,
  CHECK ((assignee_user_id IS NOT NULL)::int + (assignee_group_id IS NOT NULL)::int = 1)
);
CREATE INDEX tasks_assignee_user_idx ON tasks (assignee_user_id);
CREATE INDEX tasks_assignee_group_idx ON tasks (assignee_group_id);
CREATE INDEX tasks_created_by_idx ON tasks (created_by);
CREATE INDEX tasks_taken_by_idx ON tasks (taken_by);

-- --------------------------------------------------------------------- voz
CREATE TABLE voice_channels (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  nombre      TEXT NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 40),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX voice_channels_group_idx ON voice_channels (group_id);

-- Una persona esta como maximo en un canal de voz a la vez.
CREATE TABLE voice_participants (
  user_id     UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  channel_id  UUID NOT NULL REFERENCES voice_channels(id) ON DELETE CASCADE,
  joined_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX voice_participants_channel_idx ON voice_participants (channel_id);

-- -------------------------------------------------------------------- push
CREATE TABLE push_subscriptions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  endpoint    TEXT NOT NULL UNIQUE,
  keys        JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
