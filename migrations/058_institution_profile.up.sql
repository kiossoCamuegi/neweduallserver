ALTER TABLE eduall_institutes
  ADD COLUMN IF NOT EXISTS ed_education_profile_key VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS ed_institution_feature_flags JSON NULL;

UPDATE eduall_institutes
   SET ed_education_profile_key = CASE
       WHEN ed_institute_type = 1 THEN 'HIGHER_EDUCATION_UNIVERSITY'
       WHEN ed_institute_type = 5 THEN 'HIGHER_EDUCATION_INSTITUTE'
       WHEN ed_institute_type IN (0, 2, 4, 6) THEN 'REGULAR'
       ELSE 'UNCLASSIFIED'
     END
 WHERE ed_education_profile_key IS NULL;
