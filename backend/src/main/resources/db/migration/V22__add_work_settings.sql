-- 勤怠管理「残業」: 所定労働時間（1日） — общая настройка ресторана.
-- 残業 = 実働 за день − overtime_threshold_minutes (если больше нуля), для всех сотрудников.
-- Строки нет — используется значение по умолчанию 460 мин (7時間40分).
CREATE TABLE IF NOT EXISTS work_settings (
    restaurant_id              BIGINT      PRIMARY KEY,
    overtime_threshold_minutes INT         NOT NULL DEFAULT 460
        CHECK (overtime_threshold_minutes BETWEEN 0 AND 1440),
    updated_by                 BIGINT      REFERENCES users(id) ON DELETE SET NULL,
    updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);