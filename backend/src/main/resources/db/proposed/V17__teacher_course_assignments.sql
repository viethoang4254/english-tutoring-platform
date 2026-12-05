-- Proposed after V16. Reuse V1 assignments, their IDs, submissions and attachments.
ALTER TABLE public.assignments ADD COLUMN course_id BIGINT, ADD COLUMN request_id UUID;
UPDATE public.assignments a SET course_id=s.course_id FROM public.sessions s WHERE s.id=a.session_id;

ALTER TABLE public.sessions ADD CONSTRAINT uq_sessions_course_id_id UNIQUE (course_id,id);
ALTER TABLE public.assignments
    ALTER COLUMN course_id SET NOT NULL,
    ALTER COLUMN session_id DROP NOT NULL,
    DROP CONSTRAINT fk_assignments_session,
    ADD CONSTRAINT fk_assignments_course FOREIGN KEY (course_id) REFERENCES public.courses(id) ON DELETE RESTRICT,
    ADD CONSTRAINT fk_assignments_course_session FOREIGN KEY (course_id,session_id)
        REFERENCES public.sessions(course_id,id) ON DELETE RESTRICT,
    DROP CONSTRAINT ck_assignments_status,
    ADD CONSTRAINT ck_assignments_status CHECK (status IN ('DRAFT','ACTIVE','CANCELLED')),
    ADD CONSTRAINT uq_assignments_course_request UNIQUE (course_id,request_id);
