-- A Teacher withdrawal hides a rejected application. Keep its decision, QR and payment references.
ALTER TABLE public.teacher_payment_accounts
    ADD COLUMN teacher_withdrawn_at TIMESTAMPTZ,
    ADD CONSTRAINT ck_receiving_teacher_withdrawal CHECK (
        teacher_withdrawn_at IS NULL OR (review_status = 'REJECTED' AND status = 'INACTIVE')
    );
