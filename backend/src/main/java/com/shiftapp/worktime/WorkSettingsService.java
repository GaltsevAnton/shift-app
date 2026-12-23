package com.shiftapp.settings.worktime;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

@Service
public class WorkSettingsService {

    private final WorkSettingsRepository repository;

    public WorkSettingsService(WorkSettingsRepository repository) {
        this.repository = repository;
    }

    /** 所定労働時間（分）. Строки ещё нет — значение по умолчанию (7時間40分), в БД ничего не пишем. */
    @Transactional(readOnly = true)
    public int getOvertimeThresholdMinutes(Long restaurantId) {
        return repository.findById(restaurantId)
                .map(WorkSettings::getOvertimeThresholdMinutes)
                .orElse(WorkSettings.DEFAULT_OVERTIME_THRESHOLD_MINUTES);
    }

    @Transactional
    public int setOvertimeThresholdMinutes(Long restaurantId, Long actorUserId, int minutes) {
        if (minutes < 0 || minutes > 24 * 60) {
            throw new IllegalArgumentException("所定労働時間は0分〜24時間の範囲で指定してください");
        }
        WorkSettings s = repository.findById(restaurantId).orElseGet(() -> new WorkSettings(restaurantId));
        s.setOvertimeThresholdMinutes(minutes);
        s.setUpdatedBy(actorUserId);
        s.setUpdatedAt(Instant.now());
        repository.save(s);
        return minutes;
    }
}