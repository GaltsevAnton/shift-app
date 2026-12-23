package com.shiftapp.settings.breakrule;

import com.shiftapp.kiosk.TimeRecord;
import com.shiftapp.kiosk.TimeRecordRepository;
import com.shiftapp.preferences.ShiftSlot;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;

/**
 * 休憩 по 休憩ルール — единое место расчёта (2026-11-01).
 *
 * Перерыв, посчитанный по правилам, сразу СОХРАНЯЕТСЯ числом и больше от правил не зависит:
 *  - смена: при сохранении «自動» → shift_slots.break_override_minutes
 *  - день без смены: при 退勤 (и при правке/удалении 打刻) → time_records.auto_break_minutes у записи 退勤
 * Изменение 休憩ルール влияет только на то, что создаётся/исправляется после изменения.
 *
 * Приоритет при расчёте 休憩 (экран/Excel): пробитый на планшете → перерыв смены → auto_break_minutes.
 */
@Service
public class BreakCalcService {

    private static final long HALF_HOUR_MILLIS = 30L * 60 * 1000;

    private final BreakRuleRepository  breakRuleRepository;
    private final TimeRecordRepository timeRecordRepository;

    public BreakCalcService(BreakRuleRepository breakRuleRepository,
                            TimeRecordRepository timeRecordRepository) {
        this.breakRuleRepository  = breakRuleRepository;
        this.timeRecordRepository = timeRecordRepository;
    }

    // ── Правила ──────────────────────────────────────────────────────────

    public List<BreakRule> rules(Long restaurantId) {
        return breakRuleRepository.findByRestaurant_IdOrderByThresholdMinutesAsc(restaurantId);
    }

    /** Наибольший порог, который длительность строго превышает; нет такого — 0. */
    public static int byDuration(int minutes, List<BreakRule> rules) {
        return rules.stream()
                .filter(r -> minutes > r.getThresholdMinutes())
                .max(Comparator.comparingInt(BreakRule::getThresholdMinutes))
                .map(BreakRule::getBreakMinutes)
                .orElse(0);
    }

    // ── Смена ────────────────────────────────────────────────────────────

    /** Длительность смены: конец − начало, через полночь (+24ч) — как на экране シフト管理. */
    public static Integer shiftMinutes(LocalTime start, LocalTime end) {
        if (start == null || end == null) return null;
        int s = start.getHour() * 60 + start.getMinute();
        int e = end.getHour() * 60 + end.getMinute();
        if (e <= s) e += 24 * 60;
        return e - s;
    }

    /** «自動» → число: если у слота перерыв не задан, считаем по текущим правилам и записываем в слот. */
    public void freezeSlot(ShiftSlot slot, List<BreakRule> rules) {
        if (slot == null || slot.getBreakOverrideMinutes() != null) return;
        Integer dur = shiftMinutes(slot.getStartTime(), slot.getEndTime());
        if (dur == null) return;   // без времени (например, смена с L без конца) — оставляем пусто
        slot.setBreakOverrideMinutes(byDuration(dur, rules));
    }

    // ── День без смены (по 打刻) ─────────────────────────────────────────

    /** 拘束 = 退勤 (вниз до 30 мин) − 出勤 (вверх до 30 мин) → перерыв по правилам. */
    public static int byPunches(Instant clockIn, Instant clockOut, List<BreakRule> rules) {
        long gross = Duration.between(roundUpHalfHour(clockIn), roundDownHalfHour(clockOut)).toMinutes();
        return byDuration((int) gross, rules);
    }

    /**
     * Пересчитать auto_break_minutes у всех закрытых смен сотрудника за рабочий день —
     * после 退勤 и после правки/удаления 打刻 (по ТЕКУЩИМ правилам на момент правки).
     */
    @Transactional
    public void recalcDay(Long restaurantId, Long userId, LocalDate workDate) {
        if (workDate == null) return;
        List<BreakRule> rules = rules(restaurantId);
        List<TimeRecord> day = timeRecordRepository.findByUser_IdAndWorkDateOrderByRecordedAtAsc(userId, workDate);

        Instant clockIn = null;
        for (TimeRecord r : day) {
            switch (r.getRecordType()) {
                case CLOCK_IN  -> clockIn = r.getRecordedAt();
                case CLOCK_OUT -> {
                    Integer v = clockIn != null ? byPunches(clockIn, r.getRecordedAt(), rules) : null;
                    if (!Objects.equals(v, r.getAutoBreakMinutes())) {
                        r.setAutoBreakMinutes(v);
                        timeRecordRepository.save(r);
                    }
                    clockIn = null;
                }
                default -> { }
            }
        }
    }

    // ── Округления — те же, что в ReportService / на экране ──────────────

    // 出勤: строго вверх к получасу (даже если ровно на отметке)
    private static Instant roundUpHalfHour(Instant instant) {
        long bucket = Math.floorDiv(instant.toEpochMilli(), HALF_HOUR_MILLIS) + 1;
        return Instant.ofEpochMilli(bucket * HALF_HOUR_MILLIS);
    }

    // 退勤: строго вниз к получасу (даже если ровно на отметке)
    private static Instant roundDownHalfHour(Instant instant) {
        long bucket = Math.floorDiv(instant.toEpochMilli() - 1, HALF_HOUR_MILLIS);
        return Instant.ofEpochMilli(bucket * HALF_HOUR_MILLIS);
    }
}