ALTER TABLE eduall_institutes
  DROP COLUMN IF EXISTS ed_institution_feature_flags,
  DROP COLUMN IF EXISTS ed_education_profile_key;
