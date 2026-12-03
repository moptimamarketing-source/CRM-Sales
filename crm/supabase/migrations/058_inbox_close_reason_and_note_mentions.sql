-- ============================================================
-- 058 — Inbox functions taken from respond.io (Fasa 1)
--
--   1. conversations.close_reason / closed_at
--      Why a chat was closed (registered, not interested, no reply…),
--      so the lead funnel report (Fasa 4) can count outcomes.
--
--   2. contact_notes.mentioned_user_ids + a trigger that notifies each
--      mentioned teammate (the "@Sales team" internal note in
--      respond.io). The client resolves "@Name" to user ids; the
--      trigger only notifies users who are members of the note's
--      account, so a forged id cannot reach another zone.
--
-- Additive only: new nullable columns, a widened CHECK, a new trigger.
-- ============================================================

-- 1. Close reason ------------------------------------------------
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS close_reason TEXT;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;

ALTER TABLE conversations DROP CONSTRAINT IF EXISTS conversations_close_reason_length;
ALTER TABLE conversations ADD CONSTRAINT conversations_close_reason_length
  CHECK (close_reason IS NULL OR char_length(close_reason) <= 200);

-- 2. Note mentions ----------------------------------------------
ALTER TABLE contact_notes
  ADD COLUMN IF NOT EXISTS mentioned_user_ids UUID[] NOT NULL DEFAULT '{}';

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'note_mention'));

CREATE OR REPLACE FUNCTION notify_note_mentions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contact_name TEXT;
  v_actor_name TEXT;
  v_conversation_id UUID;
BEGIN
  IF NEW.mentioned_user_ids IS NULL
     OR cardinality(NEW.mentioned_user_ids) = 0 THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(NULLIF(name, ''), phone) INTO v_contact_name
  FROM contacts WHERE id = NEW.contact_id;

  SELECT full_name INTO v_actor_name
  FROM profiles WHERE user_id = NEW.user_id;

  -- Latest thread with this contact, so the notification opens it.
  SELECT id INTO v_conversation_id
  FROM conversations
  WHERE contact_id = NEW.contact_id AND account_id = NEW.account_id
  ORDER BY last_message_at DESC NULLS LAST
  LIMIT 1;

  INSERT INTO notifications (
    account_id, user_id, type, conversation_id, contact_id,
    actor_user_id, title, body
  )
  SELECT
    NEW.account_id,
    m.user_id,
    'note_mention',
    v_conversation_id,
    NEW.contact_id,
    NEW.user_id,
    'You were mentioned in a note',
    COALESCE(v_actor_name, 'Someone') || ' on '
      || COALESCE(v_contact_name, 'a contact') || ': '
      || left(NEW.note_text, 140)
  FROM account_members m
  WHERE m.account_id = NEW.account_id
    AND m.user_id = ANY (NEW.mentioned_user_ids)
    AND m.user_id IS DISTINCT FROM NEW.user_id;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Never let a notification failure block saving the note.
  RAISE WARNING 'Failed to create mention notifications for note %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

ALTER FUNCTION notify_note_mentions() OWNER TO postgres;
REVOKE ALL ON FUNCTION notify_note_mentions() FROM PUBLIC;

DROP TRIGGER IF EXISTS on_contact_note_mentions ON contact_notes;
CREATE TRIGGER on_contact_note_mentions
  AFTER INSERT ON contact_notes
  FOR EACH ROW EXECUTE FUNCTION notify_note_mentions();
