CREATE TABLE dioceses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL
);

CREATE TABLE parishes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  diocese_id uuid NOT NULL REFERENCES dioceses(id),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  time_zone text NOT NULL DEFAULT 'Asia/Manila',
  register_authority text NOT NULL DEFAULT 'paper' CHECK (register_authority IN ('paper', 'digital')),
  register_transition_on date,
  public_intake boolean NOT NULL DEFAULT true,
  UNIQUE (diocese_id, id)
);

CREATE TABLE staff_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  diocese_id uuid NOT NULL REFERENCES dioceses(id),
  parish_id uuid,
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  display_name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('clerk', 'parish_admin', 'diocese_observer')),
  active boolean NOT NULL DEFAULT true,
  FOREIGN KEY (diocese_id, parish_id) REFERENCES parishes(diocese_id, id),
  CHECK ((role = 'diocese_observer') = (parish_id IS NULL)),
  UNIQUE (diocese_id, id)
);

CREATE TABLE staff_sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parish_id uuid NOT NULL REFERENCES parishes(id),
  code text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  UNIQUE (parish_id, code),
  UNIQUE (parish_id, id)
);

CREATE TABLE service_versions (
  parish_id uuid NOT NULL,
  service_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  booking_required boolean NOT NULL,
  public_intake boolean NOT NULL,
  fields jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(fields) = 'array'),
  steps jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(steps) = 'array'),
  PRIMARY KEY (service_id, version),
  FOREIGN KEY (parish_id, service_id) REFERENCES services(parish_id, id),
  UNIQUE (parish_id, service_id, version)
);

CREATE TABLE contact_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parish_id uuid NOT NULL REFERENCES parishes(id),
  email text NOT NULL,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  used_at timestamptz
);

CREATE INDEX contact_challenges_for_email ON contact_challenges(parish_id, email, created_at);

CREATE TABLE requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  diocese_id uuid NOT NULL,
  parish_id uuid NOT NULL,
  service_id uuid NOT NULL,
  service_version integer NOT NULL,
  reference text NOT NULL UNIQUE,
  source text NOT NULL CHECK (source IN ('public', 'staff', 'referral')),
  referred_from_id uuid REFERENCES requests(id),
  requester_name text NOT NULL,
  email text,
  tracking_hash text,
  status text NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'in_review', 'needs_info', 'confirmed', 'completed', 'canceled', 'referred')),
  answers jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(answers) = 'object'),
  completed_steps text[] NOT NULL DEFAULT '{}',
  preferred_on date,
  starts_at timestamptz,
  ends_at timestamptz,
  venue text,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (diocese_id, parish_id) REFERENCES parishes(diocese_id, id),
  FOREIGN KEY (parish_id, service_id, service_version)
    REFERENCES service_versions(parish_id, service_id, version),
  UNIQUE (diocese_id, id),
  UNIQUE (parish_id, id),
  CHECK ((source = 'referral') = (referred_from_id IS NOT NULL)),
  CHECK (source <> 'public' OR (tracking_hash IS NOT NULL AND email IS NOT NULL)),
  CHECK ((starts_at IS NULL AND ends_at IS NULL AND venue IS NULL) OR
         (starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at > starts_at AND venue IS NOT NULL)),
  CHECK (status <> 'confirmed' OR starts_at IS NOT NULL)
);

CREATE INDEX requests_by_parish ON requests(parish_id, created_at DESC);
CREATE INDEX requests_bookings ON requests(parish_id, lower(venue), starts_at, ends_at)
  WHERE status IN ('confirmed', 'completed');
CREATE UNIQUE INDEX requests_one_referral ON requests(referred_from_id) WHERE referred_from_id IS NOT NULL;

CREATE TABLE request_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parish_id uuid NOT NULL,
  request_id uuid NOT NULL,
  actor_id uuid REFERENCES staff_users(id),
  action text NOT NULL,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (parish_id, request_id) REFERENCES requests(parish_id, id)
);

CREATE TABLE case_grants (
  diocese_id uuid NOT NULL,
  request_id uuid NOT NULL,
  observer_id uuid NOT NULL,
  granted_by uuid NOT NULL REFERENCES staff_users(id),
  reason text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  PRIMARY KEY (request_id, observer_id),
  FOREIGN KEY (diocese_id, observer_id) REFERENCES staff_users(diocese_id, id),
  FOREIGN KEY (diocese_id, request_id) REFERENCES requests(diocese_id, id)
);

CREATE TABLE collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parish_id uuid NOT NULL REFERENCES parishes(id),
  submission_id uuid NOT NULL,
  submission_hash text NOT NULL,
  request_id uuid,
  received_by uuid NOT NULL REFERENCES staff_users(id),
  method text NOT NULL CHECK (method IN ('cash', 'verified_transfer')),
  category text NOT NULL CHECK (category IN ('donation', 'offering', 'approved_charge')),
  amount_minor integer NOT NULL CHECK (amount_minor > 0),
  payment_reference text,
  received_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid REFERENCES staff_users(id),
  void_reason text,
  FOREIGN KEY (parish_id, request_id) REFERENCES requests(parish_id, id),
  UNIQUE (parish_id, submission_id),
  CHECK (method <> 'verified_transfer' OR payment_reference IS NOT NULL),
  CHECK ((voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL) OR
         (voided_at IS NOT NULL AND voided_by IS NOT NULL AND void_reason IS NOT NULL))
);

CREATE INDEX collections_by_parish ON collections(parish_id, received_at);
CREATE UNIQUE INDEX collections_transfer_reference ON collections(parish_id, lower(payment_reference))
  WHERE method = 'verified_transfer' AND voided_at IS NULL;
