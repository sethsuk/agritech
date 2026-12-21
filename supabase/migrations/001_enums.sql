CREATE TYPE tree_status AS ENUM ('active', 'retired', 'dead');
-- Why a set stopped being open. Derived by sync_set() (014) except 'failed', which a
-- manager sets by hand. A set's lifecycle *stage* (flowering/developing/harvesting) is
-- not stored at all — the set_state view derives it from the logs.
CREATE TYPE set_close_reason AS ENUM ('harvested_out', 'final_pick', 'all_dropped', 'failed', 'bloom_voided');
CREATE TYPE worker_trust_tier AS ENUM ('trusted', 'standard', 'audit');
CREATE TYPE worker_language AS ENUM ('my', 'th', 'en');
CREATE TYPE photo_policy_mode AS ENUM ('always', 'audit_only', 'never');
CREATE TYPE photo_requirement_reason AS ENUM ('task_default', 'random_audit', 'alert_followup', 'none');
CREATE TYPE assignment_source AS ENUM ('recurring', 'alert_triggered', 'manual');
CREATE TYPE assignment_status AS ENUM ('pending', 'in_progress', 'completed', 'overdue', 'skipped');
CREATE TYPE assignment_priority AS ENUM ('low', 'normal', 'high', 'urgent');
CREATE TYPE alert_tier AS ENUM ('tier_1', 'tier_2', 'tier_3');
CREATE TYPE alert_category AS ENUM ('farm_health', 'fraud_signal', 'inactivity', 'compliance');
CREATE TYPE alert_status AS ENUM ('open', 'reviewed', 'resolved', 'dismissed');
CREATE TYPE validation_status AS ENUM ('passed', 'flagged', 'rejected');
CREATE TYPE severity AS ENUM ('none', 'mild', 'moderate', 'severe');
-- 'admin' (038): between a supervisor (manager) and the owner. Existing DBs get it from 038.
CREATE TYPE user_role AS ENUM ('worker', 'manager', 'admin', 'owner');
CREATE TYPE generation_color AS ENUM ('red', 'blue', 'yellow', 'white');
