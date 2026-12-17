ALTER TABLE office_design_project
    ADD COLUMN IF NOT EXISTS decision_answers JSONB;
