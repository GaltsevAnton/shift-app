-- 休憩の固定（2026-11-01）
-- Перерыв, посчитанный по 休憩ルール, теперь хранится числом и не меняется при изменении правил.
--  1) time_records.auto_break_minutes — перерыв по правилам на момент 退勤 (для дней без смены)
--  2) Разовая «заморозка» существующих данных по ТЕКУЩИМ правилам — цифры остаются как были.

-- 1. Новое поле в записях 打刻 (заполняется только у CLOCK_OUT)
ALTER TABLE time_records ADD COLUMN IF NOT EXISTS auto_break_minutes INT NULL;

-- 2. Смены с «自動» (break_override_minutes IS NULL) → конкретное число по текущим правилам.
--    Длительность смены: конец − начало, через полночь (+24ч) — как на экране シフト管理.
--    Правило: наибольший порог, который длительность строго превышает; нет такого — 0.
UPDATE shift_slots s
SET break_override_minutes = COALESCE((
        SELECT br.break_minutes
        FROM break_rules br
        WHERE br.restaurant_id = p.restaurant_id
          AND (CASE WHEN s.end_time <= s.start_time
                    THEN EXTRACT(EPOCH FROM (s.end_time - s.start_time)) / 60 + 1440
                    ELSE EXTRACT(EPOCH FROM (s.end_time - s.start_time)) / 60
               END) > br.threshold_minutes
        ORDER BY br.threshold_minutes DESC
        LIMIT 1
    ), 0)
FROM preferences p
WHERE s.preference_id = p.id
  AND s.break_override_minutes IS NULL
  AND s.start_time IS NOT NULL
  AND s.end_time   IS NOT NULL;

-- 3. Записи 退勤 → перерыв по текущим правилам от 拘束.
--    拘束 = 退勤 (вниз до 30 мин) − 出勤 (вверх до 30 мин) — как на экране 勤怠管理.
--    出勤 смены = последний CLOCK_IN сотрудника до этого 退勤.
UPDATE time_records o
SET auto_break_minutes = COALESCE((
        SELECT br.break_minutes
        FROM break_rules br
        WHERE br.restaurant_id = o.restaurant_id
          AND x.gross > br.threshold_minutes
        ORDER BY br.threshold_minutes DESC
        LIMIT 1
    ), 0)
FROM (
    SELECT o2.id,
           ( FLOOR((EXTRACT(EPOCH FROM o2.recorded_at) * 1000 - 1) / 1800000) * 1800
           - (FLOOR(EXTRACT(EPOCH FROM i.in_at) * 1000 / 1800000) + 1) * 1800 ) / 60 AS gross
    FROM time_records o2
    JOIN LATERAL (
        SELECT MAX(t.recorded_at) AS in_at
        FROM time_records t
        WHERE t.user_id = o2.user_id
          AND t.record_type = 'CLOCK_IN'
          AND t.recorded_at < o2.recorded_at
    ) i ON TRUE
    WHERE o2.record_type = 'CLOCK_OUT'
      AND i.in_at IS NOT NULL
) x
WHERE o.id = x.id
  AND o.auto_break_minutes IS NULL;